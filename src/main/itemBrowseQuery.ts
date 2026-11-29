// itemBrowseQuery.ts — the ITEMS tab's search and filters, run in main over `itemBrowseIndex.ts`.
//
// A query is a name (every word must appear; partial words count) ANDed with up to six dropdowns.
// Ranking when a name is typed (`nameScore`): exact name, then names holding every typed word as
// a whole word, then names that START with it, then word-start hits, then plain substring hits,
// then the spaceless fallback ("longsword" → "Long Sword"); ties go alphabetical. A blank name lists alphabetically.
//
// Measured over the real corpus by tests/itemBrowse.test.mts: a linear scan of ~11k entries is a
// few milliseconds, so there is no inverted index to keep in step.
//
// PURE and ELECTRON-FREE.

import {
  ITEM_CATEGORIES,
  ITEM_CATEGORY_LABEL,
  ITEM_CLASS_ORDER,
  NO_ERA,
  RACE_LABEL,
  SLOT_LABEL,
  raceLabel,
  type ItemBrowseFacets,
  type ItemBrowseQuery,
  type ItemBrowseResult,
  type ItemFacetOption
} from '../shared/itemBrowse'
import { EQUIP_SLOTS } from '../shared/planner/types'
import {
  WEAPON_CATEGORY_MEMBERS,
  WEAPON_PICKS,
  WEAPON_PICK_LABEL,
  isWeaponCategory,
  type WeaponPick,
  type WeaponType
} from '../shared/planner/weaponType'
import { classDisplayName } from '../shared/spellLevels'
import { foldItemText, raceAllows, type BrowseEntry, type ItemBrowseIndex } from './itemBrowseIndex'

/** The most rows one answer carries. The total is always exact. */
export const MAX_BROWSE_ROWS = 1000

// ---- the filters ---------------------------------------------------------------------------------

export function pickCovers(pick: WeaponPick, type: WeaponType | null): boolean {
  if (type === null) return false
  return isWeaponCategory(pick) ? WEAPON_CATEGORY_MEMBERS[pick].includes(type) : pick === type
}

/** Does this entry pass every dropdown? (The name is scored separately.) */
export function passesFilters(e: BrowseEntry, q: ItemBrowseQuery): boolean {
  if (q.category !== '' && e.row.category !== q.category) return false
  if (q.slot !== '' && !e.row.slots.includes(q.slot)) return false
  if (q.weapon !== '' && !pickCovers(q.weapon, e.weaponType)) return false
  if (q.cls !== '' && !e.classes.has(q.cls)) return false
  if (q.race !== '' && !raceAllows(e.races, q.race)) return false
  return q.era === '' || e.eraKey === q.era
}

// ---- the name ---------------------------------------------------------------------------------

/** A folded query, split once per query. */
export interface NameQuery {
  fold: string
  words: string[]
  compact: string
}

export function nameQuery(text: string): NameQuery | null {
  const fold = foldItemText(text)
  if (fold === '') return null
  return { fold, words: fold.split(' '), compact: fold.replace(/ /g, '') }
}

/**
 * Lower is better; `null` is no match. 0 exact name · 1 every typed word is a WHOLE word of the
 * name ("sword" → "Long Sword", "Sword of Pain") · 2 the name starts with the text ("Swordfish") ·
 * 3 every word starts a word · 4 every word appears anywhere · 5 the spaceless fallback.
 */
export function nameScore(e: BrowseEntry, q: NameQuery): number | null {
  if (e.fold === q.fold) return 0
  const padded = ` ${e.fold} `
  if (q.words.every((w) => padded.includes(` ${w} `))) return 1
  if (e.fold.startsWith(q.fold)) return 2
  if (q.words.every((w) => padded.includes(` ${w}`))) return 3
  if (q.words.every((w) => e.fold.includes(w))) return 4
  return e.compact.includes(q.compact) ? 5 : null
}

// ---- the query -------------------------------------------------------------------------------------

interface Hit {
  e: BrowseEntry
  score: number
  /** position in the alphabetical index — the tie-break */
  at: number
}

/** Run one query. The index is alphabetical already, so a blank name needs no sort. */
export function queryItemBrowse(index: ItemBrowseIndex, q: ItemBrowseQuery, limit = MAX_BROWSE_ROWS): ItemBrowseResult {
  const name = nameQuery(q.text)
  const hits: Hit[] = []
  index.entries.forEach((e, at) => {
    if (!passesFilters(e, q)) return
    const score = name === null ? 0 : nameScore(e, name)
    if (score !== null) hits.push({ e, score, at })
  })
  if (name !== null) hits.sort((a, b) => a.score - b.score || a.at - b.at)
  const cap = Math.max(0, Math.min(limit, MAX_BROWSE_ROWS))
  return { total: hits.length, rows: hits.slice(0, cap).map((h) => h.e.row) }
}

// ---- the dropdowns' options ---------------------------------------------------------------------

function bump(m: Map<string, number>, key: string): void {
  m.set(key, (m.get(key) ?? 0) + 1)
}

/** Options in a fixed vocabulary order, keeping only values some item has. */
function ordered(values: readonly string[], counts: Map<string, number>, label: (v: string) => string): ItemFacetOption[] {
  const out: ItemFacetOption[] = []
  for (const value of values) {
    const count = counts.get(value) ?? 0
    if (count > 0) out.push({ value, label: label(value), count })
  }
  return out
}

interface Counts {
  categories: Map<string, number>
  slots: Map<string, number>
  weapons: Map<string, number>
  classes: Map<string, number>
  eras: Map<string, number>
  raceNames: Set<string>
}

function countEntry(c: Counts, e: BrowseEntry): void {
  bump(c.categories, e.row.category)
  for (const s of e.row.slots) bump(c.slots, s)
  for (const pick of WEAPON_PICKS) if (pickCovers(pick, e.weaponType)) bump(c.weapons, pick)
  for (const cls of e.classes) bump(c.classes, cls)
  bump(c.eras, e.eraKey)
  for (const r of e.races.listed) c.raceNames.add(r)
  for (const r of e.races.excluded) c.raceNames.add(r)
}

/**
 * Every playable race (`RACE_LABEL`) plus any code a page names. An `ALL` / `ALL except …` item
 * counts for every race it allows, so a race no page spells out still gets its real count.
 */
function raceOptions(index: ItemBrowseIndex, named: ReadonlySet<string>): ItemFacetOption[] {
  const out: ItemFacetOption[] = []
  for (const value of new Set([...Object.keys(RACE_LABEL), ...named])) {
    let count = 0
    for (const e of index.entries) if (raceAllows(e.races, value)) count++
    if (count > 0) out.push({ value, label: raceLabel(value), count })
  }
  return out.sort((a, b) => a.label.localeCompare(b.label))
}

function eraOptions(index: ItemBrowseIndex, counts: Map<string, number>): ItemFacetOption[] {
  const out: ItemFacetOption[] = []
  for (const [value, count] of counts) {
    if (value === NO_ERA) continue
    out.push({ value, label: index.eraLabels.get(value) ?? value, count })
  }
  out.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  const none = counts.get(NO_ERA) ?? 0
  if (none > 0) out.push({ value: NO_ERA, label: 'No era stated', count: none })
  return out
}

/** Every dropdown's options, each with how many items carry it. */
export function itemBrowseFacets(index: ItemBrowseIndex): ItemBrowseFacets {
  const c: Counts = {
    categories: new Map(),
    slots: new Map(),
    weapons: new Map(),
    classes: new Map(),
    eras: new Map(),
    raceNames: new Set()
  }
  for (const e of index.entries) countEntry(c, e)
  return {
    total: index.entries.length,
    scrapedAt: index.scrapedAt,
    categories: ordered(ITEM_CATEGORIES, c.categories, (v) => ITEM_CATEGORY_LABEL[v as keyof typeof ITEM_CATEGORY_LABEL]),
    slots: ordered(EQUIP_SLOTS, c.slots, (v) => SLOT_LABEL[v as keyof typeof SLOT_LABEL]),
    weapons: ordered(WEAPON_PICKS, c.weapons, (v) => WEAPON_PICK_LABEL[v as WeaponPick]),
    classes: ordered(ITEM_CLASS_ORDER, c.classes, (v) => classDisplayName(v as (typeof ITEM_CLASS_ORDER)[number])),
    races: raceOptions(index, c.raceNames),
    eras: eraOptions(index, c.eras)
  }
}
