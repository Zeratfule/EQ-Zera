// source.ts - where the Brewall pack comes from, and the two GETs that fetch it.
// Electron-free: `fetch` is injected (main passes Electron's `net.fetch`; tests pass a fake).
//
// A DELIBERATE OUTBOUND ORIGIN: `https://www.eqmaps.info`, Brewall's own site, GET only, from
// main only, and only when the player presses Check or Install. Two requests per install: the
// WordPress media index (the one machine-readable list of his uploads, newest full set picked by
// its self-dated name `brewall-YYYYMMDD.zip`), then that zip. Nothing about the player is sent.
//
// THE USER AGENT IS ELECTRON'S OWN. The site sits behind Mod_Security and answers 406 to
// non-browser agents (curl, Node's fetch); Chromium's network stack sends its normal browser agent,
// which the site accepts (measured 2026-11-28). Nothing beyond that is set or faked.
//
// ETIQUETTE (provisionPacks.ts's law): at most MAX_ATTEMPTS per request, backing off on a
// network error, 429 or 5xx, honouring Retry-After; a 4xx other than 429 is final.
//
// UNDER `EQ_E2E` THE ORIGIN IS DARK unless the harness names a numeric loopback stub in
// `EQ_E2E_MAP_PACK_ORIGIN` (tests/e2e/map-pack.e2e.mts), so the headless suite never reaches the site.

import { parseRetryAfterMs } from '../../shared/packInstall'
import { newestRelease, type MapPackSource } from '../../shared/mapPack'
import { loopbackOrigin } from '../patchNotes/net'
import { MAX_ZIP_BYTES } from './archive'

export const EQMAPS_ORIGIN = 'https://www.eqmaps.info'
export const E2E_ORIGIN_ENV = 'EQ_E2E_MAP_PACK_ORIGIN'
export const MAX_ATTEMPTS = 3
export const RETRY_BASE_MS = 2_000
/** A Retry-After longer than this gives up now and says so, rather than parking the card. */
export const MAX_RETRY_AFTER_MS = 60_000
const INDEX_TIMEOUT_MS = 20_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000
const MAX_INDEX_BYTES = 2 * 1024 * 1024

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface SourceDeps {
  fetch: Fetch
  origin: string
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

/** The origin this process talks to. '' means no request is possible. */
export function originFor(e2e: boolean, envValue: string | undefined): string {
  return e2e ? loopbackOrigin(envValue) : EQMAPS_ORIGIN
}

export const indexUrl = (origin: string): string =>
  `${origin}/wp-json/wp/v2/media?search=brewall&mime_type=application/zip&per_page=100&_fields=source_url,filesize`

/** Only the site's own uploads folder, on the same origin. */
export function isUploadUrl(url: string, origin: string): boolean {
  try {
    const u = new URL(url)
    return u.origin === origin && u.pathname.startsWith('/wp-content/uploads/') && u.search === '' && u.username === ''
  } catch {
    return false
  }
}

/** A request failure, said in a sentence for the card. */
export class SourceError extends Error {}

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Attempt {
  res: Response | null
  retryMs: number | null
  error: string
}

/**
 * Belt and braces behind `redirect: 'error'` (which is the real guard: Electron's net.fetch then
 * throws on any redirect, measured 2026-11-28 against eqmaps.info's own bare-domain redirect).
 * An empty `url` is accepted because Electron's net.fetch never fills it in (measured: '' on the
 * real 200 for the zip); a filled one must be ours, and a followed redirect is refused.
 */
function answeredFrom(res: Response, origin: string): boolean {
  if (res.redirected) return false
  if (res.url === '') return true
  try {
    return new URL(res.url).origin === origin
  } catch {
    return false
  }
}

async function attempt(deps: SourceDeps, url: string, timeoutMs: number): Promise<Attempt> {
  let res: Response
  try {
    // No redirect is followed at all: the index and the uploads answer directly (measured), so a
    // redirect is a change worth refusing, not a hop to trust.
    res = await deps.fetch(url, { method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    return { res: null, retryMs: 0, error: 'Could not reach eqmaps.info. Check your connection and try again.' }
  }
  if (!answeredFrom(res, deps.origin)) return { res: null, retryMs: null, error: 'eqmaps.info answered from somewhere else, so the answer was not used.' }
  if (res.ok) return { res, retryMs: null, error: '' }
  const status = String(res.status)
  if (res.status !== 429 && res.status < 500) return { res: null, retryMs: null, error: `eqmaps.info refused the request (HTTP ${status}).` }
  const after = parseRetryAfterMs(res.headers.get('retry-after'), (deps.now ?? Date.now)())
  return { res: null, retryMs: after ?? 0, error: `eqmaps.info is busy (HTTP ${status}). Try again later.` }
}

/** GET with the etiquette above. Resolves an ok Response or throws a SourceError. */
export async function politeGet(deps: SourceDeps, url: string, timeoutMs: number): Promise<Response> {
  const sleep = deps.sleep ?? defaultSleep
  let last = ''
  for (let n = 1; n <= MAX_ATTEMPTS; n++) {
    const a = await attempt(deps, url, timeoutMs)
    if (a.res) return a.res
    last = a.error
    if (a.retryMs === null || n === MAX_ATTEMPTS || a.retryMs > MAX_RETRY_AFTER_MS) break
    await sleep(Math.max(a.retryMs, RETRY_BASE_MS * 2 ** (n - 1)))
  }
  throw new SourceError(last)
}

/** Read a body to the end, refusing past `cap` bytes, reporting progress. */
async function readCapped(res: Response, cap: number, onBytes?: (got: number, total: number) => void): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length') ?? '0')
  if (declared > cap) throw new SourceError('The download is larger than a map pack can be, so it was not used.')
  const total = Number.isFinite(declared) && declared > 0 ? declared : 0
  const reader = res.body?.getReader()
  if (!reader) return Buffer.from(await res.arrayBuffer())
  const chunks: Buffer[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    got += value.byteLength
    if (got > cap) {
      await reader.cancel()
      throw new SourceError('The download is larger than a map pack can be, so it was not used.')
    }
    chunks.push(Buffer.from(value))
    onBytes?.(got, total)
  }
  return Buffer.concat(chunks)
}

/** The newest full Brewall set the site lists. */
export async function fetchLatest(deps: SourceDeps): Promise<MapPackSource> {
  if (deps.origin === '') throw new SourceError('Downloads are switched off in this build.')
  const res = await politeGet(deps, indexUrl(deps.origin), INDEX_TIMEOUT_MS)
  let index: unknown
  try {
    index = JSON.parse((await readCapped(res, MAX_INDEX_BYTES)).toString('utf8'))
  } catch (err) {
    if (err instanceof SourceError) throw err
    throw new SourceError("eqmaps.info's file list could not be read.")
  }
  const best = newestRelease(index, (u) => isUploadUrl(u, deps.origin))
  if (best === null) throw new SourceError("No Brewall map pack was found in eqmaps.info's file list.")
  return best
}

/** The zip for a release, with byte progress. */
export async function downloadRelease(deps: SourceDeps, release: MapPackSource, onBytes?: (got: number, total: number) => void): Promise<Buffer> {
  if (!isUploadUrl(release.url, deps.origin)) throw new SourceError('The download address was not on eqmaps.info.')
  const res = await politeGet(deps, release.url, DOWNLOAD_TIMEOUT_MS)
  return readCapped(res, MAX_ZIP_BYTES, onBytes)
}
