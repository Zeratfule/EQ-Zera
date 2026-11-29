// shared/itemBrowse.ts — THE ITEMS TAB's wire model: one general lookup over every item page.
//
// The Gear tab answers "what should I wear" over the EQUIPPABLE subset; this answers "what is this
// item" over all of it — bags, food, quest pieces and tradeskill parts included. Main owns the
// 8.6 MB corpus, so main builds the index and runs every query (src/main/itemBrowse*.ts); the
// renderer sends a query and draws the rows it gets back (ruling 4: views arrive filtered).
//
// EVERY OPTION IS DERIVED FROM THE CORPUS. The category is a reading of fields the page states
// (slot, skill, damage, AC, container capacity, meal flags, quest/recipe links); the facet lists
// carry only values some item actually has, each with its count.
//
// PURE and dependency-light: value imports are RELATIVE (the node-tested-module house law).

import { CLASS_ABBRS, isClassAbbr, type ClassAbbr } from './classCombo'
import { EQUIP_SLOTS, type EquipSlot } from './planner/types'
import { WEAPON_PICKS, type WeaponPick } from './planner/weaponType'

/** The two channels. Spelled here, imported by both ends (the `shared/craft.ts` precedent). */
export const ITEM_BROWSE_FACETS_CHANNEL = 'items:browseFacets'
export const ITEM_BROWSE_QUERY_CHANNEL = 'items:browseQuery'

// ---- the category vocabulary ---------------------------------------------------------------

/**
 * One category per item, decided in this order (first match wins):
 * weapon, shield, armor, jewelry, ammo, held (other equippables), then for items with no slot:
 * container, food, consumable (the page says EXPENDABLE), scroll, quest, tradeskill, other. There is no augment category: no page in the
 * corpus states an augment slot or type (EQ Legends uses exaltations instead).
 */
export const ITEM_CATEGORIES = [
  'weapon',
  'shield',
  'armor',
  'jewelry',
  'ammo',
  'held',
  'container',
  'food',
  'consumable',
  'scroll',
  'quest',
  'tradeskill',
  'other'
] as const

export type ItemCategory = (typeof ITEM_CATEGORIES)[number]

export const ITEM_CATEGORY_LABEL: Record<ItemCategory, string> = {
  weapon: 'Weapon',
  shield: 'Shield / off-hand',
  armor: 'Armor',
  jewelry: 'Jewelry',
  ammo: 'Ammo',
  held: 'Other gear',
  container: 'Container',
  food: 'Food and drink',
  consumable: 'Potion / expendable',
  scroll: 'Spell scroll',
  quest: 'Quest item',
  tradeskill: 'Tradeskill',
  other: 'Other'
}

const CATEGORY_SET: ReadonlySet<string> = new Set<string>(ITEM_CATEGORIES)

export function isItemCategory(v: unknown): v is ItemCategory {
  return typeof v === 'string' && CATEGORY_SET.has(v)
}

/** Slot names as a player says them. */
export const SLOT_LABEL: Record<EquipSlot, string> = {
  PRIMARY: 'Primary',
  SECONDARY: 'Secondary',
  RANGE: 'Range',
  AMMO: 'Ammo',
  HEAD: 'Head',
  FACE: 'Face',
  EAR: 'Ear',
  NECK: 'Neck',
  SHOULDERS: 'Shoulders',
  BACK: 'Back',
  CHEST: 'Chest',
  ARMS: 'Arms',
  WRIST: 'Wrist',
  HANDS: 'Hands',
  FINGER: 'Finger',
  WAIST: 'Waist',
  LEGS: 'Legs',
  FEET: 'Feet'
}

/**
 * The race codes, in words. A code with no entry is shown as written.
 *
 * THIS IS ALSO THE RACE DROPDOWN'S CANDIDATE LIST (with any code a page names on top): the
 * seventeen races EQ Legends lets you play (`shared/reincarnation.ts REINCARNATION_RACES`) plus
 * Vah Shir, which a page names. Almost every page says `Race: ALL`, so a list taken only from the
 * codes pages spell out would leave Barbarians, Trolls and Iksar with no option at all. `KER` and
 * `HDE` are this app's codes: no page lists either race by code, so only ALL-race items match them.
 */
export const RACE_LABEL: Readonly<Record<string, string>> = {
  HUM: 'Human',
  BAR: 'Barbarian',
  ERU: 'Erudite',
  ELF: 'Wood Elf',
  HIE: 'High Elf',
  DEF: 'Dark Elf',
  HEF: 'Half Elf',
  DWF: 'Dwarf',
  TRL: 'Troll',
  OGR: 'Ogre',
  HFL: 'Halfling',
  GNM: 'Gnome',
  IKS: 'Iksar',
  VAH: 'Vah Shir',
  FRG: 'Froglok',
  DRK: 'Drakkin',
  KER: 'Kerran',
  HDE: 'Half Dark Elf'
}

export function raceLabel(code: string): string {
  return RACE_LABEL[code] ?? code
}

// ---- the query ---------------------------------------------------------------------------------

/** Every field ANDs with the others; `''` is "any". */
export interface ItemBrowseQuery {
  text: string
  category: ItemCategory | ''
  slot: EquipSlot | ''
  weapon: WeaponPick | ''
  cls: ClassAbbr | ''
  race: string
  /** the era tag, case-folded (`kunark`), or `NO_ERA` for pages that state none */
  era: string
}

/** The era option for pages that carry no era banner. */
export const NO_ERA = '-'

export const EMPTY_ITEM_QUERY: ItemBrowseQuery = {
  text: '',
  category: '',
  slot: '',
  weapon: '',
  cls: '',
  race: '',
  era: ''
}

/** Is any dropdown set? (The clear-all button lights on this or on typed text.) */
export function hasItemFilters(q: Omit<ItemBrowseQuery, 'text'>): boolean {
  return q.category !== '' || q.slot !== '' || q.weapon !== '' || q.cls !== '' || q.race !== '' || q.era !== ''
}

/** The longest text the box will send or read back from storage. */
export const MAX_ITEM_QUERY_TEXT = 120

/** Is anything narrowing? A blank query lists the corpus alphabetically. */
export function isEmptyItemQuery(q: ItemBrowseQuery): boolean {
  return q.text.trim() === '' && !hasItemFilters(q)
}

const SLOT_SET: ReadonlySet<string> = new Set<string>(EQUIP_SLOTS)
const PICK_SET: ReadonlySet<string> = new Set<string>(WEAPON_PICKS)

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

function member(v: unknown, set: ReadonlySet<string>): string {
  return typeof v === 'string' && set.has(v) ? v : ''
}

/**
 * Untrusted input (an IPC argument, a stored value) → a query. Anything unrecognized degrades to
 * "any" for that field; nothing throws.
 */
export function sanitizeItemQuery(raw: unknown): ItemBrowseQuery {
  if (typeof raw !== 'object' || raw === null) return { ...EMPTY_ITEM_QUERY }
  const r = raw as Record<string, unknown>
  const race = str(r.race, 8).toUpperCase()
  return {
    text: str(r.text, MAX_ITEM_QUERY_TEXT),
    category: isItemCategory(r.category) ? r.category : '',
    // Membership-tested against the closed lists just above, so the narrowing casts are sound.
    slot: member(r.slot, SLOT_SET) as EquipSlot | '',
    weapon: member(r.weapon, PICK_SET) as WeaponPick | '',
    cls: isClassAbbr(r.cls) ? r.cls : '',
    race: /^[A-Z]{2,4}$/.test(race) ? race : '',
    era: str(r.era, 40).toLowerCase()
  }
}

/** The dropdown half of a query — what the Items tab remembers beside its search text. */
export type ItemFilters = Omit<ItemBrowseQuery, 'text'>

export const EMPTY_ITEM_FILTERS: ItemFilters = {
  category: '',
  slot: '',
  weapon: '',
  cls: '',
  race: '',
  era: ''
}

/** A stored value → the filters, every unrecognized field back to "any". */
export function sanitizeItemFilters(raw: unknown): ItemFilters {
  const { text: _text, ...filters } = sanitizeItemQuery(raw)
  return filters
}

/**
 * Drop every remembered value the current options do not offer (a rescrape, or a hand-edited
 * store), so a stale pick can never send a query that silently returns nothing. Returns the SAME
 * object when nothing changed, so a caller can compare by identity.
 */
export function pruneItemFilters(filters: ItemFilters, facets: ItemBrowseFacets): ItemFilters {
  const offered: Record<keyof ItemFilters, ItemFacetOption[]> = {
    category: facets.categories,
    slot: facets.slots,
    weapon: facets.weapons,
    cls: facets.classes,
    race: facets.races,
    era: facets.eras
  }
  const stale = (Object.keys(offered) as (keyof ItemFilters)[]).filter(
    (k) => filters[k] !== '' && !offered[k].some((o) => o.value === filters[k])
  )
  if (stale.length === 0) return filters
  const out: ItemFilters = { ...filters }
  for (const k of stale) out[k] = ''
  return out
}

// ---- what comes back ---------------------------------------------------------------------------

/** One result row: enough to draw a line and open the item window. */
export interface ItemBrowseRow {
  key: string
  name: string
  iconId?: number
  category: ItemCategory
  slots: EquipSlot[]
  /** the weapon skill folded to the planner's vocabulary (`1HS`, `ARCHERY`) */
  weapon?: WeaponPick
  ac?: number
  dmg?: number
  delay?: number
  hp?: number
  mana?: number
  /** the container's capacity line, or the meal flag ("This is a meal!") */
  note?: string
  eraTag?: string
  /** the first few `|dropsfrom` entries */
  sources: { mob: string; zone?: string }[]
  /** how many `|dropsfrom` entries the page lists in all */
  sourceCount: number
  /** tradeskills that make it, when the page states a recipe */
  crafted?: string[]
}

export interface ItemBrowseResult {
  /** how many items match */
  total: number
  /** the first `rows.length` of them, in display order */
  rows: ItemBrowseRow[]
}

/** One dropdown option and how many items carry it. */
export interface ItemFacetOption {
  value: string
  label: string
  count: number
}

/** Every dropdown's options — only values present in the corpus. */
export interface ItemBrowseFacets {
  /** distinct item rows in the index */
  total: number
  scrapedAt: string
  categories: ItemFacetOption[]
  slots: ItemFacetOption[]
  weapons: ItemFacetOption[]
  classes: ItemFacetOption[]
  races: ItemFacetOption[]
  eras: ItemFacetOption[]
}

/** The class order the dropdown lists. */
export const ITEM_CLASS_ORDER: readonly ClassAbbr[] = CLASS_ABBRS
