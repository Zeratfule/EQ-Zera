// wikiData.ts - WHAT THE WIKI KNOWS THAT THIS BUILD DOES NOT (2027-01-01).
//
// Since 2026-12-31 eqlwiki.com refuses API reads from apps that do not identify themselves, and the
// identification it asks a desktop app for is a name per player, shown to wiki staff beside their IP
// address. So the app stopped asking the API at all. The wiki also publishes its whole data set as
// one file a day, public and free to fetch, and that file answers the same questions without saying
// who is asking or what about.
//
// FETCHED ONLY WHEN NEEDED, AT MOST ONCE A DAY. Nothing happens until a lookup meets a name the
// shipped corpus lacks. Then: a stored extract answers at once, and is checked for a newer file if
// it is a day old; with none stored, that first lookup waits for the download. A small manifest says
// whether the file moved, so an unchanged day costs a few hundred bytes. After a failure nothing is
// tried again for half an hour.
//
// The file is checked against the manifest's size and SHA-256, and only the worker ever unpacks it.

import { app } from 'electron'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { mobKey } from '../shared/mobKey'
import type { MobData } from '../shared/types'
import { bundledJson } from './data/bundledJson'
import { E2E } from './e2e'
import { logError, logInfo } from './errorLog'
import type { ItemDbFile } from './itemsDb'
import { writeFileDurableAsync } from './telemetry/durableWrite'
import { EXTRACT_VERSION, type WikiExtract } from './wikiDataExtract'
import type { WikiDataWorkerInit, WikiDataWorkerReply } from './wikiDataWorker'

const SOURCE = 'https://raw.githubusercontent.com/Maergoth/EQL-EOZ/dataset/'
const UA = 'eq-zera (EverQuest Legends desktop toolkit)'
const PACK_NAME = /^[\w.-]+\.json\.gz$/
const MAX_PACK_BYTES = 64 * 1024 * 1024
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000
const RETRY_AFTER_MS = 30 * 60 * 1000
const MANIFEST_TIMEOUT_MS = 10_000
const PACK_TIMEOUT_MS = 120_000

interface Manifest {
  version: string
  pack: string
  sha256: string
  bytes: number
}

interface Stored {
  /** The shipped corpus and the rules this extract was cut against; another one rebuilds it. */
  against: string
  version: string
  checkedAt: number
  extract: WikiExtract
}

/** An e2e launch never reaches the network: it reads a folder served by the spec, or nothing. */
function sourceUrl(): string | null {
  return E2E ? (process.env.EQ_WIKI_DATA_URL ?? null) : SOURCE
}

function storedPath(): string {
  return join(app.getPath('userData'), 'wiki-data.json')
}

function corpusId(): string {
  const at = [(bundledJson('items') as ItemDbFile).scrapedAt, (bundledJson('mobs') as MobData).scrapedAt]
  return [EXTRACT_VERSION, ...at].join('|')
}

function shippedKeys(): WikiDataWorkerInit['shipped'] {
  const mobs = (bundledJson('mobs') as MobData).mobs
  return {
    items: new Set(Object.keys((bundledJson('items') as ItemDbFile).items)),
    mobs: new Set(mobs.flatMap((m) => [mobKey(m.name), mobKey(m.page)]))
  }
}

async function readStored(): Promise<Stored | null> {
  try {
    const s = JSON.parse(await readFile(storedPath(), 'utf8')) as Partial<Stored>
    if (s.against !== corpusId() || !s.extract?.items || !s.extract.mobs) return null
    return { against: s.against, version: s.version ?? '', checkedAt: s.checkedAt ?? 0, extract: s.extract }
  } catch {
    return null // never fetched, or unreadable: fetched again
  }
}

async function get(url: string, timeoutMs: number): Promise<Response> {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error(`HTTP ${String(res.status)}`)
  return res
}

function asManifest(raw: unknown): Manifest {
  const m = raw as Partial<Manifest> | null
  if (!m?.version || !m.pack || !PACK_NAME.test(m.pack) || !/^[0-9a-f]{64}$/.test(m.sha256 ?? '')) {
    throw new Error('the manifest is not one this build understands')
  }
  if (typeof m.bytes !== 'number' || m.bytes > MAX_PACK_BYTES) throw new Error('the file is larger than expected')
  return m as Manifest
}

function unpack(init: WikiDataWorkerInit): Promise<WikiExtract> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'wikiDataWorker.js'), { workerData: init })
    worker.once('message', (reply: WikiDataWorkerReply) => {
      if (reply.ok) resolve(reply.extract)
      else reject(new Error(reply.error))
    })
    worker.once('error', reject)
    worker.once('exit', () => {
      reject(new Error('the unpacker ended without an answer'))
    })
  })
}

/** Bring `held` up to date with what is published. Throws when that could not be done. */
async function refreshed(held: Stored | null, source: string): Promise<Stored> {
  const manifest = asManifest(await (await get(`${source}manifest.json`, MANIFEST_TIMEOUT_MS)).json())
  let next: Stored
  if (held?.version === manifest.version) {
    next = { ...held, checkedAt: Date.now() }
  } else {
    const pack = new Uint8Array(await (await get(source + manifest.pack, PACK_TIMEOUT_MS)).arrayBuffer())
    if (pack.byteLength !== manifest.bytes) throw new Error('the download is incomplete')
    const extract = await unpack({ pack, sha256: manifest.sha256, shipped: shippedKeys() })
    next = { against: corpusId(), version: manifest.version, checkedAt: Date.now(), extract }
    logInfo(`[everquest-companion] Wiki data updated to ${manifest.version}`)
  }
  await writeFileDurableAsync(app.getPath('userData'), storedPath(), JSON.stringify(next)).catch((err: unknown) => {
    logError('main:wikiData', { message: 'failed saving the wiki data', err })
  })
  return next
}

let held: Stored | null = null
let loading: Promise<Stored | null> | null = null
let refreshing: Promise<void> | null = null
let retryAt = 0

function refresh(): Promise<void> {
  const source = sourceUrl()
  if (source === null || Date.now() < retryAt) return Promise.resolve()
  refreshing ??= refreshed(held, source)
    .then(
      (next) => {
        held = next
      },
      (err: unknown) => {
        retryAt = Date.now() + RETRY_AFTER_MS
        logInfo(`[everquest-companion] Wiki data not updated: ${err instanceof Error ? err.message : String(err)}`)
      }
    )
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

/** The extract, or null when there is none and none could be fetched ("offline"). Never throws. */
export async function wikiData(): Promise<WikiExtract | null> {
  loading ??= readStored()
  held ??= await loading
  if (held === null) await refresh()
  else if (Date.now() - held.checkedAt > CHECK_EVERY_MS) void refresh()
  return held?.extract ?? null
}
