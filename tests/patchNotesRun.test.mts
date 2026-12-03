// patchNotesRun.test.mts — one news + patch-notes check end to end against a FAKE site serving the
// committed fixtures (src/main/patchNotes/run.ts), plus the origin gate and the GET itself
// (src/main/patchNotes/net.ts). No Electron, no network.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PARTIAL, UNREACHABLE, UNREADABLE, runCheck, type CheckDeps } from '../src/main/patchNotes/run'
import { BROWSER_UA, fetchPageText, loopbackOrigin, patchNotesOriginFor, readCapped } from '../src/main/patchNotes/net'
import {
  EMPTY_PATCH_NOTES_CACHE,
  PATCH_NOTES_ORIGIN,
  UNREADABLE_RETRY_MS,
  applyIndex,
  buildView,
  unreadCount,
  type PatchNotesCache
} from '../src/shared/patchNotes'
import { parseIndex } from '../src/shared/patchNotesParse'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'patch-notes')
const ORIGIN = 'http://127.0.0.1:9'
const INDEX = readFileSync(join(FIX, 'index.html'), 'utf8')
const NEWS = readFileSync(join(FIX, 'news', 'index.html'), 'utf8')
const NEWEST_NOTE = 'eql-update-notes-11-10-2026'
const NEWEST_NEWS = 'eql-kunark-epics'

/** An index fixture with its newest row removed: the site as it stood one post earlier. */
function older(html: string): string {
  const marker = 'window.EQL.News.articles = '
  const at = html.indexOf(marker) + marker.length
  const end = html.indexOf('\n', at)
  const rows = JSON.parse(html.slice(at, end)) as unknown[]
  return html.slice(0, at) + JSON.stringify(rows.slice(1)) + html.slice(end)
}

interface FakeSite {
  deps: CheckDeps
  requested: string[]
  maxInFlight: () => number
}

function fakeSite(opts: { index?: string; news?: string; fail?: (url: string) => boolean } = {}): FakeSite {
  const requested: string[] = []
  let inFlight = 0
  let max = 0
  const deps: CheckDeps = {
    origin: ORIGIN,
    now: () => 1_800_000_000_000,
    keepHref: () => true,
    progress: () => Promise.resolve(),
    fetchText: async (url) => {
      requested.push(url)
      inFlight++
      max = Math.max(max, inFlight)
      await new Promise((r) => setTimeout(r, 1))
      inFlight--
      if (opts.fail?.(url)) throw new Error('HTTP 503')
      if (url === `${ORIGIN}/patch-notes`) return opts.index ?? INDEX
      if (url === `${ORIGIN}/news`) return opts.news ?? NEWS
      if (url.startsWith(`${ORIGIN}/news/`)) return readFileSync(join(FIX, 'news', `${url.slice(`${ORIGIN}/news/`.length)}.html`), 'utf8')
      const name = url.slice(`${ORIGIN}/patch-notes/`.length)
      return readFileSync(join(FIX, `${name}.html`), 'utf8')
    }
  }
  return { deps, requested, maxInFlight: () => max }
}

const path = (url: string): string => url.slice(ORIGIN.length)

test('a first check: both indexes, then every article ONE AT A TIME, and nothing announced', async () => {
  const site = fakeSite()
  const r = await runCheck(EMPTY_PATCH_NOTES_CACHE, site.deps)
  assert.equal(r.error, null)
  assert.equal(r.requests, 10)
  assert.equal(site.maxInFlight(), 1)
  assert.deepEqual(site.requested.slice(0, 4).map(path), [
    '/patch-notes',
    '/news',
    // The newest of each section first (newest first), then the backlog.
    `/news/${NEWEST_NEWS}`,
    `/patch-notes/${NEWEST_NOTE}`
  ])
  assert.equal(Object.keys(r.cache.articles).length, 8)
  assert.deepEqual(r.arrived, [])
  // One baseline unread per section: the newest patch note and the newest news post.
  assert.equal(unreadCount(r.cache), 2)
  assert.deepEqual(r.cache.index.filter((x) => !r.cache.read.includes(x.pageName)).map((x) => x.pageName), [NEWEST_NEWS, NEWEST_NOTE])
})

test('news rows carry the News kind and link to /news on the real site', async () => {
  const r = await runCheck(EMPTY_PATCH_NOTES_CACHE, fakeSite().deps)
  const v = buildView(r.cache, { enabled: true, available: true, checking: false, error: null, notice: null })
  const epics = v.rows.find((x) => x.pageName === NEWEST_NEWS)
  assert.equal(epics?.kind, 'news')
  assert.equal(epics?.url, `https://www.everquestlegends.com/news/${NEWEST_NEWS}`)
  assert.equal(v.rows.find((x) => x.pageName === NEWEST_NOTE)?.url, `https://www.everquestlegends.com/patch-notes/${NEWEST_NOTE}`)
  assert.deepEqual(v.rows.map((x) => x.kind), ['news', 'news', 'patch', 'news', 'hotfix', 'hotfix', 'hotfix', 'news'])
  assert.equal(r.cache.articles[NEWEST_NEWS].pictures, true)
  assert.equal(r.cache.articles['eql-hotfix-notes-11-3-2026'].pictures, false)
})

test('a second check of an unchanged site asks for both indexes and the newest post of each only', async () => {
  const first = await runCheck(EMPTY_PATCH_NOTES_CACHE, fakeSite().deps)
  const site = fakeSite()
  const r = await runCheck(first.cache, site.deps)
  assert.deepEqual(site.requested.map(path), ['/patch-notes', '/news', `/news/${NEWEST_NEWS}`, `/patch-notes/${NEWEST_NOTE}`])
  assert.deepEqual(r.arrived, [])
})

test('a note posted since the last check is announced and downloaded', async () => {
  const before = await runCheck(EMPTY_PATCH_NOTES_CACHE, fakeSite({ index: older(INDEX) }).deps)
  assert.equal(before.cache.index.length, 7)
  const r = await runCheck(before.cache, fakeSite().deps)
  assert.deepEqual(r.arrived.map((x) => x.pageName), [NEWEST_NOTE])
  assert.ok(NEWEST_NOTE in r.cache.articles)
  assert.equal(unreadCount(r.cache), 3)
})

test('a news post published since the last check is announced too, ahead of an older patch note', async () => {
  const before = await runCheck(EMPTY_PATCH_NOTES_CACHE, fakeSite({ index: older(INDEX), news: older(NEWS) }).deps)
  const r = await runCheck(before.cache, fakeSite().deps)
  assert.deepEqual(r.arrived.map((x) => x.pageName), [NEWEST_NEWS, NEWEST_NOTE])
  assert.ok(NEWEST_NEWS in r.cache.articles)
})

test('MIGRATION: a cache from before news existed gains one unread news post and announces nothing', async () => {
  const patchOnly = applyIndex(EMPTY_PATCH_NOTES_CACHE, parseIndex(INDEX) ?? [], 1).cache
  const readAll = { ...patchOnly, read: patchOnly.index.map((x) => x.pageName) }
  const r = await runCheck(readAll, fakeSite().deps)
  assert.deepEqual(r.arrived, [])
  assert.equal(unreadCount(r.cache), 1)
  assert.ok(!r.cache.read.includes(NEWEST_NEWS))
  // Every patch note the user had read stays read.
  for (const x of patchOnly.index) assert.ok(r.cache.read.includes(x.pageName), x.pageName)
})

test('an unreachable index stops the check before any article and starts the backoff', async () => {
  const site = fakeSite({ fail: () => true })
  const r = await runCheck(EMPTY_PATCH_NOTES_CACHE, site.deps)
  assert.equal(r.error, UNREACHABLE)
  assert.equal(site.requested.length, 1)
  assert.equal(r.cache.failures, 1)
  assert.equal(r.cache.index.length, 0)
})

test('a news index that fails to arrive skips news only: the patch notes still download, no backoff', async () => {
  const site = fakeSite({ fail: (url) => url === `${ORIGIN}/news` })
  const r = await runCheck(EMPTY_PATCH_NOTES_CACHE, site.deps)
  assert.equal(r.error, PARTIAL)
  assert.deepEqual(site.requested.slice(0, 3).map(path), ['/patch-notes', '/news', `/patch-notes/${NEWEST_NOTE}`])
  assert.equal(r.cache.index.length, 4)
  assert.equal(Object.keys(r.cache.articles).length, 4)
  assert.equal(r.cache.failures, 0, 'the site answered; a missed section is not an outage')
  // And news already cached stays as it was.
  const full = await runCheck(EMPTY_PATCH_NOTES_CACHE, fakeSite().deps)
  const again = await runCheck(full.cache, fakeSite({ fail: (url) => url === `${ORIGIN}/news` }).deps)
  assert.equal(again.cache.index.filter((x) => x.kind === 'news').length, 4)
})

test('the FIRST index failing still stops the whole check, even when the second would answer', async () => {
  const site = fakeSite({ fail: (url) => url === `${ORIGIN}/patch-notes` })
  const r = await runCheck(EMPTY_PATCH_NOTES_CACHE, site.deps)
  assert.equal(r.error, UNREACHABLE)
  assert.deepEqual(site.requested.map(path), ['/patch-notes'])
  assert.equal(r.cache.failures, 1)
})

test('an unreadable post is recorded and skipped; the backlog behind it still downloads', async () => {
  const broken = 'eql-hotfix-notes-11-4-2026'
  const garbled = (url: string): boolean => url.endsWith(broken)
  const site = fakeSite()
  const fetchText = site.deps.fetchText
  const deps: CheckDeps = { ...site.deps, fetchText: async (url) => (garbled(url) ? '<html>oops</html>' : fetchText(url)) }
  const r = await runCheck(EMPTY_PATCH_NOTES_CACHE, deps)
  assert.equal(r.error, null, 'one broken post is not a broken site')
  assert.equal(r.cache.failures, 0)
  assert.equal(Object.keys(r.cache.articles).length, 7)
  assert.ok(!(broken in r.cache.articles))
  assert.equal(r.cache.unreadable[broken], 1_800_000_000_000)
  // The next check (same day) does not ask for it again.
  const next = fakeSite()
  await runCheck(r.cache, next.deps)
  assert.ok(!next.requested.some((u) => u.endsWith(broken)), next.requested.join(' '))
  // Three days on it is tried again, and a good read clears the mark.
  const later = fakeSite()
  const r3 = await runCheck(r.cache, { ...later.deps, now: () => 1_800_000_000_000 + UNREADABLE_RETRY_MS })
  assert.ok(later.requested.some((u) => u.endsWith(broken)))
  assert.ok(broken in r3.cache.articles)
  assert.deepEqual(r3.cache.unreadable, {})
})

test('a page that is not a list at all does not empty the cache', async () => {
  const first = await runCheck(EMPTY_PATCH_NOTES_CACHE, fakeSite().deps)
  const r = await runCheck(first.cache, fakeSite({ index: '<html>maintenance</html>', news: '<html>maintenance</html>' }).deps)
  assert.equal(r.error, UNREADABLE)
  assert.equal(r.cache.index.length, 8)
  assert.equal(Object.keys(r.cache.articles).length, 8)
  assert.equal(r.cache.failures, 1)
})

test('an unreadable news page skips news only: the patch notes still update', async () => {
  // The news URL answering with the patch-notes list is refused by its declared type.
  const site = fakeSite({ news: INDEX })
  const r = await runCheck(EMPTY_PATCH_NOTES_CACHE, site.deps)
  assert.equal(r.error, UNREADABLE)
  assert.equal(r.cache.index.length, 4)
  assert.ok(r.cache.index.every((x) => x.kind !== 'news'))
  assert.equal(Object.keys(r.cache.articles).length, 4)
  assert.equal(r.cache.failures, 0, 'the site answered, so no backoff')
})

test('an article that fails stops the rest; what landed before it is kept', async () => {
  const site = fakeSite({ fail: (url) => url.endsWith('eql-hotfix-notes-11-3-2026') })
  const r = await runCheck(EMPTY_PATCH_NOTES_CACHE, site.deps)
  assert.equal(r.error, UNREACHABLE)
  assert.equal(site.requested.length, 8)
  assert.deepEqual(Object.keys(r.cache.articles).sort(), [
    'eql-artes-kunark-feature',
    'eql-hotfix-notes-11-4-2026',
    'eql-kunark-epics',
    'eql-kunark-producers-letter',
    NEWEST_NOTE
  ])
  assert.equal(r.cache.failures, 1)
  assert.equal(r.cache.index.length, 8)
})

test('progress is published after each index and after every article', async () => {
  const seen: PatchNotesCache[] = []
  const site = fakeSite()
  await runCheck(EMPTY_PATCH_NOTES_CACHE, { ...site.deps, progress: (c) => (seen.push(c), Promise.resolve()) })
  assert.deepEqual(seen.map((c) => Object.keys(c.articles).length), [0, 0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual(seen.map((c) => c.index.length).slice(0, 2), [4, 8])
})

// ---- the origin and the GET ---------------------------------------------------------------------

test('a packaged build talks to www.everquestlegends.com and only there', () => {
  assert.equal(PATCH_NOTES_ORIGIN, 'https://www.everquestlegends.com')
  assert.equal(patchNotesOriginFor(false, undefined), PATCH_NOTES_ORIGIN)
  // The e2e variable means nothing outside the headless test build.
  assert.equal(patchNotesOriginFor(false, 'http://127.0.0.1:5000'), PATCH_NOTES_ORIGIN)
})

test('the headless test build is dark unless it names a numeric loopback stub', () => {
  assert.equal(patchNotesOriginFor(true, undefined), '')
  assert.equal(patchNotesOriginFor(true, 'http://127.0.0.1:5000'), 'http://127.0.0.1:5000')
  for (const bad of ['https://www.everquestlegends.com', 'http://localhost:5000', 'http://10.0.0.1:80', 'http://127.0.0.1:5000/x', 'http://u:p@127.0.0.1:1', 'not a url']) {
    assert.equal(loopbackOrigin(bad), '', bad)
  }
})

function fakeResponse(body: string, init: { status?: number; url?: string } = {}): Response {
  const res = new Response(body, { status: init.status ?? 200, headers: { 'content-type': 'text/html' } })
  Object.defineProperty(res, 'url', { value: init.url ?? `${ORIGIN}/patch-notes` })
  return res
}

test('the GET sends a browser User-Agent, no credentials, and nothing about the user', async () => {
  let seen: RequestInit | undefined
  const fake = ((_url: string, init?: RequestInit) => {
    seen = init
    return Promise.resolve(fakeResponse('ok'))
  }) as typeof fetch
  assert.equal(await fetchPageText(`${ORIGIN}/patch-notes`, ORIGIN, fake), 'ok')
  assert.equal(seen?.method, 'GET')
  assert.equal(seen?.credentials, 'omit')
  assert.deepEqual(seen?.headers, { 'User-Agent': BROWSER_UA, Accept: 'text/html' })
  assert.ok(seen?.signal, 'every request carries a timeout')
})

test('the GET refuses a redirect off the origin and a non-2xx answer', async () => {
  const off = (() => Promise.resolve(fakeResponse('x', { url: 'https://evil.example/patch-notes' }))) as typeof fetch
  await assert.rejects(fetchPageText(`${ORIGIN}/patch-notes`, ORIGIN, off))
  const down = (() => Promise.resolve(fakeResponse('x', { status: 503 }))) as typeof fetch
  await assert.rejects(fetchPageText(`${ORIGIN}/patch-notes`, ORIGIN, down))
})

test('the size cap is enforced WHILE the body streams: an endless body is cut off, never buffered', async () => {
  let pulled = 0
  let cancelled = false
  const endless = new ReadableStream<Uint8Array>({
    pull(c) {
      pulled++
      c.enqueue(new Uint8Array(1024))
    },
    cancel() {
      cancelled = true
    }
  })
  await assert.rejects(readCapped(new Response(endless), 10 * 1024), /page too large/)
  assert.ok(pulled <= 12, `stopped after ${String(pulled)} chunks`)
  assert.ok(cancelled, 'the stream was cancelled')
  const small = await readCapped(new Response('hello'), 10)
  assert.equal(new TextDecoder().decode(small), 'hello')
})
