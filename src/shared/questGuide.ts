// questGuide.ts — the quest page's "what do I do next, and where" answers (quest guide wave,
// 2026-12-09): the NEXT STEP, what one step needs (the items it names and where they drop, the NPCs
// it names and where they stand), the required items STILL NEEDED grouped by zone, and the zones a
// "Show on map" button can open with this quest's points pinned.
//
// NOTHING IS RE-RESOLVED HERE. Where a step, an NPC, a dropper or a ground spawn is placed is
// shared/questLocations.ts's answer, and this file only gathers it per step and per item. The one
// thing added is a zone-only chip for a step NPC whose bestiary page names ONE zone but states no
// point: the zone is still worth a map jump (it opens the zone and marks nothing).
//
// A STEP NAMES AN ITEM WHEN ITS WORDS CARRY THE ITEM'S FULL NAME, whole words, case aside. The
// scraper never links items (stepLinks are NPC, zone and quest pages), and "the sapphire" is a
// pronoun, not a name: matching it would put every gem under every step that mentions one.
//
// REBUILT ZONES (shared/questStaleLocs.ts): a point in Cabilis or Tomar's Terrorfields predates the
// rebuild, so it is not counted as a map point here and never picks the route zone on its own merit
// over a reliable one.
//
// PURE; tests/questGuide.test.mts drives the real catalog.

import type { ZoneShort } from './maps'
import type { MobEntry } from './mobTypes'
import type { QuestEntry, QuestStepLink } from './questTypes'
import type { ItemSourceRow, QuestLocChip, QuestLocations } from './questLocations'
import type { GroundSpawnLoc } from './questGroundSpawns'
import { npcZone, type NpcLookup } from './questLocZones'
import { isStaleLoc } from './questStaleLocs'
import { zoneShortNameFromCatalog } from './zones'
import { stepSource, type StepSource } from './questStepSources'

/** One item a step (or the quest) needs, with where it comes from. */
export interface ItemNeed {
  item: string
  /** this character has looted it */
  held: boolean
  /** the mobs that drop it (questLocations' rows, located first, capped) */
  rows: ItemSourceRow[]
  /** droppers past the listed rows */
  more: number
  /** ground spawns (or objects) a walkthrough table locates for it */
  ground: GroundSpawnLoc[]
  /** when no mob drops it and no table grounds it: the step that hands it over (./questStepSources.ts) */
  from?: StepSource
  /** every place to get it, as the page draws them: the ground spawns, then each dropper's chips, else the giving step's */
  places: QuestLocChip[]
}

/** One NPC a step names, where the bestiary puts it. */
export interface NpcNeed {
  name: string
  page: string
  zoneName?: string
  zone?: ZoneShort
  /** its chips on this step, or one zone-only chip when its page names one zone and no point */
  chips: QuestLocChip[]
}

export interface StepNeeds {
  items: ItemNeed[]
  npcs: NpcNeed[]
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const fold = (s: string): string => s.trim().toLowerCase()

/** Does `text` carry `name` as whole words (case aside)? */
export function namesItem(text: string, name: string): boolean {
  const n = name.trim()
  if (n.length < 3) return false
  return new RegExp(`(?<![\\w'])${escape(n)}(?![\\w'])`, 'i').test(text)
}

/** The first step not yet done, or null when every step is (or there are none). */
export function nextStepIndex(count: number, done: (i: number) => boolean): number | null {
  for (let i = 0; i < count; i++) if (!done(i)) return i
  return null
}

/** The required items step `i`'s words name, in the order they appear. */
export function stepItemNames(quest: QuestEntry, i: number): string[] {
  const text = quest.steps?.[i] ?? ''
  const hits = (quest.requiredItems ?? []).filter((it) => namesItem(text, it))
  return hits.sort((a, b) => text.toLowerCase().indexOf(fold(a)) - text.toLowerCase().indexOf(fold(b)))
}

/** What an item's sources are read against. */
export type SourceCtx = Pick<GuideCtx, 'quest' | 'locs' | 'lookup'>

/**
 * Everything known about where `item` comes from, `held` as the caller says: its droppers and ground
 * spawns, and only when there are neither, the step that hands it over.
 */
export function itemNeed(item: string, ctx: SourceCtx, held: boolean): ItemNeed {
  const src = ctx.locs.items.find((s) => fold(s.item) === fold(item))
  const ground = ctx.locs.groundSpawns.filter((g) => fold(g.spawn.item) === fold(item))
  const rows = src?.rows ?? []
  const need: ItemNeed = { item, held, rows, more: src?.more ?? 0, ground, places: [...ground.map((g) => g.chip), ...rows.flatMap((r) => r.chips)] }
  if (rows.length > 0 || ground.length > 0) return need
  const from = stepSource(ctx.quest, item, ctx)
  if (from) {
    need.from = from
    need.places = from.chips
  }
  return need
}

/** One linked NPC: its zone (a map stem only when its page names ONE zone) and its chips on this step. */
function npcNeed(quest: QuestEntry, link: QuestStepLink, entry: MobEntry, stepChips: readonly QuestLocChip[]): NpcNeed {
  const name = link.label ?? entry.name
  const nz = npcZone(entry, link, quest)
  const zone = nz.count <= 1 ? (nz.zone?.stem ?? undefined) : undefined
  const mine = stepChips.filter((c) => c.name === name || c.name === entry.name)
  const need: NpcNeed = { name, page: entry.page, chips: mine }
  if (nz.zone !== null) need.zoneName = nz.zone.name
  if (zone === undefined) return need
  need.zone = zone
  if (mine.length === 0) need.chips = [{ key: `need:${entry.page}`, name, zoneName: need.zoneName, zone, sources: ['npc'], why: `${entry.name}'s page states no point` }]
  return need
}

/** The NPCs step `i` links that the bestiary knows, each with its zone and its points on this step. */
export function stepNpcs(quest: QuestEntry, i: number, locs: QuestLocations, lookup: Pick<NpcLookup, 'npc'>): NpcNeed[] {
  const out: NpcNeed[] = []
  for (const link of quest.stepLinks?.[i] ?? []) {
    const entry = lookup.npc(link.page)
    if (entry === undefined || out.some((n) => n.page === entry.page)) continue
    out.push(npcNeed(quest, link, entry, locs.steps[i] ?? []))
  }
  return out
}

/**
 * The needs worth a line beside the step's own chips: every item, but only the NPCs the chips do not
 * already show (an NPC whose every chip is on the step would just repeat it).
 */
export function beyondChips(needs: StepNeeds, stepChips: readonly QuestLocChip[]): StepNeeds {
  const shown = new Set(stepChips.map((c) => c.key))
  return { items: needs.items, npcs: needs.npcs.filter((n) => n.chips.length === 0 || n.chips.some((c) => !shown.has(c.key))) }
}

/** What a step's needs are read against: the quest, its resolved places, the bestiary, and what is held. */
export interface GuideCtx {
  quest: QuestEntry
  locs: QuestLocations
  lookup: Pick<NpcLookup, 'npc'>
  /** this character has looted the item named */
  held: (item: string) => boolean
}

/** What step `i` needs: the items it names and the NPCs it links. */
export function stepNeeds(ctx: GuideCtx, i: number): StepNeeds {
  return {
    items: stepItemNames(ctx.quest, i).map((it) => itemNeed(it, ctx, ctx.held(it))),
    npcs: stepNpcs(ctx.quest, i, ctx.locs, ctx.lookup)
  }
}

/** A zone with a display name. */
export interface NamedZone {
  zone: ZoneShort
  name: string
}

const reliable = (c: QuestLocChip, start: string | undefined): boolean => !isStaleLoc(c, start)

function firstZone(chips: readonly QuestLocChip[], start: string | undefined): NamedZone | null {
  const pick = chips.find((c) => c.zone !== undefined && reliable(c, start)) ?? chips.find((c) => c.zone !== undefined)
  return pick?.zone === undefined ? null : { zone: pick.zone, name: pick.zoneName ?? pick.zone }
}

/**
 * The zone step `i` happens in, for a "route there" link: a placed chip on the step, else an NPC it
 * names, else the LAST zone page it links ("Travel through Nektulos Forest into Lake Nerius"), else
 * where its first item drops. Null when nothing says.
 */
export function stepZone(quest: QuestEntry, i: number, locs: QuestLocations, needs: StepNeeds): NamedZone | null {
  const start = quest.startZone
  const fromChips = firstZone(locs.steps[i] ?? [], start)
  if (fromChips) return fromChips
  const npc = needs.npcs.find((n) => n.zone !== undefined)
  if (npc?.zone !== undefined) return { zone: npc.zone, name: npc.zoneName ?? npc.zone }
  const linked = (quest.stepLinks?.[i] ?? []).map((l) => ({ stem: zoneShortNameFromCatalog(l.page), name: l.label ?? l.page })).filter((z) => z.stem !== null)
  const last = linked.at(-1)
  if (last?.stem != null) return { zone: last.stem, name: last.name }
  for (const it of needs.items) {
    const z = firstZone([...it.ground.map((g) => g.chip), ...it.rows.flatMap((r) => r.chips)], start)
    if (z) return z
  }
  return null
}

/**
 * The zone a player doing step `i` should be in: its own zone when it says one, else the nearest
 * EARLIER step's (a walkthrough that stops naming places has not moved you), else the quest's start
 * zone. `needs` is index-aligned with the steps.
 */
export function stepZoneOrTrail(quest: QuestEntry, i: number, locs: QuestLocations, needs: readonly StepNeeds[]): NamedZone | null {
  for (let k = i; k >= 0; k--) {
    const z = needs[k] === undefined ? null : stepZone(quest, k, locs, needs[k])
    if (z) return z
  }
  const stem = zoneShortNameFromCatalog(quest.startZone)
  return stem === null ? null : { zone: stem, name: quest.startZone ?? stem }
}

/** One zone's worth of still-needed items. `zone` absent ⇒ the group of items with no placed source. */
export interface NeededGroup {
  zone?: ZoneShort
  /** the zone as named; "Source not known" for the unplaced group */
  name: string
  items: ItemNeed[]
}

export const UNKNOWN_SOURCE = 'Source not known'
/** The group for items a step hands over in a zone nothing places. */
export const UNPLACED_STEP = 'Zone not stated'

/** Where an item is best fetched: its ground spawn, else its first located dropper, else any named zone. */
function itemHome(n: ItemNeed): { zone?: ZoneShort; name?: string } {
  const g = n.ground.find((x) => x.chip.zone !== undefined)
  if (g) return { zone: g.chip.zone, name: g.chip.zoneName ?? g.chip.zone }
  const row = n.rows.find((r) => r.zone !== undefined) ?? n.rows.find((r) => r.zoneName !== undefined)
  if (row) return { zone: row.zone, name: row.zoneName ?? row.zone }
  if (n.from?.zone) return n.from.zone
  if (n.from) return { name: UNPLACED_STEP }
  return {}
}

/** The required items still needed (by zone), the ones held, and how many are missing. */
export interface StillNeeded {
  groups: NeededGroup[]
  held: string[]
  missing: number
}

/**
 * The quest's required items, split: what is still needed (grouped by the zone it is best fetched
 * in, the most crowded zone first, the unplaced last) and what this character already holds.
 */
export function stillNeeded(ctx: GuideCtx): StillNeeded {
  const { quest, held } = ctx
  const have: string[] = []
  const groups = new Map<string, NeededGroup>()
  for (const item of quest.requiredItems ?? []) {
    if (held(item)) {
      have.push(item)
      continue
    }
    const need = itemNeed(item, ctx, false)
    const home = itemHome(need)
    const k = home.zone ?? (home.name === undefined ? '' : `?${fold(home.name)}`)
    const g = groups.get(k) ?? { ...(home.zone === undefined ? {} : { zone: home.zone }), name: home.name ?? UNKNOWN_SOURCE, items: [] }
    g.items.push(need)
    groups.set(k, g)
  }
  const ordered = [...groups.entries()].sort(([ka, a], [kb, b]) => Number(ka === '') - Number(kb === '') || b.items.length - a.items.length)
  return { groups: ordered.map(([, g]) => g), held: have, missing: (quest.requiredItems ?? []).length - have.length }
}

/** A zone a "Show on map" button opens, with how many of this quest's reliable points fall in it. */
export interface QuestMapZone extends NamedZone {
  points: number
}

/** Every placed chip on the page: steps, NPCs, item droppers, ground spawns. */
function allChips(locs: QuestLocations): QuestLocChip[] {
  return [
    ...locs.steps.flat(),
    ...locs.npcs.flatMap((n) => n.chips),
    ...locs.items.flatMap((i) => i.rows.flatMap((r) => r.chips)),
    ...locs.groundSpawns.map((g) => g.chip)
  ]
}

/**
 * The zones holding this quest's points, most points first. A point counts once per zone however
 * many chips say it, and a point in a rebuilt zone does not count at all (it is not a reliable pin).
 */
export function questMapZones(quest: Pick<QuestEntry, 'startZone'>, locs: QuestLocations): QuestMapZone[] {
  const by = new Map<ZoneShort, { name: string; seen: Set<string> }>()
  for (const c of allChips(locs)) {
    if (c.zone === undefined || c.loc === undefined || !reliable(c, quest.startZone)) continue
    const z = by.get(c.zone) ?? { name: c.zoneName ?? c.zone, seen: new Set<string>() }
    z.seen.add(`${String(Math.round(c.loc.ns))},${String(Math.round(c.loc.ew))}`)
    by.set(c.zone, z)
  }
  return [...by.entries()].map(([zone, z]) => ({ zone, name: z.name, points: z.seen.size })).sort((a, b) => b.points - a.points)
}
