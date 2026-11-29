// itemBrowseIndex.ts — the committed item corpus → the ITEMS tab's lookup index
// (the wire model and the category order live in src/shared/itemBrowse.ts).
//
// One entry per distinct item, EVERY page — equippable or not. The dedupe is the gear index's:
// pages through the rename overlay, `|itemname` alias keys skipped by page identity, and where two
// pages describe one item key the item's OWN page wins.
//
// It re-states nothing the planner already reads: slots go through `normalizeSlotTokens` plus the
// curated repair (`slotsOf`), classes through `normalizeClasses`, the weapon skill through
// `weaponTypeOf`. What it adds is the CATEGORY, read from stated fields only, and the search key.
//
// PURE and ELECTRON-FREE: the corpus is handed in, and tests/itemBrowse.test.mts runs this over
// the real committed bytes.

import { itemKey, type ItemDbEntry, type ItemDbFile } from './itemsDb'
import { renamedItems } from '../shared/itemRenames'
import { ITEMS_RESEARCH, knowledgeWithResearch, type ItemResearchFile, type ResearchedKnowledge } from './itemsResearch'
import { slotsOf } from './planner/effectIndex'
import { normalizeClasses, normalizeSlotTokens } from '../shared/planner/normalize'
import { weaponTypeOf, type WeaponType } from '../shared/planner/weaponType'
import type { ClassAbbr } from '../shared/classCombo'
import type { EquipSlot } from '../shared/planner/types'
import type { ItemStat, ItemStatBlock } from '../shared/itemStats'
import { NO_ERA, type ItemBrowseRow, type ItemCategory } from '../shared/itemBrowse'

/** How many `|dropsfrom` entries a row carries; the rest are counted, not shipped. */
export const ROW_SOURCES = 3

/** What a page's `Race:` line allows. `unknown` = `ALL except` with the exception list missing. */
export interface RaceReading {
  all: boolean
  listed: ReadonlySet<string>
  excluded: ReadonlySet<string>
  unknown: boolean
}

/** One indexed item: the served row plus what the query matches on. */
export interface BrowseEntry {
  row: ItemBrowseRow
  /** the name folded for matching: lower case, apostrophes dropped, punctuation → one space */
  fold: string
  /** `fold` with the spaces removed too ("long sword" finds "Longsword") */
  compact: string
  weaponType: WeaponType | null
  classes: ReadonlySet<ClassAbbr>
  races: RaceReading
  /** the era tag case-folded, or `NO_ERA` */
  eraKey: string
}

export interface ItemBrowseIndex {
  scrapedAt: string
  /** alphabetical by name — the order a blank query lists */
  entries: BrowseEntry[]
  /** case-folded era tag → the spelling most pages use */
  eraLabels: ReadonlyMap<string, string>
}

const EMPTY_BLOCK: ItemStatBlock = { flags: [], stats: [], saves: [], effects: [], exaltationSlots: [], extras: [] }

// ---- matching text -----------------------------------------------------------------------------

/**
 * A name or a query → its match form. Backticks and curly quotes are apostrophes in EQ names
 * (`Innoruuk`s Chosen`), and apostrophes are DROPPED rather than spaced, so "innoruuks",
 * "innoruuk's" and "innoruuk`s" all fold to the same word.
 */
export function foldItemText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[`'‘’´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

// ---- reading the page ----------------------------------------------------------------------------

const ARMOR_SLOTS: ReadonlySet<EquipSlot> = new Set<EquipSlot>([
  'HEAD',
  'FACE',
  'SHOULDERS',
  'BACK',
  'CHEST',
  'ARMS',
  'WRIST',
  'HANDS',
  'WAIST',
  'LEGS',
  'FEET'
])
const JEWELRY_SLOTS: ReadonlySet<EquipSlot> = new Set<EquipSlot>(['EAR', 'NECK', 'FINGER'])

const CONTAINER_FLAG = /^(Weight Reduction:.*)?Capacity:|^Container:/
/** "This is a meal!", "This is a drink.", "This meal is a feast!", "This is a Banquet" */
const FOOD_FLAG = /^This (is|meal is) an? .*\b(meal|snack|drink|feast|banquet)\b/i
const SCROLL_PAGE = /^(Spell|Song|Tome):/i

function isShieldShaped(block: ItemStatBlock, slots: readonly EquipSlot[]): boolean {
  if (block.extras.includes('Type: Shield')) return true
  if (/^shield$/i.test(block.skill ?? '')) return true
  // An off-hand-only item that states armor class and no damage: the shield shape.
  return slots.length === 1 && slots[0] === 'SECONDARY' && block.ac !== undefined && block.dmg === undefined
}

/** The category of an item that can be worn. */
function gearCategory(block: ItemStatBlock, slots: readonly EquipSlot[], weapon: WeaponType | null): ItemCategory {
  const onlyAmmo = slots.every((s) => s === 'AMMO')
  if (!onlyAmmo && (weapon !== null || (block.dmg !== undefined && block.atkDelay !== undefined))) return 'weapon'
  if (isShieldShaped(block, slots)) return 'shield'
  if (slots.some((s) => ARMOR_SLOTS.has(s))) return 'armor'
  if (slots.some((s) => JEWELRY_SLOTS.has(s))) return 'jewelry'
  return onlyAmmo ? 'ammo' : 'held'
}

/** The category of an item with no slot. */
function looseCategory(k: ResearchedKnowledge, block: ItemStatBlock): ItemCategory {
  if (block.flags.some((f) => CONTAINER_FLAG.test(f))) return 'container'
  if (block.flags.some((f) => FOOD_FLAG.test(f))) return 'food'
  if (block.extras.includes('EXPENDABLE')) return 'consumable'
  if (SCROLL_PAGE.test(k.page ?? k.name)) return 'scroll'
  if (k.quest || k.questUses.length > 0) return 'quest'
  if ((k.recipes?.length ?? 0) > 0 || k.playerCrafted === true) return 'tradeskill'
  return 'other'
}

/** The row's one-line note: a container's capacity, or the meal flag. */
function noteOf(category: ItemCategory, block: ItemStatBlock): string | undefined {
  if (category === 'container') return block.flags.find((f) => CONTAINER_FLAG.test(f))
  if (category === 'food') return block.flags.find((f) => FOOD_FLAG.test(f))
  return undefined
}

function statNumber(stats: readonly ItemStat[], key: string): number | undefined {
  const hit = stats.find((s) => s.key.toUpperCase() === key)
  if (hit === undefined) return undefined
  const n = Number.parseInt(hit.value.replace(/^\+/, ''), 10)
  return Number.isFinite(n) ? n : undefined
}

/** `Race:` tokens → what they allow. Mirrors `normalizeClasses`, without inventing a race table. */
export function readRaces(raw: readonly string[] | undefined): RaceReading {
  let all = false
  let none = false
  let except = false
  const listed = new Set<string>()
  const excluded = new Set<string>()
  for (const token of raw ?? []) {
    const t = token.trim().replace(/[,.;:]+$/, '').toUpperCase()
    if (t === 'ALL') all = true
    else if (t === 'NONE') none = true
    else if (t === 'EXCEPT') except = true
    else if (/^[A-Z]{2,4}$/.test(t)) (except ? excluded : listed).add(t)
  }
  if (none) return { all: false, listed: new Set(), excluded: new Set(), unknown: false }
  return { all, listed, excluded, unknown: except && excluded.size === 0 }
}

export function raceAllows(r: RaceReading, race: string): boolean {
  if (r.unknown || r.excluded.has(race)) return false
  return r.all || r.listed.has(race)
}

function craftedSkills(k: ResearchedKnowledge): string[] | undefined {
  const skills = [...new Set((k.craftedBy ?? []).map((c) => (c.tradeskill ?? '').replace(/^:/, '').trim()))]
  const named = skills.filter((s) => s !== '')
  return named.length > 0 ? named.slice(0, 2) : undefined
}

/** The fields a row states only when the page stated them. */
function optionalFields(k: ResearchedKnowledge, block: ItemStatBlock, category: ItemCategory): Partial<ItemBrowseRow> {
  const hp = statNumber(block.stats, 'HP')
  const mana = statNumber(block.stats, 'MANA')
  const note = noteOf(category, block)
  const crafted = craftedSkills(k)
  return {
    ...(k.iconId === undefined ? {} : { iconId: k.iconId }),
    ...(block.ac === undefined ? {} : { ac: block.ac }),
    ...(block.dmg === undefined ? {} : { dmg: block.dmg }),
    ...(block.atkDelay === undefined ? {} : { delay: block.atkDelay }),
    ...(hp === undefined ? {} : { hp }),
    ...(mana === undefined ? {} : { mana }),
    ...(note === undefined ? {} : { note }),
    ...(k.eraTag === undefined ? {} : { eraTag: k.eraTag }),
    ...(crafted === undefined ? {} : { crafted })
  }
}

/** One page → its entry. */
export function browseEntry(entry: ItemDbEntry, research: ItemResearchFile = ITEMS_RESEARCH): BrowseEntry {
  const k = knowledgeWithResearch(entry, research)
  const block = k.stats ?? EMPTY_BLOCK
  const slots = slotsOf(k, normalizeSlotTokens(block.slot).slots)
  const weaponType = weaponTypeOf(block.skill)
  const category = slots.length > 0 ? gearCategory(block, slots, weaponType) : looseCategory(k, block)
  const sources = k.dropsFrom ?? []
  const row: ItemBrowseRow = {
    key: itemKey(k.name),
    name: k.name,
    category,
    slots,
    ...(weaponType === null ? {} : { weapon: weaponType }),
    sources: sources.slice(0, ROW_SOURCES).map((s) => ({ ...s })),
    sourceCount: sources.length,
    ...optionalFields(k, block, category)
  }
  const fold = foldItemText(k.name)
  return {
    row,
    fold,
    compact: fold.replace(/ /g, ''),
    weaponType,
    classes: new Set(normalizeClasses(block.classes)),
    races: readRaces(block.races),
    eraKey: eraGroupKey(k.eraTag)
  }
}

/**
 * Banner spellings the era dropdown shows as ONE option, because `shared/planner/era.ts` reads
 * them identically (same expansion AND same in/out badge): `{{Chardok Era}}` is the Chardok
 * Revamp banner's own key, and Epics / EpicQuests are both Kunark epic content. `Unknown` is the
 * wiki saying it does not know, which is "no era stated" to a reader. Fear, Hate and
 * FearHateRevamp stay apart: the first two are in era and the revamp is not.
 */
const ERA_GROUP: Readonly<Record<string, string>> = {
  chardok: 'chardok revamp',
  epicquests: 'epics',
  unknown: NO_ERA
}

/** A page's era banner → the dropdown key it files under. The row keeps the banner verbatim. */
export function eraGroupKey(tag: string | undefined): string {
  if (tag === undefined || tag.trim() === '') return NO_ERA
  const key = tag.trim().toLowerCase()
  return ERA_GROUP[key] ?? key
}

/** Era option labels where the banner's own spelling is not plain English. */
const ERA_DISPLAY: Readonly<Record<string, string>> = {
  epics: 'Epics',
  fearhaterevamp: 'Fear/Hate Revamp',
  'chardok revamp': 'Chardok Revamp'
}

// ---- the build ---------------------------------------------------------------------------------

function eraLabelsOf(entries: readonly BrowseEntry[]): Map<string, string> {
  const spellings = new Map<string, Map<string, number>>()
  for (const e of entries) {
    const tag = e.row.eraTag?.trim()
    if (tag === undefined || e.eraKey === NO_ERA) continue
    const m = spellings.get(e.eraKey) ?? new Map<string, number>()
    m.set(tag, (m.get(tag) ?? 0) + 1)
    spellings.set(e.eraKey, m)
  }
  const out = new Map<string, string>()
  for (const [key, m] of spellings) out.set(key, ERA_DISPLAY[key] ?? [...m].sort((a, b) => b[1] - a[1])[0][0])
  return out
}

/** The committed file → the index. The curated layer is injectable for tests. */
export function buildItemBrowseIndex(file: ItemDbFile, research: ItemResearchFile = ITEMS_RESEARCH): ItemBrowseIndex {
  const seenPages = new Set<string>()
  const byKey = new Map<string, BrowseEntry>()
  const fromCanonical = new Set<string>()
  for (const entry of Object.values(renamedItems(file.items ?? {}))) {
    if (seenPages.has(entry.page)) continue
    seenPages.add(entry.page)
    const e = browseEntry(entry, research)
    const canonical = itemKey(entry.page) === e.row.key
    if (byKey.has(e.row.key) && (!canonical || fromCanonical.has(e.row.key))) continue
    byKey.set(e.row.key, e)
    if (canonical) fromCanonical.add(e.row.key)
  }
  const entries = [...byKey.values()].sort((a, b) => a.fold.localeCompare(b.fold) || a.row.name.localeCompare(b.row.name))
  return { scrapedAt: file.scrapedAt, entries, eraLabels: eraLabelsOf(entries) }
}
