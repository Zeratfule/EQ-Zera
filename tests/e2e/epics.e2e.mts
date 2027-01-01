/**
 * THE EPICS TAB (Rulers of Kunark) - one class's epic 1.0, end to end.
 *
 * In order: the nav row mounts the tab on some class; picking Rogue shows Ragebringer, where it
 * starts, a "0 of N steps" bar, the key pieces and both guide links (the eqprogression.com one is the
 * class's own epic page); tracking it and ticking step 1 moves the bar to "1 of N"; the Quests tab
 * then lists the epic as tracked and its page shows the same step ticked (ONE store, not two);
 * Beastlord, which has no wiki walkthrough, says so and still links its guide; the Quests tab's epic
 * guides row for Wizard opens this tab on Wizard, and that pick survives leaving the tab.
 *
 * Run: node --import tsx tests/e2e/run-all.mts epics
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { ARTIFACTS, buildIfStale, check, dumpArtifacts, failures, note, reportRun, settle } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture } from './logFixture.mjs'

const NAV = '[data-testid="nav-epics"]'
const NAV_QUESTS = '[data-testid="nav-quests"]'
const VIEW = '[data-testid="epics-view"]'
const PROGRESS = '[data-testid="epics-progress-text"]'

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

function attrOf(page: Page, sel: string, attr: string): Promise<string> {
  return page.evaluate(([s, a]) => document.querySelector(s)?.getAttribute(a) ?? '', [sel, attr] as const)
}

async function answerNotice(page: Page): Promise<void> {
  if ((await page.$('[data-testid="telemetry-notice"]')) === null) return
  await page.click('[data-testid="telemetry-notice-off"]')
}

/** Pick a class off the menu. */
async function pickClass(page: Page, cls: string): Promise<void> {
  await page.click('[data-testid="epics-class"]')
  await page.click(`[data-testid="epics-class-option"][data-class="${cls}"]`)
  await settle(() => attrOf(page, VIEW, 'data-class'), (c) => c === cls, { timeoutMs: 10_000 })
}

async function stepOpen(page: Page): Promise<boolean> {
  if (!check('the Epics nav row is on the rail', await appears(page, NAV, 60_000))) return false
  await page.click(NAV)
  if (!check('clicking it mounts the Epics view', await appears(page, VIEW))) return false
  note(`opened on ${await attrOf(page, VIEW, 'data-class')}`)
  return true
}

async function stepRogue(page: Page): Promise<void> {
  await pickClass(page, 'Rogue')
  check('Rogue shows Ragebringer', (await textOf(page, '[data-testid="epics-weapon"]')) === 'Ragebringer')
  check('…and where it starts', (await textOf(page, '[data-testid="epics-start"]')).startsWith('Starts with'))
  const progress = await textOf(page, PROGRESS)
  check('…a progress line with nothing done yet', /^0 of \d+ steps$/.test(progress), progress)
  check('…the key pieces', await appears(page, '[data-testid="epics-key-piece"]', 5000))
  const guide = await attrOf(page, '[data-testid="epics-link-eqprogression"]', 'href')
  check('…the class guide on eqprogression.com', guide === 'https://www.eqprogression.com/rogue-1-0-epic-quest/', guide)
  const wiki = await attrOf(page, '[data-testid="epics-link-wiki"]', 'href')
  check('…and the wiki page', wiki.startsWith('https://eqlwiki.com/Rogue_Epic_Quest'), wiki)
}

async function stepTrackAndTick(page: Page): Promise<void> {
  await settle(() => page.isEnabled('[data-testid="epics-track"]'), (on) => on, { timeoutMs: 15_000 })
  await page.click('[data-testid="epics-track"]')
  const label = await settle(() => textOf(page, '[data-testid="epics-track"]'), (t) => t.toUpperCase() === 'TRACKING', { timeoutMs: 10_000 })
  check('Track this epic pins it', label.toUpperCase() === 'TRACKING', label)
  await page.click('[data-testid="epics-steps"] [data-testid="quest-step-check"][data-step="0"]')
  const progress = await settle(() => textOf(page, PROGRESS), (t) => t.startsWith('1 of'), { timeoutMs: 10_000 })
  check('ticking step 1 moves the bar', /^1 of \d+ steps$/.test(progress), progress)
}

async function stepSharedWithQuests(page: Page): Promise<void> {
  await page.click(NAV_QUESTS)
  await appears(page, '[data-testid="quests-view"]')
  const tracked = await settle(() => textOf(page, '[data-testid="quest-tracked"]'), (t) => t.includes('Rogue Epic Quest'), { timeoutMs: 10_000 })
  check('the Quests tab lists the epic as tracked', tracked.includes('Rogue Epic Quest'), tracked)
  await page.click('[data-testid="quest-tracked-row"]')
  await appears(page, '[data-testid="quest-page"]')
  const ticked = await settle(
    () => attrOf(page, '[data-testid="quest-step"][data-step="0"]', 'data-checked'),
    (v) => v === 'true',
    { timeoutMs: 10_000 }
  )
  check('…and its page shows the same step ticked', ticked === 'true', ticked)
  await page.click('[data-testid="quest-back"]')
}

async function stepBeastlord(page: Page): Promise<void> {
  await page.click(NAV)
  await appears(page, VIEW)
  await pickClass(page, 'Beastlord')
  // The wiki wrote the walkthrough in December 2026; until then this class had the empty state.
  check('Beastlord has its walkthrough', (await page.locator('[data-testid="epics-empty"]').count()) === 0)
  check('…names the weapon', (await textOf(page, '[data-testid="epics-weapon"]')) === 'Claw of the Savage Spirit')
  const guide = await attrOf(page, '[data-testid="epics-link-eqprogression"]', 'href')
  check('…and still links its guide', guide === 'https://www.eqprogression.com/beastlord-1-0-epic-quest/', guide)
}

async function stepFromQuests(page: Page): Promise<void> {
  await page.click(NAV_QUESTS)
  await appears(page, '[data-testid="quests-view"]')
  await page.click('[data-testid="quests-filter-epics"]')
  await appears(page, '[data-testid="quest-epics"]')
  await page.click('[data-testid="quest-epic-open-tab"][data-class="Wizard"]')
  const cls = await settle(() => attrOf(page, VIEW, 'data-class'), (c) => c === 'Wizard', { timeoutMs: 10_000 })
  check("the Quests tab's epic row opens this tab on that class", cls === 'Wizard', cls)
  await page.click('[data-testid="nav-overview"]')
  await settle(() => page.$(VIEW), (el) => el === null, { timeoutMs: 10_000 })
  await page.click(NAV)
  await appears(page, VIEW)
  check('…and the pick survives leaving the tab', (await attrOf(page, VIEW, 'data-class')) === 'Wizard')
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

async function main(): Promise<void> {
  buildIfStale()
  const { app, close } = await launchOnFixture('e2e-deep-link.log')
  let page: Page | null = null
  try {
    page = await mainWindow(app)
    await page.waitForSelector('[data-testid="nav-overview"]', { timeout: 60_000 })
    await answerNotice(page)
    if (await stepOpen(page)) {
      await stepRogue(page)
      await stepTrackAndTick(page)
      note(`screenshot: ${await screenshot(app, page, 'epics-rogue.png')}`)
      await stepSharedWithQuests(page)
      await stepBeastlord(page)
      await stepFromQuests(page)
    }
    if (failures.length && page) await dumpArtifacts(page, 'epics-FAIL')
  } finally {
    await close()
  }
  reportRun()
}

void main()
