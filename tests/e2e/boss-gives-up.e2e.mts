/**
 * A RAID BOSS THAT GIVES UP (Venril Sathir, Veeshan's Peak) IS DEFEATED. He is never slain: the log
 * holds his shout and then loot from a nameless `Chest`. The card has to say so all the same.
 *
 * Run: node --import tsx tests/e2e/run-all.mts boss-gives-up
 */
import type { Page } from 'playwright-core'
import { buildIfStale, check, dumpArtifacts, failures, reportRun, settle } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture } from './logFixture.mjs'

/** One boss card's text, by the name its `title` opens with. */
function cardText(page: Page, name: string): Promise<string> {
  return page.evaluate((n) => {
    const cards = [...document.querySelectorAll('[data-testid="boss-card"]')]
    return cards.find((c) => c.getAttribute('title')?.startsWith(`${n} - `))?.textContent ?? ''
  }, name)
}

async function main(): Promise<void> {
  buildIfStale()
  const { app, close } = await launchOnFixture('boss-gives-up.log')
  let page: Page | null = null
  try {
    page = await mainWindow(app)
    await page.click('[data-testid="nav-bosses"]', { timeout: 60_000 })
    await page.click('[data-testid="boss-mode-overall"]')
    const open = page
    const venril = await settle(() => cardText(open, 'Venril Sathir'), (t) => t !== '' && !t.includes('not defeated'), { timeoutMs: 30_000 })
    check('Venril Sathir reads defeated after he gives up', venril !== '' && !venril.includes('not defeated'), venril)
    const nexona = await cardText(page, 'Nexona')
    check('…and a boss beside him that was not fought does not', nexona.includes('not defeated'), nexona)
    if (failures.length) await dumpArtifacts(page, 'boss-gives-up-FAIL')
  } finally {
    await close()
  }
  reportRun()
}

void main()
