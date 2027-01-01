/**
 * COMBINE CHARACTER LOGS (Discord request, 2026-12-30): Preferences -> Game, one switch per other
 * log. Two characters' logs are staged; the alias's holds a drop the main log never saw.
 *
 *   • off, the drop is not there: the app reads one log, as it always has;
 *   • on, it is, and the main log's own history still is too;
 *   • on, a line the alias writes NEXT arrives live, with the main log silent;
 *   • off again, both are gone.
 *
 * Run: `npm run test:e2e -- combined-logs`.
 */
import { appendFileSync } from 'node:fs'
import type { Page } from 'playwright-core'
import { buildIfStale, check, dumpArtifacts, failures, note, reportRun, settle, waitHydrated } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture, stamp } from './logFixture.mjs'

const ALIAS = 'Alterna'
const OLD_DROP = 'Alias Drop One'
const LIVE_DROP = 'Alias Drop Two'
const MAIN_DROP = 'Main Drop One'
const PANEL = '[data-testid="combined-logs"]'
const ROW = '[data-testid="combined-log"]'

const looted = (item: string): string => `${stamp(new Date())} --You have looted a ${item} from a fire giant warrior's corpse.--\n`

/** Which of the three drops the loot module holds, for the character being read. */
function drops(page: Page): Promise<string> {
  return page.evaluate(async (items) => {
    const bridge = window as unknown as { eq: { getModuleSnapshot: (id: string) => Promise<unknown> } }
    const text = JSON.stringify(await bridge.eq.getModuleSnapshot('loot').catch(() => null)) ?? ''
    return items.filter((i) => text.includes(i)).join(' + ')
  }, [MAIN_DROP, OLD_DROP, LIVE_DROP])
}

const settleDrops = (page: Page, want: string): Promise<string> =>
  settle(() => drops(page), (d) => d === want, { timeoutMs: 60_000, pollMs: 250 })

async function toggle(page: Page): Promise<void> {
  await page.waitForSelector(ROW, { timeout: 30_000 })
  await page.click(`${ROW} input:not([disabled])`, { timeout: 30_000 })
}

async function run(): Promise<void> {
  buildIfStale()
  const { app, close, log } = await launchOnFixture('e2e-toast.log', { others: { [ALIAS]: 'e2e-toast.log' } })
  let win: Page | null = null
  try {
    win = await mainWindow(app)
    const page = win
    const consoleErrors: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text())
    })
    await page.waitForSelector('[data-testid="nav-preferences"]', { timeout: 60_000 })
    await waitHydrated(page)
    await page.evaluate(
      (p) => (window as unknown as { eq: { setCharacter: (x: string) => Promise<unknown> } }).eq.setCharacter(p),
      log.logPath
    )
    appendFileSync(log.logPath, looted(MAIN_DROP))
    appendFileSync(log.others[ALIAS], looted(OLD_DROP))
    check('off, only the main log is read', (await settleDrops(page, MAIN_DROP)) === MAIN_DROP)

    await page.click('[data-testid="nav-preferences"]')
    await page.waitForSelector(PANEL, { timeout: 30_000 })
    const text = (await page.locator(PANEL).innerText()).replace(/\s+/g, ' ')
    check('the panel names the character being read and the other log', text.includes('Primitive · freeport') && text.includes(`${ALIAS} · freeport`), text)
    check('…with its switch off', !(await page.locator(`${ROW} input`).isChecked()))

    await toggle(page)
    const both = `${MAIN_DROP} + ${OLD_DROP}`
    const on = await settleDrops(page, both)
    check('on, both logs are in one history', on === both, on)
    await page.waitForSelector(ROW, { timeout: 30_000 })
    check('…and the switch stays on', await settle(() => page.locator(`${ROW} input`).isChecked(), (v) => v, { timeoutMs: 15_000 }))

    appendFileSync(log.others[ALIAS], looted(LIVE_DROP))
    const live = await settleDrops(page, `${both} + ${LIVE_DROP}`)
    check('what the alias does next arrives live', live === `${both} + ${LIVE_DROP}`, live)

    await toggle(page)
    const off = await settleDrops(page, MAIN_DROP)
    check('off again, it is the main log alone', off === MAIN_DROP, off)

    check('no renderer console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
    if (failures.length) await dumpArtifacts(page, 'combined-logs-FAIL')
  } finally {
    await close()
  }
  reportRun()
}

run().catch((err: unknown) => {
  console.error('e2e: harness error -', err)
  note('the combined-logs spec did not complete')
  process.exitCode = 1
})
