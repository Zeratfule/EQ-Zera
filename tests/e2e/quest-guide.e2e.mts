/**
 * Headless Electron integration test for the QUEST GUIDE (quest guide wave, 2026-12-09).
 *
 * THE CLAIM. A quest page opens on what to do NEXT and where: the first unticked step, its place
 * chips, what it needs, a "Route from <here>" link into the Travel tab and a map jump. Every step
 * has a closed "Where" row naming the items it needs (with their droppers) and the NPCs it links.
 * The required items not yet looted are listed by zone, and "Show on map" opens a zone with this
 * quest's points pinned. The Epics tab draws the same next-step card over its checklist.
 *
 * THE QUEST IS "Hate, Betrayal, and Trust" (the quest-locations spec's worked example), on the maps
 * fixture, whose log leaves the character in The Southern Desert of Ro.
 *
 * Screenshots land in the e2e artifacts folder: quest-guide-page, quest-guide-where, epics-guide.
 *
 * Run: `node --import tsx tests/e2e/run-all.mts quest-guide`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { ARTIFACTS, buildIfStale, check, countOf, dumpArtifacts, failures, note, reportRun, settle, waitHydrated } from './appHarness.mjs'
import { mainWindow, makeUserData, removeUserData } from './appWindow.mjs'
import { launchOnFixture, stageFixture } from './logFixture.mjs'

const QUEST = 'Hate, Betrayal, and Trust'
let APP: ElectronApplication | null = null
const NAV_QUESTS = '[data-testid="nav-quests"]'
const SEARCH = '[data-testid="quests-search"]'
const ROW = '[data-testid="quest-row"]'
const PAGE = '[data-testid="quest-page"]'
const TITLE = '[data-testid="quest-page-title"]'
const NEXT = '[data-testid="quest-next-step"]'
const STILL = '[data-testid="quest-still-needed"]'
const MAP_ZONE = '[data-testid="quest-map-zone"]'
const ROUTE = '[data-testid="quest-next-route"]'
const QPIN = '[data-testid="maps-quest-pin"]'

const text = async (page: Page, sel: string): Promise<string> =>
  ((await page.evaluate((s) => (document.querySelector(s) as HTMLElement | null)?.innerText ?? '', sel)) || '').replace(/\s+/g, ' ').trim()

const attr = (page: Page, sel: string, name: string): Promise<string> =>
  page.evaluate(([s, n]) => document.querySelector(s)?.getAttribute(n) ?? '', [sel, name] as const)

const appears = (page: Page, sel: string, ms = 20_000): Promise<boolean> =>
  page.waitForSelector(sel, { timeout: ms }).then(
    () => true,
    () => false
  )

/** The window's own surface (page.screenshot waits on a frame a hidden window never paints). */
async function capture(page: Page, tag: string): Promise<void> {
  if (!APP) return
  const url = page.url()
  const b64 = await APP.evaluate(async ({ BrowserWindow }, u) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL() === u)
    if (!w) return ''
    w.webContents.invalidate()
    await w.webContents.capturePage()
    await new Promise((r) => setTimeout(r, 400))
    return (await w.webContents.capturePage()).toPNG().toString('base64')
  }, url)
  if (b64 === '') return
  mkdirSync(ARTIFACTS, { recursive: true })
  writeFileSync(join(ARTIFACTS, `${tag}.png`), Buffer.from(b64, 'base64'))
  console.log(`artifact: ${join(ARTIFACTS, `${tag}.png`)}`)
}

async function openQuestPage(page: Page): Promise<boolean> {
  if ((await countOf(page, '[data-testid="telemetry-notice"]')) > 0) await page.click('[data-testid="telemetry-notice-off"]')
  await page.click(NAV_QUESTS, { timeout: 30_000 })
  await page.waitForSelector(`${SEARCH}, ${TITLE}`, { timeout: 60_000 })
  if ((await text(page, TITLE)) === QUEST) return true
  await page.fill(SEARCH, 'Hate, Betrayal')
  await settle(() => countOf(page, ROW), (n) => n >= 1 && n <= 80, { timeoutMs: 15_000 })
  await page.evaluate(
    ([sel, name]) => {
      for (const el of document.querySelectorAll(sel)) if ((el as HTMLElement).innerText.includes(name)) return (el as HTMLElement).click()
    },
    [ROW, QUEST] as const
  )
  await page.waitForSelector(PAGE, { timeout: 20_000 }).catch(() => undefined)
  return check(`the Quests tab opens ${QUEST}`, (await text(page, TITLE)) === QUEST)
}

async function stepNextCard(page: Page): Promise<void> {
  check('the page opens on a NEXT STEP card', await appears(page, NEXT, 10_000))
  check('…on step 1, nothing done yet', (await attr(page, NEXT, 'data-step')) === '0')
  check('…quoting the step', (await text(page, '[data-testid="quest-next-step-text"]')).includes('Retainer Ozval'))
  check('…with its place chip in Lake Nerius', (await countOf(page, `${NEXT} [data-testid="quest-loc-chip"][data-zone="lakenerius"]`)) >= 1)
  const route = await text(page, ROUTE)
  check('…and a route from where the log left the character', /^route from .+ to lake nerius$/i.test(route), route)
  check('…and a map jump for that zone', (await attr(page, '[data-testid="quest-next-map"]', 'data-zone')) === 'lakenerius')
}

async function stepStillAndMap(page: Page): Promise<void> {
  const head = await text(page, STILL)
  check('the Items section lists the four required items, none looted', /items · 0 of 4 looted/i.test(head), head.slice(0, 80))
  const src = await page.evaluate((s) => document.querySelector(`${s} [data-testid="quest-need-item"][data-item="Peerless Sapphire"]`)?.textContent ?? '', STILL)
  check('…the sapphire from the step that hands it over', src.includes('from Merchant Tyslin') && src.includes('step 3'), src)
  check('…the old "Where to get it" list is gone', (await countOf(page, '[data-testid="quest-item-sources"]')) === 0)
  check('…item names still open the Loot tab', (await countOf(page, `${STILL} [data-testid="quest-item-chip"]`)) === 4)
  check('…grouped by zone', (await countOf(page, `${STILL} [data-testid="quest-still-group"]`)) >= 1)
  check('…the ring under its dropper', (await countOf(page, `${STILL} [data-testid="quest-need-item"][data-item="Ancient Signet Ring of House Everling"] [data-testid="quest-loc-chip"]`)) >= 1)
  const zones = await page.evaluate((s) => [...document.querySelectorAll(s)].map((el) => el.getAttribute('data-zone')), MAP_ZONE)
  check('"Show on map" offers Lake Nerius and Ak\'Anon', zones.includes('lakenerius') && zones.includes('akanon'), JSON.stringify(zones))
  await capture(page, 'quest-guide-page')
}

async function stepWhereRow(page: Page): Promise<void> {
  const row = '[data-testid="quest-step"][data-step="1"]'
  check('step 2 has a closed Where row', (await countOf(page, `${row} [data-testid="quest-step-where-toggle"]`)) === 1 && (await countOf(page, `${row} [data-testid="quest-step-where"]`)) === 0)
  await page.click(`${row} [data-testid="quest-step-where-toggle"]`)
  check('…which opens on the ring it names', await appears(page, `${row} [data-testid="quest-need-item"][data-item="Ancient Signet Ring of House Everling"]`, 5000))
  check('…without repeating Kedgespawn, whose chips the step already shows', (await countOf(page, `${row} [data-testid="quest-need-npc"]`)) === 0)
  await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'center' }), row)
  await capture(page, 'quest-guide-where')
}

async function stepTickMoves(page: Page): Promise<void> {
  await settle(() => page.isEnabled('[data-testid="quest-pin"]'), (on) => on, { timeoutMs: 15_000 })
  await page.click('[data-testid="quest-pin"]')
  await settle(() => page.isEnabled('[data-testid="quest-step"][data-step="0"] [data-testid="quest-step-check"] input'), (on) => on, { timeoutMs: 10_000 })
  await page.click('[data-testid="quest-step"][data-step="0"] [data-testid="quest-step-check"]')
  const at = await settle(() => attr(page, NEXT, 'data-step'), (s) => s === '1', { timeoutMs: 10_000 })
  check('ticking step 1 moves the card to step 2', at === '1', at)
  check('…which names the ring and where it drops', (await countOf(page, `${NEXT} [data-testid="quest-need-item"][data-item="Ancient Signet Ring of House Everling"]`)) === 1)
}

async function stepRoute(page: Page): Promise<void> {
  await page.click(ROUTE)
  if (!check('the route link opens the Travel tab', await appears(page, '[data-testid="travel-view"]', 10_000))) return
  const to = await page.inputValue('[data-testid="travel-to"]')
  check('…routing to Lake Nerius', to.includes('Lake Nerius'), to)
  const from = await page.inputValue('[data-testid="travel-from"]')
  check('…from where the character is', from.includes('Ro'), from)
  await page.click(NAV_QUESTS)
  const back = await settle(() => text(page, TITLE), (t) => t === QUEST, { timeoutMs: 10_000 })
  check('…and the Quests tab comes back to the quest', back === QUEST, back)
}

async function stepShowOnMap(page: Page): Promise<void> {
  if ((await countOf(page, '[data-testid="nav-maps"]')) === 0) {
    note('no Maps tab on this build: the map half is skipped')
    return
  }
  await page.click(`${MAP_ZONE}[data-zone="akanon"]`)
  const pins = await settle(() => countOf(page, QPIN), (n) => n >= 1, { timeoutMs: 20_000 })
  check('"Show on map" opens Ak\'Anon with the quest pinned', pins >= 1, String(pins))
  await page.click(NAV_QUESTS)
  await settle(() => text(page, TITLE), (t) => t === QUEST, { timeoutMs: 10_000 })
}

async function stepEpics(page: Page): Promise<void> {
  await page.click('[data-testid="nav-epics"]')
  if (!check('the Epics tab mounts', await appears(page, '[data-testid="epics-view"]'))) return
  await page.click('[data-testid="epics-class"]')
  await page.click('[data-testid="epics-class-option"][data-class="Rogue"]')
  await settle(() => attr(page, '[data-testid="epics-view"]', 'data-class'), (c) => c === 'Rogue', { timeoutMs: 10_000 })
  check('the Epics tab draws the NEXT STEP card too', await appears(page, `[data-testid="epics-view"] ${NEXT}`, 10_000))
  check('…and Where rows on its checklist', (await countOf(page, '[data-testid="epics-steps"] [data-testid="quest-step-where-toggle"]')) >= 1)
  // The class menu's close animation outlives the pick: wait for it, or the picture shows the menu.
  await settle(() => countOf(page, '[data-testid="epics-class-option"]'), (n) => n === 0, { timeoutMs: 5_000 })
  await capture(page, 'epics-guide')
}

async function main(): Promise<void> {
  buildIfStale()
  const userData = makeUserData()
  const log = stageFixture('e2e-maps.log', { maps: true })
  try {
    const app = await launchOnFixture(log, { userData })
    try {
      APP = app.app
      const page = await mainWindow(app.app)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(String(e)))
      await page.waitForSelector(NAV_QUESTS, { timeout: 60_000 })
      await waitHydrated(page)
      if (await openQuestPage(page)) {
        await stepNextCard(page)
        await stepStillAndMap(page)
        await stepWhereRow(page)
        await stepTickMoves(page)
        await stepRoute(page)
        await stepShowOnMap(page)
        await stepEpics(page)
      }
      check('no renderer page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
      if (failures.length) await dumpArtifacts(page, 'quest-guide-FAIL')
    } finally {
      await app.close()
    }
  } finally {
    await log.dispose()
    await removeUserData(userData)
  }
  reportRun()
}

main().catch((err: unknown) => {
  console.error('e2e: harness error —', err)
  process.exitCode = 1
})
