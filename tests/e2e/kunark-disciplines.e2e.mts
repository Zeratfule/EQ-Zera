/**
 * THE KUNARK DISCIPLINES APPEAR ON LAUNCH DAY, FROM THE PLAYER'S OWN SPELL FILE.
 *
 * The wiki has no page for the melee and hybrid 51-60 disciplines, so the app reads them off the
 * player's `spells_us.txt` at runtime (src/main/resist/clientSpellCatalog.ts) and holds them back
 * until Kunark opens. Nothing of Daybreak's is committed: the install here is SYNTHETIC, 1,200
 * real-SHAPED filler rows (tests/spellsUsShape.mts) so the file is recognised at production
 * strength, plus invented rows for the ids the supplement reads (tests/clientSpellRowsFixture.mts).
 *
 * Two launches with the clock pinned (EQ_E2E_NOW, honoured only under EQ_E2E=1):
 *   * BEFORE launch day: the spell card does not know Evasive Discipline, the Leveling dataset
 *     carries no client row, and Manifest Elements keeps the wiki's cast time.
 *   * AFTER: the card finds it, labelled "discipline, from game file", the Leveling dataset carries
 *     it as a client-sourced discipline, and Manifest Elements reads the wiki's own cast time (stated since December 2026).
 *
 * Run: node --import tsx tests/e2e/run-all.mts kunark-disciplines
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { buildIfStale, check, dumpArtifacts, failures, reportRun, settle, waitHydrated } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture, stageFixture } from './logFixture.mjs'
import { joinRows, shaped191 } from '../spellsUsShape.mjs'
import { syntheticSpellsUs } from '../clientSpellRowsFixture.mjs'
import type { SpellDetail } from '../../src/shared/spellDetail'
import type { LevelUnlockData } from '../../src/shared/levelUnlocks'

/** Local noon, so the local-day gate is unambiguous in any time zone. */
const PRE_LAUNCH = new Date(2026, 11, 7, 12).toISOString()
const POST_LAUNCH = new Date(2026, 11, 9, 12).toISOString()

interface Bridge {
  eq: { lookupSpell: (n: string) => Promise<SpellDetail>; getLevelUnlocks: () => Promise<LevelUnlockData> }
}

function lookup(page: Page, name: string): Promise<SpellDetail> {
  return page.evaluate((n) => (window as unknown as Bridge).eq.lookupSpell(n), name)
}

async function clientUnlocks(page: Page): Promise<string[]> {
  const data = await page.evaluate(() => (window as unknown as Bridge).eq.getLevelUnlocks())
  return data.spells.filter((s) => s.source === 'client').map((s) => `${s.name}|${s.kind ?? ''}`)
}

/** The synthetic install: the supplement's rows FIRST (a repeated id is read first-wins), then filler. */
function spellsFile(): string {
  return `${syntheticSpellsUs()}${joinRows(Array.from({ length: 1200 }, (_, i) => shaped191(i)))}\r\n`
}

async function oneLaunch(label: string, nowIso: string, open: boolean): Promise<void> {
  const log = stageFixture('e2e-deep-link.log')
  writeFileSync(join(log.installDir, 'spells_us.txt'), spellsFile(), 'latin1')
  const app = await launchOnFixture(log, { env: { EQ_E2E_NOW: nowIso } })
  try {
    const page = await mainWindow(app.app)
    await waitHydrated(page)
    // The table and the worker pass settle once per launch; the handlers await them.
    const evasive = await settle(() => lookup(page, 'Evasive Discipline'), (d) => d.found === open, { timeoutMs: 60_000 })
    const manifest = await lookup(page, 'Manifest Elements')
    const rows = await clientUnlocks(page)
    if (open) {
      check(`${label}: the card finds Evasive Discipline`, evasive.found, JSON.stringify(evasive).slice(0, 200))
      check(`${label}: …labelled as the game file`, evasive.source === 'client' && evasive.kind === 'discipline')
      check(`${label}: …at the file's level`, evasive.classLevels.some((c) => c.cls === 'WAR' && c.level === 52), JSON.stringify(evasive.classLevels))
      check(`${label}: Leveling carries the client disciplines`, rows.includes('Evasive Discipline|discipline') && rows.includes('Bellow|discipline'), rows.join(', '))
      check(`${label}: …and the patch spell no class scribes is not a Leveling row`, !rows.some((r) => r.startsWith('Bloodbound')), rows.join(', '))
      check(`${label}: Manifest Elements reads the wiki's cast time`, manifest.castTimeMs === 8000, String(manifest.castTimeMs))
    } else {
      check(`${label}: the card does not know Evasive Discipline`, !evasive.found, JSON.stringify(evasive).slice(0, 200))
      check(`${label}: Leveling carries no client row`, rows.length === 0, rows.join(', '))
      check(`${label}: Manifest Elements keeps the wiki's cast time`, manifest.castTimeMs === 8000, String(manifest.castTimeMs))
    }
    if (failures.length) await dumpArtifacts(page, `kunark-disciplines-${label}-FAIL`)
  } finally {
    await app.close()
    await log.dispose()
  }
}

async function main(): Promise<void> {
  buildIfStale()
  await oneLaunch('before launch', PRE_LAUNCH, false)
  await oneLaunch('after launch', POST_LAUNCH, true)
  reportRun()
}

main().catch((err: unknown) => {
  console.error('e2e: harness error —', err)
  process.exitCode = 1
})
