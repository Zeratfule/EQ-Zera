/**
 * THE TRAVEL TAB - zone-to-zone directions, end to end.
 *
 * In order: the nav row mounts the tab and From follows the zone the log last put the character in
 * (the fixture ends in Nagafen's Lair); picking South Qeynos to East Freeport gives the one
 * translocator step with its cost, sources and an estimated time; the swap button swaps the picks;
 * a longer trip lists several steps and a total; a closed zone (Kael Drakkel) is refused with its
 * reason; the picks survive leaving the tab; a step's Map button opens the Maps tab on that zone
 * with the exit marked; at a narrow window nothing scrolls sideways. A screenshot lands in the
 * artifacts. All of that runs with the clock pinned BEFORE Kunark's launch (Kunark closed, the toggle
 * says when it opens); a second launch pinned AFTER it checks Kunark is open and that East Freeport
 * to Cabilis routes through Timorous Deep.
 *
 * Run: node --import tsx tests/e2e/run-all.mts travel
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { ARTIFACTS, buildIfStale, check, countOf, dumpArtifacts, failures, note, reportRun, settle } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture } from './logFixture.mjs'

/**
 * THE CLOCK IS PINNED (EQ_E2E_NOW, honoured only under EQ_E2E=1), so both sides of Kunark's launch
 * day are checked on any day the suite runs: the main walk runs before launch, then a second launch
 * runs after it. Local noon, so the local-day gate is unambiguous in any time zone.
 */
const PRE_LAUNCH = new Date(2026, 11, 3, 12).toISOString()
const POST_LAUNCH = new Date(2026, 11, 9, 12).toISOString()

const NAV = '[data-testid="nav-travel"]'
const VIEW = '[data-testid="travel-view"]'
const FROM = '[data-testid="travel-from"]'
const TO = '[data-testid="travel-to"]'
const SWAP = '[data-testid="travel-swap"]'
const STEP = '[data-testid="travel-step"]'
const TOTAL = '[data-testid="travel-total"]'

function appears(page: Page, sel: string, ms = 20_000): Promise<boolean> {
  return page.waitForSelector(sel, { timeout: ms }).then(
    () => true,
    () => false
  )
}

async function textOf(page: Page, sel: string): Promise<string> {
  const raw = await page.evaluate((s) => (document.querySelector(s) as HTMLElement | null)?.innerText ?? '', sel)
  return raw.replace(/\s+/g, ' ').trim()
}

function stepTexts(page: Page): Promise<string[]> {
  return page.evaluate((sel) => [...document.querySelectorAll(sel)].map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim()), STEP)
}

async function answerNotice(page: Page): Promise<void> {
  if ((await countOf(page, '[data-testid="telemetry-notice"]')) === 0) return
  await page.click('[data-testid="telemetry-notice-off"]')
}

/** Type into a zone picker and take the first match. */
async function pick(page: Page, sel: string, name: string): Promise<void> {
  await page.click(sel)
  await page.fill(sel, name)
  await page.waitForSelector('[role="listbox"] li', { timeout: 10_000 })
  await page.keyboard.press('Enter')
  await settle(() => page.inputValue(sel), (v) => v === name, { timeoutMs: 10_000 })
}

async function stepOpen(page: Page): Promise<boolean> {
  if (!check('the Travel nav row is on the rail', await appears(page, NAV, 60_000))) return false
  await page.click(NAV)
  if (!check('clicking it mounts the Travel view', await appears(page, VIEW))) return false
  const from = await settle(() => page.inputValue(FROM), (v) => v !== '', { timeoutMs: 20_000 })
  check('From follows the zone the log last showed', from === "Nagafen's Lair", from)
  check('…and says so', (await textOf(page, VIEW)).includes('Where you are now'))
  return true
}

async function stepHereAndKunark(page: Page): Promise<void> {
  const kunark = await textOf(page, '[data-testid="travel-opt-kunark"]')
  check('before launch the Kunark toggle says when it opens', kunark.includes('Opens on Dec 8, 2026'), kunark)
  check('…that its routes come from the patched game maps', kunark.includes('game maps in the Dec 1 patch'), kunark)
  check('…and follows the date, not a click', (await page.isDisabled('[data-testid="travel-opt-kunark"] input')) === true)
  check('…and is off', (await page.isChecked('[data-testid="travel-opt-kunark"] input')) === false)
  await pick(page, FROM, 'South Qeynos')
  if (!check('a picked From offers "Use where I am"', await appears(page, '[data-testid="travel-use-here"]', 10_000))) return
  await page.click('[data-testid="travel-use-here"]')
  const back = await settle(() => page.inputValue(FROM), (v) => v === "Nagafen's Lair", { timeoutMs: 10_000 })
  check('…which puts From back on the log zone', back === "Nagafen's Lair", back)
}

async function stepTranslocator(page: Page): Promise<void> {
  await pick(page, FROM, 'South Qeynos')
  await pick(page, TO, 'East Freeport')
  const steps = await settle(() => stepTexts(page), (s) => s.length === 1, { timeoutMs: 15_000 })
  const one = steps[0] ?? ''
  check('South Qeynos to East Freeport is one step', steps.length === 1, String(steps.length))
  check('…talk to the translocator, at a /loc', /Talk to Translocator Sedina at loc \(-?\d+, -?\d+\)/.test(one), one)
  check('…with its cost', one.includes('1pp per level'), one)
  check('…its sources', one.includes('Sources:') && one.includes('EQL wiki: Translocators'), one)
  check('…and an estimated time', /about \d+ (s|min)/.test(one), one)
  check('the total is stated', /^About .+ in total/.test(await textOf(page, TOTAL)))
  check('…with the /loc order said', (await textOf(page, VIEW)).includes('/loc order'))
}

async function stepSwap(page: Page): Promise<void> {
  await page.click(SWAP)
  const from = await settle(() => page.inputValue(FROM), (v) => v === 'East Freeport', { timeoutMs: 10_000 })
  check('Swap swaps From and To', from === 'East Freeport' && (await page.inputValue(TO)) === 'South Qeynos', from)
}

async function stepLonger(page: Page): Promise<void> {
  await pick(page, FROM, 'Halas')
  await pick(page, TO, 'Rivervale')
  const steps = await settle(() => stepTexts(page), (s) => s.length > 4, { timeoutMs: 15_000 })
  check('Halas to Rivervale lists several steps', steps.length > 4, String(steps.length))
  // a classic trip: unchanged by Kunark (unconfirmed translocators are kept off classic routes)
  check('…each a zone line with a /loc', steps.every((s) => /zone line to .+ at loc \(/.test(s)), steps[0] ?? '')
  check('…starting in Halas', steps[0]?.startsWith('Zone 1: Halas') === true, steps[0] ?? '')
}

async function stepClosed(page: Page): Promise<void> {
  await pick(page, TO, 'Kael Drakkel')
  const ok = await appears(page, '[data-testid="travel-closed"]', 10_000)
  check('a Velious zone is refused with its reason', ok && (await textOf(page, '[data-testid="travel-closed"]')).includes('not open'))
  await pick(page, TO, 'Cabilis')
  const kunark = await settle(() => textOf(page, '[data-testid="travel-closed"]'), (t) => t.includes('Cabilis'), { timeoutMs: 10_000 })
  check('before launch a Kunark zone (Cabilis) says when it opens', kunark.includes('Kunark opens on Dec 8, 2026'), kunark)
  await pick(page, TO, 'Rivervale')
}

/** The second launch, clock pinned after Dec 8: Kunark is open and routed through Timorous Deep. */
async function stepAfterLaunch(page: Page): Promise<void> {
  if (!check('after launch the Travel tab mounts', await appears(page, NAV, 60_000))) return
  await page.click(NAV)
  if (!check('…the view is there', await appears(page, VIEW))) return
  const kunark = await textOf(page, '[data-testid="travel-opt-kunark"]')
  check('after launch the Kunark toggle says Kunark is open', kunark.includes('Kunark is open'), kunark)
  check('…and is on', (await page.isChecked('[data-testid="travel-opt-kunark"] input')) === true)
  await pick(page, FROM, 'East Freeport')
  await pick(page, TO, 'Cabilis')
  const steps = await settle(() => stepTexts(page), (s) => s.length > 2, { timeoutMs: 15_000 })
  check('…Cabilis is no longer refused', (await countOf(page, '[data-testid="travel-closed"]')) === 0)
  check('…East Freeport to Cabilis is a route of several steps', steps.length > 2, String(steps.length))
  check('…that goes through Timorous Deep', steps.some((s) => s.includes('Timorous Deep')), steps.join(' | '))
}

/** Launch on the fixture with the clock pinned to `nowIso`. */
function launchAt(nowIso: string): ReturnType<typeof launchOnFixture> {
  return launchOnFixture('e2e-deep-link.log', { maps: true, env: { EQ_E2E_NOW: nowIso } })
}

async function stepRemembered(page: Page): Promise<void> {
  await page.click('[data-testid="nav-loot"]')
  await settle(() => countOf(page, VIEW), (n) => n === 0, { timeoutMs: 10_000 })
  await page.click(NAV)
  await appears(page, VIEW)
  check('leaving and returning keeps From', (await page.inputValue(FROM)) === 'Halas')
  check('…and To', (await page.inputValue(TO)) === 'Rivervale')
}

async function stepMap(page: Page): Promise<void> {
  await page.click(`${STEP} [data-testid="travel-step-map"]`)
  const marked = await appears(page, '[data-testid="maps-target-banner"]', 20_000)
  check('a step opens the Maps tab with the exit marked', marked)
  const chip = await settle(() => textOf(page, '[data-testid="maps-zone-chip"]'), (t) => t !== '', { timeoutMs: 15_000 })
  check('…on that step zone', chip === 'halas', chip)
  check('…with the exit drawn on the map', await appears(page, '[data-testid="maps-target-marker"]', 10_000))
  await page.click(NAV)
  await appears(page, VIEW)
}

function sideways(page: Page): Promise<Record<string, number>> {
  return page.evaluate(
    (sels) =>
      Object.fromEntries(
        sels.map(([key, sel]) => {
          const el = sel === '' ? document.documentElement : document.querySelector(sel)
          return [key, el ? Math.max(0, el.scrollWidth - el.clientWidth) : -1]
        })
      ),
    [
      ['document', ''],
      ['content', '[data-testid="app-content"]'],
      ['view', VIEW],
      ['steps', '[data-testid="travel-steps"]']
    ]
  )
}

async function screenshot(app: ElectronApplication, page: Page, name: string): Promise<string> {
  const win = await app.browserWindow(page)
  const b64 = await win.evaluate(async (w) => {
    w.webContents.invalidate()
    await w.webContents.capturePage()
    return (await w.webContents.capturePage()).toPNG().toString('base64')
  })
  mkdirSync(ARTIFACTS, { recursive: true })
  const path = join(ARTIFACTS, name)
  writeFileSync(path, Buffer.from(b64, 'base64'))
  return path
}

async function stepNarrow(app: ElectronApplication, page: Page): Promise<void> {
  const win = await app.browserWindow(page)
  note(`screenshot: ${await screenshot(app, page, 'travel-wide.png')}`)
  const wide = await win.evaluate((w) => w.getBounds())
  await win.evaluate((w, b) => {
    w.setMinimumSize(400, 400)
    w.setBounds({ ...b, width: 640 })
  }, wide)
  await settle(() => page.evaluate(() => window.innerWidth), (w) => w <= 660, { timeoutMs: 15_000 })
  const over = await settle(() => sideways(page), (o) => Object.values(o).every((v) => v === 0), { timeoutMs: 10_000 })
  check('at a 640px window nothing scrolls sideways', Object.values(over).every((v) => v === 0), JSON.stringify(over))
  note(`screenshot: ${await screenshot(app, page, 'travel-narrow.png')}`)
  await win.evaluate((w, b) => {
    w.setMinimumSize(900, 600)
    w.setBounds(b)
  }, wide)
}

async function main(): Promise<void> {
  buildIfStale()
  await mainWalk()
  await afterLaunchWalk()
  reportRun()
}

/** A fresh launch with the clock after Kunark's launch day. */
async function afterLaunchWalk(): Promise<void> {
  const { app, close } = await launchAt(POST_LAUNCH)
  try {
    const page = await mainWindow(app)
    await page.waitForSelector('[data-testid="nav-overview"]', { timeout: 60_000 })
    await answerNotice(page)
    await stepAfterLaunch(page)
    if (failures.length) await dumpArtifacts(page, 'travel-after-launch-FAIL')
  } finally {
    await close()
  }
}

/** Everything else, with the clock before Kunark's launch day. */
async function mainWalk(): Promise<void> {
  const { app, close } = await launchAt(PRE_LAUNCH)
  let page: Page | null = null
  try {
    page = await mainWindow(app)
    const consoleErrors: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text())
    })
    page.on('pageerror', (e) => consoleErrors.push(String(e)))
    await page.waitForSelector('[data-testid="nav-overview"]', { timeout: 60_000 })
    await answerNotice(page)
    if (await stepOpen(page)) {
      await stepHereAndKunark(page)
      await stepTranslocator(page)
      await stepSwap(page)
      await stepLonger(page)
      await stepClosed(page)
      await stepRemembered(page)
      await stepMap(page)
      await stepNarrow(app, page)
    } else {
      note('the Travel tab never mounted - every claim below it is unmeasured, not passing')
    }
    check('no renderer console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
    if (failures.length) await dumpArtifacts(page, 'travel-FAIL')
  } finally {
    await close()
  }
}

main().catch((err: unknown) => {
  console.error('e2e: harness error -', err)
  note('the travel spec did not complete')
  process.exitCode = 1
})
