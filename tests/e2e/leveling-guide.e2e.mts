/**
 * THE LEVEL GUIDE TAB, end to end.
 *
 * In order: the nav row mounts the tab; the inputs default to the character (the fixture's own
 * `/who` row states `[50 PAL/MNK/ENC]` and its dings reach 50 in the Plane of Hate); at 50 the
 * Kunark note and the Hate vs Fear disagreement are on screen, the Plane of Hate card is marked as
 * measured, and "Where you leveled fastest" lists the Plane of Hate with a real rate; every source
 * link is an https URL the app can open; a typed level re-ranks the spots and empties the pace list
 * for a band the log never reached; a trio with no healer keeps Lower Guk but warns, and Group
 * turns the warning into a note; the gear pick changes the suggested tier; the inputs survive
 * leaving the tab; Reset returns to the character; the mechanics panel opens with both halves;
 * at a narrow window nothing scrolls sideways. A screenshot of each layout lands in the artifacts.
 *
 * No link is clicked: a click would hand the URL to the real browser.
 *
 * Run: node --import tsx tests/e2e/run-all.mts leveling-guide
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { ARTIFACTS, buildIfStale, check, countOf, dumpArtifacts, failures, note, reportRun, settle } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture, type FixtureLog } from './logFixture.mjs'

const NAV = '[data-testid="nav-levelguide"]'
const VIEW = '[data-testid="levelguide-view"]'
const LEVEL = '[data-testid="levelguide-level"]'
const SPOT = '[data-testid="levelguide-spot"]'
const PACE_ROW = '[data-testid="levelguide-pace-row"]'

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

/** Every drawn spot card: id, fit, measured flag. */
function spots(page: Page): Promise<{ id: string; fit: string; measured: string; line: string }[]> {
  return page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)].map((el) => ({
        id: el.getAttribute('data-spot') ?? '',
        fit: el.getAttribute('data-fit') ?? '',
        measured: el.getAttribute('data-measured') ?? '',
        line: (el.querySelector('[data-testid="levelguide-spot-line"]') as HTMLElement | null)?.innerText ?? ''
      })),
    SPOT
  )
}

/** The three class slots' shown values. */
function slotValues(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [0, 1, 2].map((i) => (document.querySelector(`[data-testid="levelguide-class-${String(i)}"] input`) as HTMLInputElement | null)?.value ?? '?')
  )
}

async function pickOption(page: Page, field: string, value: string): Promise<boolean> {
  await page.click(`[data-testid="${field}"] [role="combobox"]`)
  if (!(await appears(page, `li[data-value="${value}"]`, 10_000))) return false
  await page.click(`li[data-value="${value}"]`)
  await settle(() => countOf(page, 'li[data-value]'), (n) => n === 0, { timeoutMs: 10_000 })
  return true
}

async function answerNotice(page: Page): Promise<void> {
  if ((await countOf(page, '[data-testid="telemetry-notice"]')) === 0) return
  await page.click('[data-testid="telemetry-notice-off"]')
}

async function stepOpen(page: Page): Promise<boolean> {
  if (!check('the Level Guide nav row is on the rail', await appears(page, NAV, 60_000))) return false
  await page.click(NAV)
  return check('clicking it mounts the Level Guide view', await appears(page, VIEW))
}

async function stepDefaults(page: Page, log: FixtureLog): Promise<void> {
  const level = await settle(() => page.inputValue(LEVEL), (v) => v === '50', { timeoutMs: 30_000 })
  check('the level defaults to the stated level (50)', level === '50', level)
  // The fixture's history leaves the CURRENT interval's slots unresolved (only the module's own
  // single-candidate slots are taken; an ambiguous one reads Unknown). A live `/who` is how a
  // player states the loadout, and the guide must follow it.
  const before = await slotValues(page)
  check('with no resolved loadout every slot reads Unknown, never a guess', before.length === 3 && before.every((v) => v === ''), before.join('/'))
  log.append('[50 PAL/MNK/ENC] Primitive (Dark Elf)  ZONE: East Freeport (freporte)  ')
  const slots = await settle(() => slotValues(page), (s) => s.join('/') === 'PAL/MNK/ENC', { timeoutMs: 30_000 })
  check('the trio defaults to the /who loadout', slots.join('/') === 'PAL/MNK/ENC', slots.join('/'))
  const prov = await textOf(page, '[data-testid="levelguide-provenance"]')
  check('…and says it is following the character', /Following your level 50/.test(prov), prov)
  check('the Kunark note shows at 50', (await countOf(page, '[data-testid="levelguide-kunark"]')) === 1)
  const contest = await textOf(page, '[data-testid="levelguide-contest"]')
  check('the Hate vs Fear disagreement is stated', /Hate vs Fear/.test(contest), contest)
}

async function stepMeasured(page: Page): Promise<void> {
  const rows = await settle(() => spots(page), (r) => r.some((s) => s.id === 'hate' && s.measured === '1'), { timeoutMs: 30_000 })
  check('at 50 the 46-50 spots are ranked', ['hate', 'fear'].every((id) => rows.some((r) => r.id === id)), rows.map((r) => r.id).join(','))
  check('the Plane of Hate card is marked as measured by you', rows.some((r) => r.id === 'hate' && r.measured === '1'))
  const chip = await textOf(page, `${SPOT}[data-spot="hate"] [data-testid="levelguide-spot-measured"]`)
  check('…with your own rate in levels per hour', /^You measured [\d.]+ lvl\/hr$/.test(chip), chip)
  const pace = await page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)].map((el) => ({
        zone: el.getAttribute('data-zone') ?? '',
        spot: el.getAttribute('data-spot') ?? '',
        rate: (el.querySelector('[data-testid="levelguide-pace-rate"]') as HTMLElement | null)?.innerText ?? ''
      })),
    PACE_ROW
  )
  const hate = pace.find((p) => p.spot === 'hate')
  check('"Where you leveled fastest" lists the Plane of Hate', hate !== undefined, JSON.stringify(pace))
  check('…with a measured rate, not a dash', hate !== undefined && /lvl\/hr$/.test(hate.rate), hate?.rate ?? '')
  check('…first, as the fastest zone in the band', pace[0]?.spot === 'hate', pace[0]?.zone ?? '')
}

async function stepLinks(page: Page): Promise<void> {
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="levelguide-source-link"]')].map((a) => a.getAttribute('href') ?? '')
  )
  check('the spot cards carry source links', hrefs.length > 5, String(hrefs.length))
  check('…every one https', hrefs.every((h) => h.startsWith('https://')), hrefs.filter((h) => !h.startsWith('https://')).join(' '))
  check('…and none to a seller or SEO site', hrefs.every((h) => !/ggwtb|iggm|everquestlegends\.wiki/.test(h)))
}

/** The level box can be emptied with Backspace while typing, and leaving it empty puts the level back. */
async function stepClearLevel(page: Page): Promise<void> {
  await page.click(LEVEL)
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  const empty = await settle(() => page.inputValue(LEVEL), (v) => v === '', { timeoutMs: 5_000 })
  check('Backspace empties the level box without it snapping back', empty === '', empty)
  await page.keyboard.type('35')
  const typed = await settle(() => page.inputValue(LEVEL), (v) => v === '35', { timeoutMs: 5_000 })
  check('…and a new level can be typed in', typed === '35', typed)
  const rows = await settle(() => spots(page), (r) => r.some((s) => s.id === 'lowerguk') && !r.some((s) => s.id === 'befallen'), { timeoutMs: 15_000 })
  check('…which re-ranks for 35', rows.some((r) => r.id === 'lowerguk') && !rows.some((r) => r.id === 'befallen'))
  // Select-all then one Backspace: no single digit is left behind to commit, so the box is empty.
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Backspace')
  check('the box can be left empty', (await page.inputValue(LEVEL)) === '')
  await page.keyboard.press('Tab')
  const back = await settle(() => page.inputValue(LEVEL), (v) => v === '35', { timeoutMs: 5_000 })
  check('leaving the box empty puts the last good level back', back === '35', back)
}

async function stepLevel(page: Page): Promise<void> {
  await page.fill(LEVEL, '20')
  const rows = await settle(() => spots(page), (r) => r.some((s) => s.id === 'befallen') && !r.some((s) => s.id === 'hate'), { timeoutMs: 15_000 })
  check('typing level 20 re-ranks: Befallen in, the planes out', rows.some((r) => r.id === 'befallen') && !rows.some((r) => r.id === 'hate'))
  check('the Kunark note is gone below 30', (await countOf(page, '[data-testid="levelguide-kunark"]')) === 0)
  const empty = await textOf(page, '[data-testid="levelguide-pace-empty"]')
  check('the pace list says the log never reached levels 18-22', /levels 18-22/.test(empty), empty)
  const prov = await textOf(page, '[data-testid="levelguide-provenance"]')
  check('…and the inputs say they are your own picks now', /your own picks/.test(prov), prov)
}

async function stepTrio(page: Page): Promise<void> {
  await page.fill(LEVEL, '30')
  check('slot 1 takes Warrior', await pickOption(page, 'levelguide-class-0', 'WAR'))
  const solo = await settle(() => spots(page), (r) => r.some((s) => s.id === 'lowerguk' && s.fit === 'warn'), { timeoutMs: 15_000 })
  const guk = solo.find((r) => r.id === 'lowerguk')
  check('WAR/MNK/ENC solo keeps Lower Guk but warns', guk?.fit === 'warn', JSON.stringify(guk))
  check('…saying it needs a healer', /needs a healer/.test(guk?.line ?? ''), guk?.line ?? '')
  const firstWarn = solo.findIndex((r) => r.fit === 'warn')
  check('…ranked below every spot the trio can run', solo.slice(0, firstWarn).every((r) => r.fit === 'fits'))
  await page.click('[data-testid="levelguide-mode-group"]')
  const group = await settle(() => spots(page), (r) => r.some((s) => s.id === 'lowerguk' && s.fit === 'fits'), { timeoutMs: 15_000 })
  const g = group.find((r) => r.id === 'lowerguk')
  check('grouped, the gap becomes a bring-a-healer note', g?.fit === 'fits' && /bring a healer in the group/.test(g.line), g?.line ?? '')
}

async function stepGear(page: Page): Promise<void> {
  check('the gear select takes Planar gear', await pickOption(page, 'levelguide-gear', 'planar'))
  const tier = await settle(() => textOf(page, '[data-testid="levelguide-tier"]'), (t) => t.includes('D3-D4'), { timeoutMs: 10_000 })
  check('planar gear suggests D3-D4', tier.includes('D3-D4'), tier)
  const advice = await textOf(page, '[data-testid="levelguide-tier-advice"]')
  check('…and says plainly it is community advice', /^Community advice, not official/.test(advice), advice)
}

async function stepRemembered(page: Page): Promise<void> {
  await page.click('[data-testid="nav-loot"]')
  await settle(() => countOf(page, VIEW), (n) => n === 0, { timeoutMs: 10_000 })
  await page.click(NAV)
  await appears(page, VIEW)
  // The override is read once the active character's log path is known (it is keyed by it).
  const kept = await settle(() => page.inputValue(LEVEL), (v) => v === '30', { timeoutMs: 10_000 })
  check('leaving and returning keeps the typed level', kept === '30', kept)
  const slots = await settle(() => slotValues(page), (s) => s.join('/') === 'WAR/MNK/ENC', { timeoutMs: 10_000 })
  check('…the changed trio', slots.join('/') === 'WAR/MNK/ENC', slots.join('/'))
  check('…and the gear', (await textOf(page, '[data-testid="levelguide-tier"]')).includes('D3-D4'))
  await page.click('[data-testid="levelguide-reset"]')
  const level = await settle(() => page.inputValue(LEVEL), (v) => v === '50', { timeoutMs: 10_000 })
  check('Back to my character restores the stated level', level === '50', level)
  check('…and the detected trio', (await slotValues(page)).join('/') === 'PAL/MNK/ENC')
}

async function stepMechanics(page: Page): Promise<void> {
  await page.click('[data-testid="levelguide-mechanics-toggle"]')
  const official = await settle(() => countOf(page, '[data-testid="levelguide-mechanics-official"] [data-testid="levelguide-mechanic"]'), (n) => n > 0, { timeoutMs: 10_000 })
  const community = await countOf(page, '[data-testid="levelguide-mechanics-community"] [data-testid="levelguide-mechanic"]')
  check('the mechanics panel opens with confirmed facts and community findings', official > 0 && community > 0, `${String(official)} / ${String(community)}`)
  const text = await textOf(page, '[data-testid="levelguide-mechanics-official"]')
  check('…including no hell levels and the group cap', /No hell levels/.test(text) && /cap at 4/.test(text))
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
      ['view', VIEW]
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
  note(`screenshot: ${await screenshot(app, page, 'levelguide-wide.png')}`)
  const win = await app.browserWindow(page)
  const wide = await win.evaluate((w) => w.getBounds())
  await win.evaluate((w, b) => {
    w.setMinimumSize(400, 400)
    w.setBounds({ ...b, width: 640 })
  }, wide)
  await settle(() => page.evaluate(() => window.innerWidth), (w) => w <= 660, { timeoutMs: 15_000 })
  const over = await settle(() => sideways(page), (o) => Object.values(o).every((v) => v === 0), { timeoutMs: 10_000 })
  check('at a 640px window nothing scrolls sideways', Object.values(over).every((v) => v === 0), JSON.stringify(over))
  note(`screenshot: ${await screenshot(app, page, 'levelguide-narrow.png')}`)
  await win.evaluate((w, b) => {
    w.setMinimumSize(900, 600)
    w.setBounds(b)
  }, wide)
}

async function main(): Promise<void> {
  buildIfStale()
  const { app, close, log } = await launchOnFixture('e2e-leveling.log')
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
      await stepDefaults(page, log)
      await stepMeasured(page)
      await stepLinks(page)
      await stepNarrow(app, page)
      await stepLevel(page)
      await stepClearLevel(page)
      await stepTrio(page)
      await stepGear(page)
      await stepRemembered(page)
      await stepMechanics(page)
    } else {
      note('the Level Guide tab never mounted - every claim below it is unmeasured, not passing')
    }
    check('no renderer console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
    if (failures.length) await dumpArtifacts(page, 'leveling-guide-FAIL')
  } finally {
    await close()
  }
  reportRun()
}

main().catch((err: unknown) => {
  console.error('e2e: harness error -', err)
  note('the leveling-guide spec did not complete')
  process.exitCode = 1
})
