/**
 * Wiki QUEST-CATALOG scraper — the item-first quest index (companion to scrape-posky).
 *
 *   npm run scrape:quests            # incremental: reuses the on-disk wikitext cache
 *   npm run scrape:quests -- --refresh   # ignore the cached index/pages, re-fetch all
 *   npm run scrape:quests -- --pages "Bard Epic Quest|Monk Epic Quest"   # re-fetch ONLY these pages
 *   npm run scrape:quests -- --epics     # re-resolve the class epics (below) and re-fetch only them
 *   npm run scrape:quests -- --since 2026-11-24   # re-enumerate, re-fetch only pages the wiki changed since
 *
 * WHY: item pages only name a quest when someone filled in their `|relatedquests` field,
 * so classic turn-in items look quest-less from the item side (in the user's live cache:
 * 44 quest-flagged items, 10 with ZERO quest uses). The linkage lives on the QUEST pages
 * — this scrapes them once, offline, and commits the index.
 *
 * WHAT IT DOES
 *  1. Enumerates the quest-page universe: Category:Quests, its subcategories (one level),
 *     and every other category whose name ENDS in "Quest"/"Quests" (Repeatable Turn-in
 *     Quests, Ak'Anon Quests, Faydwer Quests — none of which are subcategories of
 *     Category:Quests). Categories that merely CONTAIN "Quest" are deliberately excluded:
 *     "Epic Quests Era" is an era tag holding 340 mob pages, not quests.
 *     PLUS an explicit include: every "... Epic Quest" page "Class Epic Quest List" links, and any
 *     "<Class> Epic Quest" page that exists, for all 16 classes. "Berserker Epic Quest" sits only
 *     in that era category, so the category walk alone never saw it (Rulers of Kunark, 2026-12-08).
 *     PLUS every non-redirect page in Category:Kunark Era whose title ends in "Quest"/"Quests": the
 *     launch-week Kunark quest pages carry only the era tag (see TITLE_SCAN_CATEGORIES).
 *  2. Enumerates the wiki's ITEM-TITLE set: every page embedding Template:Itempage
 *     (~18.4k) plus Category:Quest Items (~4k). Category:Quest Items alone is NOT enough —
 *     Gnome Meat / Troll Parts / Spider Legs are QUEST ITEM-flagged pages that sit in
 *     Category:Inventory Items, so filtering prose links by that category would silently
 *     drop them.
 *  3. Fetches each quest page's wikitext (disk-cached) and runs the PURE parser in
 *     ./sources/questPage.ts.
 *  4. Writes src/renderer/src/data/eqlegends/quests.json, sorted by page title
 *     (deterministic), consumed by src/main/itemLookup.ts as a local-first source.
 *
 * Scraper etiquette (AGENTS.md LAW): one serialized request at a time with a 1s delay
 * (owner ruling 2026-08-22 — fan-run servers; bulk API batching does the heavy lifting),
 * exponential backoff honouring Retry-After on 429/5xx, disk cache so a re-run is nearly
 * free, and partial runs resume instead of duplicating work.
 */
import { itemNames, loadRedirects } from './sources/itemRedirects'
import { withWikiKey } from './sources/wikiKey'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import { buildQuestCatalog, type QuestSourcePage } from './sources/questEntry'
import type { QuestData, QuestEntry } from '../src/shared/types'

const API = 'https://eqlwiki.com/api.php'
const UA = 'everquest-companion/0.1 (personal quest tracker)'

const HERE = dirname(fileURLToPath(import.meta.url))
const CACHE_DIR = resolve(HERE, 'sources/cache/quests')
const OUT_PATH = resolve(HERE, '../src/renderer/src/data/eqlegends/quests.json')

const DELAY_MS = 1000
const MAX_RETRIES = 5

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const ARGS = process.argv.slice(2)
const refresh = ARGS.includes('--refresh')
/**
 * `--since <date>`: re-enumerate every index (categories, included pages, item titles) and re-fetch
 * ONLY the pages the wiki's recentchanges shows edited or created at or after <date>. Every other
 * page stays cached. The wiki keeps recentchanges for a limited window (MediaWiki default 90 days),
 * so for an older date use `--refresh`.
 */
const sinceArg = ARGS.includes('--since') ? (ARGS[ARGS.indexOf('--since') + 1] ?? '') : null
const since = sinceArg === null ? null : new Date(sinceArg)
if (since !== null && Number.isNaN(since.getTime())) throw new Error(`--since: not a date: "${sinceArg ?? ''}"`)
/** Index caches (page lists, item titles) are rebuilt on `--refresh` and on `--since`. */
const reindex = refresh || since !== null
/** `--epics`: re-resolve the included epic pages and re-fetch their wikitext, nothing else. */
const refreshEpics = ARGS.includes('--epics')
/** `--pages "A|B"`: titles whose wikitext is re-fetched even when cached (every other page stays cached). */
const forcedTitles = new Set(
  (ARGS.includes('--pages') ? (ARGS[ARGS.indexOf('--pages') + 1] ?? '') : '')
    .split('|')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
)

// ---- polite API client ---------------------------------------------------------

/** Wait before a retry: the server's Retry-After when it gave a usable one, else our backoff. */
function retryDelayMs(res: Response, backoff: number): number {
  const retryAfter = Number(res.headers.get('retry-after'))
  return Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff
}

/** Which request failed, for the thrown message — whichever identifying param it carried. */
function describeRequest(params: Record<string, string>): string {
  return `${params.action} ${params.cmtitle ?? params.eititle ?? params.pageid ?? params.titles ?? ''}`
}

/** One serialized GET with exponential backoff on 429/5xx (honours Retry-After). */
async function api<T>(params: Record<string, string>): Promise<T> {
  const url = `${API}?${new URLSearchParams({ format: 'json', formatversion: '2', ...params }).toString()}`
  let wait = 1000
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await fetch(url, withWikiKey(url, { headers: { 'User-Agent': UA } }))
    } catch (err) {
      if (attempt >= MAX_RETRIES) throw err
      await sleep(wait)
      wait *= 2
      continue
    }
    if (res.ok) {
      await sleep(DELAY_MS)
      return (await res.json()) as T
    }
    if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
      await sleep(retryDelayMs(res, wait))
      wait *= 2
      continue
    }
    throw new Error(`${res.status} ${res.statusText} for ${describeRequest(params)}`)
  }
}

interface Member {
  pageid: number
  ns: number
  title: string
}

/** All members of a category, following cmcontinue. */
async function categoryMembers(title: string): Promise<Member[]> {
  const out: Member[] = []
  let cont: string | undefined
  for (let page = 0; page < 100; page++) {
    const params: Record<string, string> = {
      action: 'query',
      list: 'categorymembers',
      cmtitle: title,
      cmlimit: '500'
    }
    if (cont) params.cmcontinue = cont
    const j = await api<{ query?: { categorymembers?: Member[] }; continue?: { cmcontinue?: string } }>(params)
    out.push(...(j.query?.categorymembers ?? []))
    cont = j.continue?.cmcontinue
    if (!cont) break
  }
  return out
}

/** Every category on the wiki (allcategories), used to find quest categories generically. */
async function allCategories(): Promise<string[]> {
  const out: string[] = []
  let cont: string | undefined
  for (let page = 0; page < 100; page++) {
    const params: Record<string, string> = { action: 'query', list: 'allcategories', aclimit: '500' }
    if (cont) params.accontinue = cont
    const j = await api<{
      query?: { allcategories?: { category: string }[] }
      continue?: { accontinue?: string }
    }>(params)
    out.push(...(j.query?.allcategories ?? []).map((c) => c.category))
    cont = j.continue?.accontinue
    if (!cont) break
  }
  return out
}

// ---- disk cache ----------------------------------------------------------------

function cachePath(name: string): string {
  return resolve(CACHE_DIR, name)
}

/** Cached index JSON, or null when absent/unreadable/`--refresh`/`--since`. The CALLER names the shape. */
function readCache(name: string): unknown {
  if (reindex) return null
  const p = cachePath(name)
  if (!existsSync(p)) return null
  try {
    return JSON.parse(readFileSync(p, 'utf8')) as unknown
  } catch {
    return null
  }
}

function writeCache(name: string, data: unknown): void {
  mkdirSync(CACHE_DIR, { recursive: true })
  writeFileSync(cachePath(name), JSON.stringify(data), 'utf8')
}

/** Page wikitext, cached per pageid so a re-run costs no requests (`force` re-fetches this one page). */
async function fetchWikitext(pageid: number, force = false): Promise<string | null> {
  const file = cachePath(`page-${pageid}.wikitext`)
  if (!refresh && !force && existsSync(file)) return readFileSync(file, 'utf8')
  const j = await api<{ parse?: { wikitext?: string }; error?: { code?: string } }>({
    action: 'parse',
    pageid: String(pageid),
    prop: 'wikitext',
    redirects: '1'
  })
  const wt = j.parse?.wikitext
  if (j.error || wt == null) return null
  mkdirSync(CACHE_DIR, { recursive: true })
  writeFileSync(file, wt, 'utf8')
  return wt
}

// ---- universe enumeration ------------------------------------------------------

/** Categories that ARE quest lists: Category:Quests + anything ending in "Quest(s)". */
function questCategoryNames(all: string[]): string[] {
  const names = all
    .filter((c) => /\bquests?$/i.test(c))
    .filter((c) => !/^quest items$/i.test(c))
    .map((c) => `Category:${c}`)
  return [...new Set(names)].sort()
}

async function collectQuestPages(): Promise<Member[]> {
  const cached = readCache('quest-pages.json') as Member[] | null
  if (cached) {
    console.log(`Quest pages: ${cached.length} (cached)`)
    return cached
  }
  console.log('Enumerating quest categories…')
  const cats = questCategoryNames(await allCategories())
  console.log(`  ${cats.length} quest categories: ${cats.map((c) => c.replace('Category:', '')).join(', ')}`)

  const byTitle = new Map<string, Member>()
  const seenCats = new Set<string>()
  const queue = [...cats]
  // Category:Quests carries subcategories; walk ONE level down from any listed category.
  // `queue` GROWS during this loop — an array iterator re-reads length on every step, so
  // subcategories pushed below are visited by this same for-of.
  for (const cat of queue) {
    if (seenCats.has(cat)) continue
    seenCats.add(cat)
    const members = await categoryMembers(cat)
    let added = 0
    for (const m of members) {
      if (m.ns === 0 && !byTitle.has(m.title)) {
        byTitle.set(m.title, m)
        added++
      } else if (m.ns === 14 && !seenCats.has(m.title) && /\bquests?$/i.test(m.title)) {
        queue.push(m.title)
      }
    }
    console.log(`  ${cat}: ${members.length} members (+${added} pages)`)
  }
  const pages = [...byTitle.values()].sort((a, b) => a.title.localeCompare(b.title, 'en'))
  writeCache('quest-pages.json', pages)
  console.log(`Quest pages: ${pages.length}`)
  return pages
}

// ---- explicit includes: the class epics ------------------------------------------------

/** The wiki's index of class epics; its "... Epic Quest" links are the epic pages. */
const EPIC_LIST_PAGE = 'Class Epic Quest List'
/** All 16 playable classes: a "<Class> Epic Quest" page is included whenever the wiki has one. */
const EPIC_CLASSES = [
  'Bard', 'Beastlord', 'Berserker', 'Cleric', 'Druid', 'Enchanter', 'Magician', 'Monk',
  'Necromancer', 'Paladin', 'Ranger', 'Rogue', 'Shadow Knight', 'Shaman', 'Warrior', 'Wizard'
]

/** The main-namespace links on one page (prop=links). */
async function pageLinks(title: string): Promise<string[]> {
  const j = await api<{ query?: { pages?: { links?: { ns: number; title: string }[] }[] } }>({
    action: 'query',
    prop: 'links',
    titles: title,
    plnamespace: '0',
    pllimit: '500'
  })
  return (j.query?.pages ?? []).flatMap((p) => (p.links ?? []).map((l) => l.title))
}

/** Titles -> the pages that EXIST (redirects followed), 50 titles per request. */
async function resolveTitles(titles: string[]): Promise<Member[]> {
  const out: Member[] = []
  for (let i = 0; i < titles.length; i += 50) {
    const j = await api<{ query?: { pages?: { pageid?: number; ns: number; title: string; missing?: boolean }[] } }>({
      action: 'query',
      titles: titles.slice(i, i + 50).join('|'),
      redirects: '1'
    })
    for (const p of j.query?.pages ?? []) {
      if (!p.missing && p.pageid != null && p.ns === 0) out.push({ pageid: p.pageid, ns: 0, title: p.title })
    }
  }
  return out
}

/** The included epic pages (cached in included-pages.json; `--refresh` / `--epics` re-resolve). */
let includedPages: Promise<Member[]> | null = null
function collectIncludedPages(): Promise<Member[]> {
  includedPages ??= (async (): Promise<Member[]> => {
    const cached = refreshEpics ? null : (readCache('included-pages.json') as Member[] | null)
    if (cached) return cached
    const linked = (await pageLinks(EPIC_LIST_PAGE)).filter((t) => /\bepic quest$/i.test(t))
    const byClass = EPIC_CLASSES.map((c) => `${c} Epic Quest`)
    const titles = [...new Set([...linked, ...byClass])]
    const found = (await resolveTitles(titles)).sort((a, b) => a.title.localeCompare(b.title, 'en'))
    writeCache('included-pages.json', found)
    console.log(`Included epic pages: ${found.length} (${titles.length - found.length} titles have no page)`)
    return found
  })()
  return includedPages
}

// ---- explicit includes: quest-TITLED pages of the newest era -----------------------------------

/**
 * Era categories whose quest-TITLED pages are included even with no quest category. The quest pages
 * written for Rulers of Kunark in launch week ("Patriarch Armor Quest", "Claw of the Spiritual Elder
 * Quest", 2026-12-08/09) carry only {{Kunark Era}}: no Quests category, no class category. Narrow on
 * purpose: one era, and only titles ENDING in "Quest"/"Quests" (the same test the category walk uses
 * on category names); redirects are skipped, their targets are the pages.
 */
const TITLE_SCAN_CATEGORIES = ['Category:Kunark Era']
const QUEST_TITLE = /\bquests?$/i

/** The non-redirect main-namespace members of a category (generator=categorymembers + prop=info). */
async function categoryArticles(title: string): Promise<Member[]> {
  const out: Member[] = []
  let cont: Record<string, string> = {}
  for (let page = 0; page < 100; page++) {
    const j = await api<{
      query?: { pages?: { pageid: number; ns: number; title: string; redirect?: boolean }[] }
      continue?: Record<string, string>
    }>({ action: 'query', generator: 'categorymembers', gcmtitle: title, gcmnamespace: '0', gcmlimit: '500', prop: 'info', ...cont })
    for (const p of j.query?.pages ?? []) if (!p.redirect) out.push({ pageid: p.pageid, ns: p.ns, title: p.title })
    if (!j.continue) break
    cont = j.continue
  }
  return out
}

/** The quest-titled pages of `TITLE_SCAN_CATEGORIES` (cached in titled-pages.json). */
async function collectTitledPages(): Promise<Member[]> {
  const cached = readCache('titled-pages.json') as Member[] | null
  if (cached) return cached
  const byId = new Map<number, Member>()
  for (const cat of TITLE_SCAN_CATEGORIES) {
    for (const m of await categoryArticles(cat)) if (QUEST_TITLE.test(m.title)) byId.set(m.pageid, m)
  }
  const found = [...byId.values()].sort((a, b) => a.title.localeCompare(b.title, 'en'))
  writeCache('titled-pages.json', found)
  console.log(`Quest-titled pages in ${TITLE_SCAN_CATEGORIES.join(', ')}: ${found.length}`)
  return found
}

// ---- --since: what the wiki changed -------------------------------------------------------------

/** Page ids created or edited at or after `from` (recentchanges, main namespace). */
async function changedSince(from: Date): Promise<Set<number>> {
  const ids = new Set<number>()
  let cont: Record<string, string> = {}
  for (let page = 0; page < 100; page++) {
    const j = await api<{
      query?: { recentchanges?: { pageid: number }[] }
      continue?: Record<string, string>
    }>({
      action: 'query',
      list: 'recentchanges',
      rcend: from.toISOString(),
      rcnamespace: '0',
      rctype: 'new|edit',
      rcprop: 'ids',
      rclimit: '500',
      ...cont
    })
    for (const c of j.query?.recentchanges ?? []) ids.add(c.pageid)
    if (!j.continue) break
    cont = j.continue
  }
  return ids
}

/** The category universe plus the included pages; the merged list is written back as the index. */
async function questUniverse(): Promise<Member[]> {
  const pages = await collectQuestPages()
  const known = new Set(pages.map((p) => p.pageid))
  const included = [...(await collectIncludedPages()), ...(await collectTitledPages())]
  const extra = [...new Map(included.filter((p) => !known.has(p.pageid)).map((p) => [p.pageid, p])).values()]
  if (extra.length === 0) return pages
  console.log(`  + ${extra.length} included page(s): ${extra.map((p) => p.title).join(', ')}`)
  const merged = [...pages, ...extra].sort((a, b) => a.title.localeCompare(b.title, 'en'))
  // quest-pages.json IS the universe the health gate rebuilds from (check-quest-health.mts).
  writeCache('quest-pages.json', merged)
  return merged
}

/**
 * The item-page categories. `embeddedin Template:Itempage` looks like the obvious source
 * and is NOT usable: MediaWiki's templatelinks records INDIRECT transclusions, so every
 * NPC page that shows an item box (`{{:Gnome Meat}}`) is reported as embedding Itempage —
 * 18.4k "item pages" that include Guard Oystin, Crushbone and Venril Sathir. Filtering
 * prose links with that set dragged mobs and zones into requiredItems. The item CATEGORIES
 * are authored on the item pages themselves and stay clean (~11.2k titles).
 */
const ITEM_CATEGORIES = [
  'Category:Items',
  'Category:Inventory Items',
  'Category:Quest Items',
  'Category:Player Crafted'
]

/** Lowercased title set of every ITEM page on the wiki (the prose-link filter). */
async function collectItemTitles(): Promise<Set<string>> {
  const cached = readCache('item-titles.json') as string[] | null
  if (cached) {
    console.log(`Item titles: ${cached.length} (cached)`)
    return new Set(cached)
  }
  const titles = new Set<string>()
  for (const cat of ITEM_CATEGORIES) {
    const members = await categoryMembers(cat)
    let added = 0
    for (const p of members) {
      if (p.ns !== 0) continue
      const key = p.title.toLowerCase()
      if (!titles.has(key)) {
        titles.add(key)
        added++
      }
    }
    console.log(`  ${cat}: ${members.length} members (+${added} titles)`)
  }
  const sorted = [...titles].sort()
  writeCache('item-titles.json', sorted)
  console.log(`Item titles: ${sorted.length}`)
  return titles
}

function printSummary(quests: QuestEntry[], skipped: { page: string; reason: string }[]): void {
  const indexed = new Set<string>()
  let reqCount = 0
  let rewCount = 0
  for (const q of quests) {
    for (const r of q.requiredItems ?? []) {
      indexed.add(r.toLowerCase())
      reqCount++
    }
    for (const r of q.rewards ?? []) {
      indexed.add(r.name.toLowerCase())
      rewCount++
    }
  }
  console.log(`\nWrote ${quests.length} quests → ${OUT_PATH}`)
  console.log(
    `  items indexed: ${indexed.size} unique (${reqCount} required refs, ${rewCount} reward refs)  ` +
      `givers: ${quests.filter((q) => q.giver).length}  exp: ${quests.filter((q) => q.expReward).length}`
  )
  if (skipped.length) {
    console.log(`\nSkipped ${skipped.length} pages (nothing parsed):`)
    for (const s of skipped) console.log(`  - ${s.page} — ${s.reason}`)
  }
}

// ---- main ----------------------------------------------------------------------

async function main(): Promise<void> {
  const itemTitles = await collectItemTitles()
  const names = itemNames((title) => itemTitles.has(title.toLowerCase().replace(/\s+/g, ' ').trim()), loadRedirects())

  const pages = await questUniverse()
  // Pages re-fetched even though cached: the --pages titles, and with --epics every included epic.
  const epicIds = refreshEpics ? new Set((await collectIncludedPages()).map((p) => p.pageid)) : new Set<number>()
  // With --since, every page the wiki changed in the window (a page new to the universe is uncached anyway).
  const changedIds = since !== null ? await changedSince(since) : new Set<number>()
  if (since !== null) console.log(`--since ${since.toISOString()}: ${String(changedIds.size)} main-namespace pages changed on the wiki`)
  const forced = (p: Member): boolean => forcedTitles.has(p.title.toLowerCase()) || epicIds.has(p.pageid) || changedIds.has(p.pageid)
  const unknown = [...forcedTitles].filter((t) => !pages.some((p) => p.title.toLowerCase() === t))
  if (unknown.length) console.log(`--pages: not in the quest universe, skipped: ${unknown.join(', ')}`)
  console.log(`\nFetching + parsing ${pages.length} quest pages (${pages.filter(forced).length} re-fetched)…`)

  // Fetch every page first (cache hits cost nothing), then parse the lot through the SAME pure
  // projection the health gate rebuilds the catalog with (./sources/questEntry.ts).
  const sources: QuestSourcePage[] = []
  const fetchFailed: { page: string; reason: string }[] = []
  let done = 0
  for (const p of pages) {
    let wt: string | null = null
    try {
      wt = await fetchWikitext(p.pageid, forced(p))
    } catch (err) {
      fetchFailed.push({ page: p.title, reason: `fetch failed: ${(err as Error).message}` })
    }
    if (wt !== null || !fetchFailed.some((s) => s.page === p.title)) sources.push({ title: p.title, wikitext: wt })
    if (++done % 100 === 0) console.log(`  ${done}/${pages.length}`)
  }
  const { quests, skipped } = buildQuestCatalog(sources, names)

  const out: QuestData = {
    scrapedAt: new Date().toISOString(),
    source: 'eqlwiki.com — Category:Quests + quest subcategories',
    quests
  }
  mkdirSync(dirname(OUT_PATH), { recursive: true })
  writeFileSync(OUT_PATH, JSON.stringify(out, null, 2))

  printSummary(quests, [...fetchFailed, ...skipped])
}

void main()
