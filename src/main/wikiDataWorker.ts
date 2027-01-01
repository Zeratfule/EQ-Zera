// wikiDataWorker.ts - unpacks the wiki's daily data file off the main thread (wikiData.ts).
//
// A thread of its own for the reason resistTableWorker has one: 8 MB of gzip opens into 157 MB of
// JSON, which is most of a second of work and a heap the main process should never hold. Both go
// with this thread when it ends; only the small extract crosses back.
//
// THE SHIPPED NAMES ARE HANDED IN, never read here: importing data/bundledJson.ts from a second entry
// makes the bundler move it into `chunks/`, where its `__dirname` no longer finds the files for main.

import { createHash } from 'node:crypto'
import { parentPort, workerData } from 'node:worker_threads'
import { gunzipSync } from 'node:zlib'
import { extractWikiData, type RawWikiData, type WikiExtract } from './wikiDataExtract'

/** A ceiling on the unpacked size, so a broken or hostile file cannot take the machine's memory. */
const MAX_UNPACKED = 512 * 1024 * 1024

export interface WikiDataWorkerInit {
  pack: Uint8Array
  sha256: string
  /** The keys the shipped corpus already answers for. */
  shipped: { items: ReadonlySet<string>; mobs: ReadonlySet<string> }
}
export type WikiDataWorkerReply = { ok: true; extract: WikiExtract } | { ok: false; error: string }

function run(init: WikiDataWorkerInit): WikiDataWorkerReply {
  const got = createHash('sha256').update(init.pack).digest('hex')
  if (got !== init.sha256) return { ok: false, error: 'the download does not match its checksum' }
  const raw = JSON.parse(gunzipSync(init.pack, { maxOutputLength: MAX_UNPACKED }).toString('utf8')) as RawWikiData
  return { ok: true, extract: extractWikiData(raw, init.shipped) }
}

let reply: WikiDataWorkerReply
try {
  reply = run(workerData as WikiDataWorkerInit)
} catch (err) {
  reply = { ok: false, error: err instanceof Error ? err.message : String(err) }
}
parentPort?.postMessage(reply)
