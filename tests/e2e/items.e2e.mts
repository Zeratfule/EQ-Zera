/**
 * THE ITEMS TAB — the general item lookup, end to end.
 *
 * In order: the nav row mounts the tab and its footer states the corpus; typing a name lists only
 * rows with that name in it; a weapon-type dropdown narrows the same list and every drawn row is of
 * that type; clicking a row opens the item window with its +N projection slider; the question
 * survives leaving the tab and coming back (session memory); at a narrow window nothing scrolls
 * sideways; Clear all empties the form. A screenshot of the narrow layout lands in the artifacts.
 *
 * The data is the committed item corpus, so the named items are long-standing classic pages
 * (tests/itemBrowse.test.mts pins the same ones without a window).
 *
 * Run: node --import tsx tests/e2e/run-all.mts items
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { ARTIFACTS, buildIfStale, check, countOf, dumpArtifacts, failures, note, reportRun, settle } from './appHarness.mjs'
import { mainWindow } from './appWindow.mjs'
import { launchOnFixture } from './logFixture.mjs'

const NAV = '[data-testid="nav-items"]'
const VIEW = '[data-testid="items-view"]'
const SEARCH = '[data-testid="items-search"] input'
const WEAPON = '[data-testid="items-filter-weapon"]'
const CLEAR = '[data-testid="items-clear"]'
const SUMMARY = '[data-testid="items-summary"]'
const FOOTER = '[data-testid="items-footer"]'
const ROW = '[data-testid="items-row"]'
const LIST = '[data-testid="items-list"]'
const DIALOG = '[role="dialog"]'

const TERM = 'rusty'
/** A two-hander the rusty search finds, and the type that keeps it. */
const TARGET = 'Rusty Two Handed Sword'
const WEAPON_PICK = '2HS'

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

/** Every drawn row's item name and weapon type. */
function drawnRows(page: Page): Promise<{ item: string; weapon: string }[]> {
  return page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)].map((el) => ({
        item: el.getAttribute('data-item') ?? '',
        weapon: el.getAttribute('data-weapon') ?? ''
      })),
    ROW
  )
}

/** The leading number the summary states ("1,234 items …"), or -1. */
async function summaryCount(page: Page): Promise<number> {
  const m = /^([\d,]+) item/.exec(await textOf(page, SUMMARY))
  return m ? Number.parseInt(m[1].replace(/,/g, ''), 10) : -1
}

async function answerNotice(page: Page): Promise<void> {
  if ((await countOf(page, '[data-testid="telemetry-notice"]')) === 0) return
  await page.click('[data-testid="telemetry-notice-off"]')
}

async function stepOpen(page: Page): Promise<boolean> {
  if (!check('the Items nav row is on the rail', await appears(page, NAV, 60_000))) return false
  await page.click(NAV)
  if (!check('clicking it mounts the Items view', await appears(page, VIEW))) return false
  const footer = await settle(() => textOf(page, FOOTER), (t) => /items from the EQ Legends wiki/.test(t), { timeoutMs: 20_000 })
  check('the footer states the corpus and when it was read', /^[\d,]+ items from the EQ Legends wiki, read \d{4}-\d{2}-\d{2}/.test(footer), footer)
  const blank = await settle(() => summaryCount(page), (n) => n > 10_000, { timeoutMs: 20_000 })
  check('a blank form lists the whole corpus', blank > 10_000, String(blank))
  return true
}

async function stepSearch(page: Page): Promise<number> {
  await page.fill(SEARCH, TERM)
  const rows = await settle(
    () => drawnRows(page),
    (r) => r.length > 0 && r.every((x) => x.item.toLowerCase().includes(TERM)),
    { timeoutMs: 15_000, pollMs: 100 }
  )
  check(`typing "${TERM}" lists only rows named with it`, rows.length > 0 && rows.every((x) => x.item.toLowerCase().includes(TERM)), `${String(rows.length)} rows`)
  // The first row is the best-ranked hit: every rusty item starts with the word, so it is the
  // alphabetical first of them.
  check('…ranked with names that start with it first', rows[0]?.item.toLowerCase().startsWith(TERM) === true, rows[0]?.item ?? '')
  return summaryCount(page)
}

async function stepWeaponFilter(page: Page, before: number): Promise<void> {
  await page.click(WEAPON)
  if (!check('the weapon-type dropdown opens', await appears(page, `li[data-value="${WEAPON_PICK}"]`, 10_000))) return
  await page.click(`li[data-value="${WEAPON_PICK}"]`)
  const rows = await settle(
    () => drawnRows(page),
    (r) => r.length > 0 && r.every((x) => x.weapon === WEAPON_PICK),
    { timeoutMs: 15_000, pollMs: 100 }
  )
  check('picking 2H Slashing keeps only 2H Slashing rows', rows.length > 0 && rows.every((x) => x.weapon === WEAPON_PICK), JSON.stringify(rows.slice(0, 4)))
  check('…that still match the name', rows.every((x) => x.item.toLowerCase().includes(TERM)))
  const after = await summaryCount(page)
  check('…and the two filters combine to a narrower answer', after > 0 && after < before, `${String(after)} of ${String(before)}`)
  check(`…which still holds ${TARGET}`, rows.some((x) => x.item === TARGET))
}

async function stepDialog(page: Page): Promise<void> {
  await page.click(`${ROW}[data-item="${TARGET}"]`)
  const open = await appears(page, DIALOG)
  check('clicking a row opens the item window', open)
  if (!open) return
  const title = await settle(() => textOf(page, DIALOG), (t) => t.includes(TARGET), { timeoutMs: 15_000 })
  check('…for that item', title.includes(TARGET))
  check('…with the +N upgrade projection slider', await appears(page, `${DIALOG} [data-testid="item-projection-slider"]`, 15_000))
  await page.keyboard.press('Escape')
  await settle(() => countOf(page, DIALOG), (n) => n === 0, { timeoutMs: 10_000 })
}

/**
 * EFFECT TOOLTIPS AND QUEST LINKS (owner, 2026-12-01), on the owner's own example: Torrid
 * Corruptor's combat effect explains itself on hover, and its "Used in quest" chip opens the quest.
 * Leaves the app on the Quests tab; the caller returns to Items.
 */
async function stepEffectAndQuest(page: Page): Promise<void> {
  const item = 'Torrid Corruptor'
  await page.fill(SEARCH, item)
  await settle(() => drawnRows(page), (r) => r.some((x) => x.item === item), { timeoutMs: 15_000 })
  await page.click(`${ROW}[data-item="${item}"]`)
  if (!check('the Torrid Corruptor window opens', await appears(page, `${DIALOG} [data-testid="item-effect-line"]`))) return
  await page.hover(`${DIALOG} [data-testid="item-effect-line"] >> text=Combat Effect`)
  const card = '[data-testid="item-effect-card"]'
  if (check('hovering the combat effect opens its card', await appears(page, card, 10_000))) {
    const text = await settle(() => textOf(page, card), (t) => !t.includes('Looking up'), { timeoutMs: 10_000 })
    check('…naming the effect and what a combat effect does', /Oathbreaker's Curse/.test(text) && /when you hit with this weapon/.test(text), text)
    check('…with its level requirement', text.includes('Requires level 45'), text)
    check('…and the spell behind it', await appears(page, `${card} [data-testid="spell-hover-card"]`, 5_000))
    // The wiki page says only `NYF`, and this launch stages no spells_us.txt the loader accepts (a
    // hand-authored table is too small to pass its format guard), so the client-file fallback has
    // nothing to read: the card must say so rather than show an empty section. The decoder itself is
    // pinned on fixture rows in tests/clientSpellEffects.test.mts.
    check('…honest that nothing describes the effect', text.includes("No effect description known for Oathbreaker's Curse"), text)
    check("…with no empty spell-file section", !text.includes("From the game's spell file"), text)
  }
  await page.mouse.move(0, 0)
  const chip = `${DIALOG} [data-testid="loot-quest-use"][data-linked="true"]`
  if (!check('the "Used in quest" chip is a link', await appears(page, chip, 20_000))) return
  await page.click(chip)
  const title = await settle(
    () => textOf(page, '[data-testid="quest-page-title"]'),
    (t) => t.includes('Torrid Corruptor'),
    { timeoutMs: 20_000 }
  )
  check('clicking it opens that quest in the Quests tab', title.includes('Torrid Corruptor'), title)
  await page.click(NAV)
  await appears(page, VIEW)
  await page.fill(SEARCH, TERM)
}

async function stepRemembered(page: Page): Promise<void> {
  await page.click('[data-testid="nav-loot"]')
  await settle(() => countOf(page, VIEW), (n) => n === 0, { timeoutMs: 10_000 })
  await page.click(NAV)
  await appears(page, VIEW)
  const text = await page.inputValue(SEARCH)
  check('leaving and returning keeps the typed name', text === TERM, text)
  const rows = await settle(() => drawnRows(page), (r) => r.length > 0 && r.every((x) => x.weapon === WEAPON_PICK), { timeoutMs: 15_000 })
  check('…and the weapon-type filter', rows.length > 0 && rows.every((x) => x.weapon === WEAPON_PICK))
}

/** Horizontal overflow of the page, the content scroller, the view and the list, in px. */
function sideways(page: Page): Promise<Record<string, number>> {
  return page.evaluate(
    // No named helper inside: tsx wraps named functions in `__name`, which the page does not have.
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
      ['list', LIST],
      ['filters', '[data-testid="items-filters"]']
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
  const wide = await win.evaluate((w) => w.getBounds())
  await win.evaluate((w, b) => {
    w.setMinimumSize(400, 400)
    w.setBounds({ ...b, width: 640 })
  }, wide)
  await settle(() => page.evaluate(() => window.innerWidth), (w) => w <= 660, { timeoutMs: 15_000 })
  const over = await settle(() => sideways(page), (o) => Object.values(o).every((v) => v === 0), { timeoutMs: 10_000 })
  check('at a 640px window nothing scrolls sideways', Object.values(over).every((v) => v === 0), JSON.stringify(over))
  const path = await screenshot(app, page, 'items-narrow.png')
  note(`screenshot: ${path}`)
  await win.evaluate((w, b) => {
    w.setMinimumSize(900, 600)
    w.setBounds(b)
  }, wide)
}

async function stepClear(page: Page): Promise<void> {
  await page.click(CLEAR)
  const n = await settle(() => summaryCount(page), (c) => c > 10_000, { timeoutMs: 15_000 })
  check('Clear all empties the form and lists the corpus again', n > 10_000 && (await page.inputValue(SEARCH)) === '', String(n))
}

async function main(): Promise<void> {
  buildIfStale()
  const { app, close } = await launchOnFixture('e2e-deep-link.log')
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
      const before = await stepSearch(page)
      await stepWeaponFilter(page, before)
      await stepDialog(page)
      await stepEffectAndQuest(page)
      await stepRemembered(page)
      await stepNarrow(app, page)
      await stepClear(page)
    } else {
      note('the Items tab never mounted — every claim below it is unmeasured, not passing')
    }
    check('no renderer console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
    if (failures.length) await dumpArtifacts(page, 'items-FAIL')
  } finally {
    await close()
  }
  reportRun()
}

main().catch((err: unknown) => {
  console.error('e2e: harness error —', err)
  note('the items spec did not complete')
  process.exitCode = 1
})
