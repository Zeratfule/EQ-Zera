/**
 * THE EQL NEWS TAB (news + patch notes), against a LOCAL STUB of www.everquestlegends.com.
 *
 * The suite never reaches the live site: this spec serves the committed fixtures
 * (tests/fixtures/patch-notes/*.html and tests/fixtures/patch-notes/news/*.html) from a loopback
 * HTTP server and names it in `EQ_E2E_PATCH_NOTES_ORIGIN`, the one variable
 * src/main/patchNotes/net.ts reads, and only under EQ_E2E. Without it the headless build is dark
 * and would make no request at all.
 *
 * THREE LAUNCHES ON ONE userData, because the feature is about what changes BETWEEN launches:
 *
 *   1. the site one post earlier in each section (each index fixture minus its newest row). A
 *      first launch is a baseline: both indexes plus the six articles, one request at a time; one
 *      unread post per section on the nav badge; the tab lists all six newest first with News and
 *      Hotfix chips; the filter narrows to Patch notes and to News; opening a post shows its body
 *      and clears its dot; the Preferences switch reads ON.
 *   2. the full indexes: a new news post AND a new patch note. The launch announces the newest
 *      ("Your Epic Awaits...", and 1 more), the badge reads 2, "Read" opens the tab ON that post
 *      with the filter reset to All, its table drawn as a table; "Check now" asks for the two
 *      indexes and the newest post of each only. Then the switch is turned OFF.
 *   3. switch off: the launch makes no request at all, and the cached posts still draw.
 *
 * Run: `node --import tsx tests/e2e/run-all.mts patch-notes`.
 */
import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { ROOT, buildIfStale, check, countOf, dumpArtifacts, failures, note, reportRun, settle, settleStable } from './appHarness.mjs'
import { mainWindow, makeUserData, removeUserData } from './appWindow.mjs'
import { launchOnFixture } from './logFixture.mjs'

const FIX = join(ROOT, 'tests', 'fixtures', 'patch-notes')
const NEWEST = 'eql-update-notes-11-10-2026'
const NEWEST_NEWS = 'eql-kunark-epics'
const NAV = '[data-testid="nav-patchnotes"]'
const BADGE = '[data-testid="nav-patchnotes-badge"]'
const VIEW = '[data-testid="patchnotes-view"]'
const ROW = '[data-testid="patchnotes-row"]'
const DETAIL = '[data-testid="patchnotes-detail"]'
const BODY = '[data-testid="patchnotes-body"]'
const NOTICE = '[data-testid="patchnotes-notice"]'

// ---- the stub site ------------------------------------------------------------------------------

const INDEX = readFileSync(join(FIX, 'index.html'), 'utf8')
const NEWS = readFileSync(join(FIX, 'news', 'index.html'), 'utf8')

/** An index fixture with its newest row removed: the site one post earlier. */
function older(html: string): string {
  const marker = 'window.EQL.News.articles = '
  const at = html.indexOf(marker) + marker.length
  const end = html.indexOf('\n', at)
  const rows = JSON.parse(html.slice(at, end)) as unknown[]
  return html.slice(0, at) + JSON.stringify(rows.slice(1)) + html.slice(end)
}

interface Stub {
  origin: string
  requests: string[]
  maxInFlight: () => number
  serveFull: () => void
  close: () => Promise<void>
}

/** The committed page for a request path, or null. */
function pageFor(path: string, index: string, news: string): string | null {
  if (path === '/patch-notes') return index
  if (path === '/news') return news
  const m = /^\/(patch-notes|news)\/([a-z0-9-]+)$/.exec(path)
  if (!m) return null
  try {
    return readFileSync(m[1] === 'news' ? join(FIX, 'news', `${m[2]}.html`) : join(FIX, `${m[2]}.html`), 'utf8')
  } catch {
    return null
  }
}

async function startStub(): Promise<Stub> {
  const requests: string[] = []
  let index = older(INDEX)
  let news = older(NEWS)
  let inFlight = 0
  let max = 0
  const server: Server = createServer((req, res) => {
    const path = req.url ?? '/'
    requests.push(path)
    inFlight++
    max = Math.max(max, inFlight)
    const body = pageFor(path, index, news)
    // A short delay, so two overlapping requests would actually overlap.
    setTimeout(() => {
      inFlight--
      res.writeHead(body === null ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(body ?? 'not found')
    }, 30)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    requests,
    maxInFlight: () => max,
    serveFull: () => {
      index = INDEX
      news = NEWS
    },
    close: () => new Promise<void>((r) => server.close(() => r()))
  }
}

// ---- helpers ------------------------------------------------------------------------------------

function textOf(page: Page, sel: string): Promise<string> {
  return page.evaluate((s) => (document.querySelector(s) as HTMLElement | null)?.innerText ?? '', sel)
}

function rowPages(page: Page): Promise<string[]> {
  return page.evaluate(
    (s) => Array.from(document.querySelectorAll(s)).map((el) => el.getAttribute('data-page') ?? ''),
    ROW
  )
}

function rowKinds(page: Page): Promise<string[]> {
  return page.evaluate(
    (s) => Array.from(document.querySelectorAll(s)).map((el) => el.getAttribute('data-kind') ?? ''),
    ROW
  )
}

async function answerNotice(page: Page): Promise<void> {
  if ((await countOf(page, '[data-testid="telemetry-notice"]')) === 0) return
  await page.click('[data-testid="telemetry-notice-off"]')
}

async function launch(userData: string, stub: Stub): Promise<{ page: Page; close: () => Promise<void> }> {
  const { app, close } = await launchOnFixture('e2e-telemetry.log', {
    userData,
    waitForEngine: false,
    env: { EQ_E2E_PATCH_NOTES_ORIGIN: stub.origin }
  })
  const page = await mainWindow(app)
  await page.waitForSelector(NAV, { timeout: 60_000 })
  await answerNotice(page)
  return { page, close }
}

const consoleErrors: string[] = []
function watchConsole(page: Page): void {
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
}

// ---- launch 1: the baseline ---------------------------------------------------------------------

async function firstLaunch(page: Page, stub: Stub): Promise<void> {
  const n = await settle(() => Promise.resolve(stub.requests.length), (x) => x >= 8, { timeoutMs: 30_000, pollMs: 100 })
  check('a first launch asks for both indexes and the six articles', n === 8, stub.requests.join(' '))
  check('…with the patch notes index first, then the news index', stub.requests.slice(0, 2).join(' ') === '/patch-notes /news', stub.requests.join(' '))
  check('…and never two requests at once', stub.maxInFlight() === 1, String(stub.maxInFlight()))
  const badge = await settle(() => textOf(page, BADGE), (t) => t === '2', { timeoutMs: 15_000, pollMs: 100 })
  check('a first launch leaves one post per section unread, on the nav badge', badge === '2', `badge "${badge}"`)
  check('…and announces nothing (the first index is a baseline)', (await countOf(page, NOTICE)) === 0)

  await page.click(NAV)
  await page.waitForSelector(VIEW, { timeout: 15_000 })
  const pages = await settle(() => rowPages(page), (p) => p.length === 6, { timeoutMs: 15_000, pollMs: 100 })
  check(
    'the tab lists news and patch notes together, newest first',
    pages.join(',') ===
      'eql-artes-kunark-feature,eql-kunark-producers-letter,eql-hotfix-notes-11-4-2026,eql-hotfix-notes-11-3-2026,eql-update-notes-10-29-2026,eql-halloween-pet-illusions-event-2026',
    pages.join(',')
  )
  check('…each with its kind', (await rowKinds(page)).join(',') === 'news,news,hotfix,hotfix,hotfix,news', (await rowKinds(page)).join(','))
  check('…and a News chip on a news row', (await textOf(page, `${ROW}:nth-child(1)`)).includes('News'))
  const first = await settle(() => textOf(page, BODY), (t) => t.includes('Artes'), { timeoutMs: 15_000, pollMs: 100 })
  check('the newest post opens with its body', first.includes('Multiclassing is at the heart of EverQuest Legends'), first.slice(0, 80))
  check('…says its pictures are on the site', (await countOf(page, '[data-testid="patchnotes-pictures"]')) === 1)
  check('…and links to it on the real site', (await page.getAttribute('[data-testid="patchnotes-open-site"]', 'href')) === 'https://www.everquestlegends.com/news/eql-artes-kunark-feature')
  check('opening it clears one of the two', (await settle(() => textOf(page, BADGE), (t) => t === '1', { timeoutMs: 10_000 })) === '1')

  await page.click('[data-testid="patchnotes-filter-notes"]')
  const notes = await settle(() => rowPages(page), (p) => p.length === 3, { timeoutMs: 10_000, pollMs: 100 })
  check('the Patch notes filter shows only patch and hotfix notes', notes.join(',') === 'eql-hotfix-notes-11-4-2026,eql-hotfix-notes-11-3-2026,eql-update-notes-10-29-2026', notes.join(','))
  check('…each one a Hotfix, read from its title', (await textOf(page, `${ROW}:nth-child(3)`)).includes('Hotfix'))
  const body = await settle(() => textOf(page, BODY), (t) => t.includes('Mimics'), { timeoutMs: 15_000, pollMs: 100 })
  check('the newest patch note opens with its body', body.includes('Mimics in Nektropos Castle see food.'), body.slice(0, 80))
  check('…and opening it clears the badge', await settle(() => countOf(page, BADGE), (c) => c === 0, { timeoutMs: 10_000 }).then((c) => c === 0))

  await page.click(`${ROW}[data-page="eql-hotfix-notes-11-3-2026"]`)
  const other = await settle(() => textOf(page, BODY), (t) => t.includes('deleveled'), { timeoutMs: 10_000, pollMs: 100 })
  check('selecting another note shows its body', other.includes('alternate ability activation requirements'), other.slice(0, 80))
  const href = await page.getAttribute('[data-testid="patchnotes-open-site"]', 'href')
  check(
    'and links to it on the real site, never the stub',
    href === 'https://www.everquestlegends.com/patch-notes/eql-hotfix-notes-11-3-2026',
    String(href)
  )

  // Left on News: launch 2's "Read" must clear it to show a post of either kind.
  await page.click('[data-testid="patchnotes-filter-news"]')
  const news = await settle(() => rowKinds(page), (k) => k.length === 3, { timeoutMs: 10_000, pollMs: 100 })
  check('the News filter shows only news posts', news.every((k) => k === 'news'), news.join(','))

  await page.click('[data-testid="nav-preferences"]')
  await page.click('[data-testid="prefs-rail-patchnotes"]', { timeout: 15_000 })
  const sw = '[data-testid="pref-patch-notes-launch"] input'
  await page.waitForSelector(sw, { timeout: 15_000 })
  check('the Preferences switch is ON by default', await page.isChecked(sw))
}

// ---- launch 2: a new post in each section -------------------------------------------------------

async function secondLaunch(page: Page, stub: Stub): Promise<void> {
  await page.waitForSelector(NOTICE, { timeout: 30_000 }).catch(() => undefined)
  const text = await textOf(page, '[data-testid="patchnotes-notice-text"]')
  check('a launch that finds new posts says so, naming the newest', text.includes('Your Epic Awaits. Legendary Weapons Return.') && text.includes('and 1 more'), text)
  check(
    '…the requests were the two indexes, then the two new posts first',
    stub.requests.slice(0, 4).join(' ') === `/patch-notes /news /news/${NEWEST_NEWS} /patch-notes/${NEWEST}`,
    stub.requests.join(' ')
  )
  check('…and the badge counts both', (await settle(() => textOf(page, BADGE), (t) => t === '2', { timeoutMs: 10_000 })) === '2')

  await page.click('[data-testid="patchnotes-notice-open"]')
  await page.waitForSelector(VIEW, { timeout: 15_000 })
  const shown = await settle(() => page.getAttribute(DETAIL, 'data-page'), (p) => p === NEWEST_NEWS, { timeoutMs: 10_000 })
  check('"Read" opens the tab ON the announced post', shown === NEWEST_NEWS, String(shown))
  check('…with the filter back on All', (await settle(() => rowPages(page), (p) => p.length === 8, { timeoutMs: 10_000 })).length === 8)
  await settle(() => textOf(page, BODY), (t) => t.includes('Epic'), { timeoutMs: 10_000 })
  check('…its class table drawn as a table', (await countOf(page, `${BODY} table tr`)) === 17, String(await countOf(page, `${BODY} table tr`)))
  check('…and the notice is gone', await settle(() => countOf(page, NOTICE), (c) => c === 0, { timeoutMs: 10_000 }).then((c) => c === 0))

  await page.click(`${ROW}[data-page="${NEWEST}"]`)
  // Waits on the note's own line: "Reincarnation" is in the epics post too.
  const body = await settle(() => textOf(page, BODY), (t) => t.includes('Throwing a spear'), { timeoutMs: 10_000 })
  check('the new patch note has its body drawn from the sanitized tree', body.includes('Throwing a spear now throws the pointed end forward'), body.slice(0, 80))
  check('…its headings are real headings', (await countOf(page, `${BODY} h2`)) === 6)
  check('…and with both read the badge is gone', await settle(() => countOf(page, BADGE), (c) => c === 0, { timeoutMs: 10_000 }).then((c) => c === 0))

  const before = stub.requests.length
  await page.click('[data-testid="patchnotes-check"]')
  const after = await settle(() => Promise.resolve(stub.requests.length), (x) => x >= before + 4, { timeoutMs: 15_000, pollMs: 100 })
  await settle(() => page.isEnabled('[data-testid="patchnotes-check"]'), (ok) => ok, { timeoutMs: 15_000 })
  check(
    '"Check now" asks for the two indexes and the newest post of each only',
    after === before + 4 && stub.requests.slice(before).join(' ') === `/patch-notes /news /news/${NEWEST_NEWS} /patch-notes/${NEWEST}`,
    stub.requests.slice(before).join(' ')
  )

  await page.click('[data-testid="nav-preferences"]')
  await page.click('[data-testid="prefs-rail-patchnotes"]', { timeout: 15_000 })
  const sw = '[data-testid="pref-patch-notes-launch"] input'
  await page.click(sw)
  check('the switch turns off', await settle(() => page.isChecked(sw), (c) => !c, { timeoutMs: 10_000 }).then((c) => !c))
}

// ---- launch 3: switched off ---------------------------------------------------------------------

async function thirdLaunch(page: Page, stub: Stub): Promise<void> {
  await page.click(NAV)
  const pages = await settle(() => rowPages(page), (p) => p.length === 8, { timeoutMs: 15_000, pollMs: 100 })
  check('with the switch off the saved posts still draw', pages.length === 8, String(pages.length))
  const n = await settleStable(() => Promise.resolve(stub.requests.length), { pollMs: 1_500, stable: 4, timeoutMs: 30_000 })
  check('…and the launch made no request at all', n === 0, stub.requests.join(' '))
}

async function main(): Promise<void> {
  await buildIfStale()
  const stub = await startStub()
  const userData = makeUserData()
  let page: Page | null = null
  try {
    console.log('launch 1: the site one post earlier in each section…')
    let run = await launch(userData, stub)
    page = run.page
    watchConsole(page)
    await firstLaunch(page, stub)
    if (failures.length) await dumpArtifacts(page, 'patch-notes-1-FAIL')
    await run.close()

    console.log('launch 2: a new post in each section…')
    stub.requests.length = 0
    stub.serveFull()
    run = await launch(userData, stub)
    page = run.page
    watchConsole(page)
    await secondLaunch(page, stub)
    if (failures.length) await dumpArtifacts(page, 'patch-notes-2-FAIL')
    await run.close()

    console.log('launch 3: the switch off…')
    stub.requests.length = 0
    run = await launch(userData, stub)
    page = run.page
    watchConsole(page)
    await thirdLaunch(page, stub)
    if (failures.length) await dumpArtifacts(page, 'patch-notes-3-FAIL')
    await run.close()

    check('no renderer console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  } finally {
    await stub.close()
    await removeUserData(userData)
  }
  reportRun()
}

main().catch((err: unknown) => {
  console.error('e2e: harness error -', err)
  note('the patch-notes spec did not complete')
  process.exitCode = 1
})
