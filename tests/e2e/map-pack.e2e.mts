/**
 * Headless Electron integration test for the IN-GAME MAP LABELS card (shared/mapPack.ts).
 *
 * The EQ install is a STAGED TEMP FOLDER (logFixture's `EQ_INSTALL_DIR`) with a SYNTHETIC `maps`
 * folder written by this spec - never the `{ maps: true }` junction to the real install, so every
 * write lands in the temp folder. Two real zone stems get a square base map: East Freeport with the
 * empty `freporte_3.txt` the in-game editor leaves behind (adopted), East Commonlands with none.
 * The expected labels are computed in this process by the same pure planner main runs.
 *
 * CLAIMS:
 *   1. The card shows the shared risk notice verbatim, says Not installed, and states the counts
 *      an install would write before anything is pressed; looking writes nothing.
 *   2. The first Install waits behind the in-page notice; accepting writes exactly the planned
 *      `<zone>_3.txt` bytes, adopts the empty one, leaves the base maps byte-identical, and is
 *      remembered.
 *   3. A file removed behind the app's back (a game patch) is noticed when the card reopens and
 *      Update puts it back, with no second notice.
 *   4. Remove asks first, then takes back exactly what was written: the new file is gone, the
 *      adopted one is empty again, the base maps are untouched.
 *
 * Run: `node --import tsx tests/e2e/run-all.mts map-pack`
 */
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { buildIfStale, check, countOf, dumpArtifacts, failures, reportRun, settle, settleGone } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture, stageFixture } from './logFixture.mjs'
import { openPrefs, openSection } from './prefsFirstPaintSteps.mjs'
import mobsJson from '../../src/renderer/src/data/eqlegends/mobs.json'
import questsJson from '../../src/renderer/src/data/eqlegends/quests.json'
import { MAP_PACK_DISCLAIMER } from '../../src/shared/gameModsDisclaimer'
import { DEFAULT_MAP_PACK_CATEGORIES } from '../../src/shared/mapPack'
import { candidateLabels } from '../../src/shared/mapPackLabels'
import { planPack, type Plan } from '../../src/main/mapPack/files'
import { ZONES } from '../../src/shared/zones'
import type { MobData } from '../../src/shared/mobTypes'
import type { QuestData } from '../../src/shared/types'

const CARD = '[data-testid="pref-map-pack"]'
const BASE = 'L -6000.0000, -6000.0000, 0.0000, 6000.0000, 6000.0000, 0.0000, 0, 0, 0\r\n'
const STEMS = ['freporte', 'ecommons']

const textOf = (page: Page, testid: string): Promise<string> =>
  page.$eval(`[data-testid="${testid}"]`, (el) => el.textContent ?? '').catch(() => '')

async function dismissFirstRunNotice(page: Page): Promise<void> {
  const notice = '[data-testid="telemetry-notice"]'
  await page.waitForSelector(notice, { timeout: 30_000 }).catch(() => undefined)
  if ((await countOf(page, notice)) === 0) return
  await page.click('[data-testid="telemetry-notice-off"]')
  await settleGone(page, notice, { timeoutMs: 8_000 })
}

const stateIs = (page: Page, prefix: string): Promise<string> =>
  settle(() => textOf(page, 'map-pack-state'), (t) => t.startsWith(prefix), { timeoutMs: 60_000 })

function stageMaps(installDir: string): string {
  const maps = join(installDir, 'maps')
  mkdirSync(maps, { recursive: true })
  for (const s of STEMS) writeFileSync(join(maps, `${s}.txt`), BASE, 'latin1')
  writeFileSync(join(maps, 'freporte_3.txt'), '', 'latin1')
  return maps
}

function expectedPlan(maps: string): Plan {
  const all = candidateLabels({ zones: ZONES, mobs: (mobsJson as unknown as MobData).mobs, quests: (questsJson as unknown as QuestData).quests })
  return planPack(maps, new Map(STEMS.map((s) => [s, all.get(s) ?? []])), null, DEFAULT_MAP_PACK_CATEGORIES)
}

/** The quest-NPC colour as the file writes it (mapPackLayout PACK_STYLE.quest). */
const QUEST_RGB = ',  0, 127, 127,'

const read = (maps: string, name: string): string | null => (existsSync(join(maps, name)) ? readFileSync(join(maps, name), 'latin1') : null)

async function reopen(page: Page): Promise<void> {
  await openSection(page, 'textsize', '[data-testid="prefs-rail-game"]')
  await openSection(page, 'game', CARD)
}

async function stepOpen(page: Page, maps: string, plan: Plan): Promise<void> {
  await openPrefs(page)
  await openSection(page, 'game', CARD)
  check('the card shows the shared risk notice verbatim', (await textOf(page, 'map-pack-disclaimer')).trim() === MAP_PACK_DISCLAIMER)
  const state = await stateIs(page, 'Not installed.')
  check('a fresh install says Not installed', state.startsWith('Not installed.'), state)
  const counts = await textOf(page, 'map-pack-counts')
  const want = `${plan.counts.labels.toLocaleString('en-US')} labels in 2 zones`
  check('the counts an install would write are stated before Install', counts.startsWith(want), `${counts} | want ${want}`)
  check('the how-to names layer 3', (await textOf(page, 'map-pack-howto')).includes('tick 3'))
  check('looking writes nothing', read(maps, 'ecommons_3.txt') === null && read(maps, 'freporte_3.txt') === '')
}

async function stepInstall(page: Page, maps: string, plan: Plan): Promise<void> {
  await page.click('[data-testid="map-pack-install"]')
  await page.waitForSelector('[data-testid="map-pack-accept"]', { timeout: 10_000 })
  check('the first Install asks first, with the notice', (await textOf(page, 'map-pack-accept')).includes(MAP_PACK_DISCLAIMER))
  check('nothing is written before the answer', read(maps, 'ecommons_3.txt') === null)
  await page.click('[data-testid="map-pack-accept-yes"]')
  const state = await stateIs(page, 'Installed and up to date.')
  check('accepting installs and the card says so', state.startsWith('Installed and up to date.'), state)
  for (const f of plan.files) check(`${f.name} holds exactly the planned labels`, read(maps, f.name) === f.text, f.name)
  check('the base maps are byte-identical', STEMS.every((s) => read(maps, `${s}.txt`) === BASE))
  const accepted = await page.evaluate(() =>
    (window as unknown as { eq: { getMapPack: () => Promise<{ accepted: boolean }> } }).eq.getMapPack().then((v) => v.accepted)
  )
  check('the acceptance is remembered', accepted)
}

async function stepReapply(page: Page, maps: string): Promise<void> {
  unlinkSync(join(maps, 'ecommons_3.txt'))
  await reopen(page)
  const state = await stateIs(page, 'Some label files are gone')
  check('a removed file is noticed when the card reopens', state.startsWith('Some label files are gone'), state)
  check('and Update is offered', (await textOf(page, 'map-pack-install')) === 'Update')
  await page.click('[data-testid="map-pack-install"]')
  const back = await stateIs(page, 'Installed and up to date.')
  check('Update puts it back without asking again', back.startsWith('Installed') && read(maps, 'ecommons_3.txt') !== null, back)
}

async function stepCategories(page: Page, maps: string, plan: Plan): Promise<void> {
  const questCount = plan.counts.byCategory.quest
  const label = await textOf(page, 'map-pack-cat-quest')
  check('each kind is a switch, on by default, with its count', label.includes(`Quest NPCs (${String(questCount)})`), label)
  const before = await textOf(page, 'map-pack-counts')
  await page.click('[data-testid="map-pack-cat-quest"] input')
  const state = await stateIs(page, 'Installed, but your choices')
  check('switching quest NPCs off marks the install out of date', state.startsWith('Installed, but your choices'), state)
  const after = await textOf(page, 'map-pack-counts')
  check('and the planned count changes', after !== before, `${before} -> ${after}`)
  const stored = await page.evaluate(() =>
    (window as unknown as { eq: { getMapPack: () => Promise<{ categories: { quest: boolean } }> } }).eq.getMapPack().then((v) => v.categories.quest)
  )
  check('the choice is stored', !stored)
  await page.click('[data-testid="map-pack-install"]')
  await stateIs(page, 'Installed and up to date.')
  const files = STEMS.map((s) => read(maps, `${s}_3.txt`) ?? '')
  check('Update rewrites the files without quest NPCs', questCount > 0 && files.every((t) => !t.includes(QUEST_RGB)), files.map((t) => t.length).join(','))
}

async function stepRemove(page: Page, maps: string): Promise<void> {
  await page.click('[data-testid="map-pack-remove"]')
  await page.waitForSelector('[data-testid="map-pack-remove-confirm"]', { timeout: 10_000 })
  check('Remove asks first', read(maps, 'ecommons_3.txt') !== null)
  await page.click('[data-testid="map-pack-remove-confirm-yes"]')
  const state = await stateIs(page, 'Not installed.')
  check('Remove takes the new file out', state.startsWith('Not installed.') && read(maps, 'ecommons_3.txt') === null, state)
  check('and restores the adopted file as it was (empty)', read(maps, 'freporte_3.txt') === '')
  check('and the base maps are untouched', STEMS.every((s) => read(maps, `${s}.txt`) === BASE))
}

async function main(): Promise<void> {
  buildIfStale()
  const log = stageFixture('e2e-telemetry.log')
  const maps = stageMaps(log.installDir)
  const plan = expectedPlan(maps)
  check('the staged zones have labels to write', plan.files.length === 2 && plan.counts.labels > 0, JSON.stringify(plan.counts))
  const app = await launchOnFixture(log, { waitForEngine: false })
  const consoleErrors: string[] = []
  try {
    const page = await mainWindow(app.app)
    page.on('pageerror', (e) => consoleErrors.push(String(e)))
    await dismissFirstRunNotice(page)
    await stepOpen(page, maps, plan)
    await stepInstall(page, maps, plan)
    await stepReapply(page, maps)
    await stepCategories(page, maps, plan)
    await stepRemove(page, maps)
    if (failures.length) await dumpArtifacts(page, 'map-pack-FAIL')
  } finally {
    await app.close()
    await log.dispose()
  }
  check('no renderer page errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  reportRun()
}

main().catch((err: unknown) => {
  console.error('e2e: harness error -', err)
  process.exitCode = 1
})
