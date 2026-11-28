// ============================================================================
// mapPackLabels - WHAT the in-game map pack says, as pure data (shared/mapPack.ts has the why).
// ============================================================================
//
// Three kinds of label, each from data the app already ships and each placed ONLY where a source
// stated a point (world-model law 1: coordinates are real or they are absent, never interpolated):
//
//   * NAMED MOBS - the committed bestiary (`mobs.json`). A row is placed when its page states a
//     `|location` AND names exactly ONE zone (a multi-zone page's numbers cannot be attributed to a
//     map, the same rule the Maps tab's pane keeps - features/maps/mobPins.ts `mobRows`). "Named"
//     is EverQuest's own naming convention: a generic spawn is "a gnoll" / "an orc pawn", a named
//     NPC carries a proper name ("Lord Nagafen", "Guard Weltin"). The zone join is the Mobs tab's
//     (`mobsInZone`): a row belongs to a zone when its folded zone is one of the folded spellings
//     the zone table knows for it (`zoneSameKeys`); tests/mapPack.test.mts pins the two equal.
//   * QUEST NPCs - every quest's resolved chips (shared/questLocations.ts): the giver, related NPCs
//     and the NPCs a step names, wherever the chip carries a map stem AND a point.
//   * QUEST GROUND SPAWNS - the quest pages' ground-spawn tables, same chips.
//
// AREAS / CAMPS: none. Nothing the app ships names a camp or area together with a coordinate, so
// the pack has no area labels rather than invented ones (MapPackCounts.areas stays 0).
//
// Colours follow the Brewall / eqmaps.info conventions the shipped labels use
// (docs/plans/map-viewer.md section 2.4): Named 127,64,0; quest giver 0,127,127; ground spawn
// 0,0,240 at size 1 with a `GS:_` prefix. Labels are short, ASCII, comma-free, underscores for
// spaces - the shape every shipped label has.
//
// PURE and Electron-free: main runs it at install time, the tests run it against the real catalog.
// RELATIVE value imports (the repo-wide rule for node-tested shared modules).

import type { ZoneShort } from './maps'
import type { MobEntry } from './mobTypes'
import type { QuestEntry } from './questTypes'
import { buildMobIndex, questLocations, type LocPoint, type QuestLocChip } from './questLocations'
import { zoneKey, zoneSameKeys } from './zones'

export type PackKind = 'mob' | 'quest' | 'ground'

/** One label, in MAP coordinates (the file's own axes), ready to write. */
export interface PackLabel {
  kind: PackKind
  x: number
  y: number
  z: number
  /** The label as written: escaped, underscores for spaces. */
  text: string
  /** The thing's own name, folded (`nameKey`), for de-duplication against the shipped labels. */
  key: string
}

/** Colour and text size per kind (map-viewer.md section 2.4). */
export const PACK_STYLE: Readonly<Record<PackKind, { r: number; g: number; b: number; size: 1 | 2 | 3 }>> = {
  mob: { r: 127, g: 64, b: 0, size: 2 },
  quest: { r: 0, g: 127, b: 127, size: 2 },
  ground: { r: 0, g: 0, b: 240, size: 1 }
}

/** Longest label written. The shipped labels' long tail is ~45 characters. */
export const MAX_LABEL = 48

/** Two marks for one name closer than this (map units) are one place. */
export const SAME_SPOT = 15

/** Which kind wins when two kinds name the same thing at one spot: the quest says more. */
const PRIORITY: Readonly<Record<PackKind, number>> = { quest: 0, ground: 1, mob: 2 }

/**
 * `/loc` (ns, ew, z) to map-file coordinates: `mapX = -ew, mapY = -ns, mapZ = z`. The renderer's
 * `mapFromLoc` (features/maps/mapGeometry.ts) is the authority; this is the same arithmetic, here
 * because shared may not import from the renderer, and the tests pin the two equal.
 */
export function mapPointFromLoc(loc: LocPoint): { x: number; y: number; z: number } {
  return { x: zeroless(-loc.ew), y: zeroless(-loc.ns), z: zeroless(loc.z ?? 0) }
}

/** -0 written as "-0.0000" would be a needless difference; fold it to 0. */
const zeroless = (n: number): number => (Object.is(n, -0) ? 0 : n)

/**
 * A name as a map label: printable ASCII only, no commas (the record's field separator), runs of
 * whitespace to one underscore, capped at MAX_LABEL. EverQuest's backtick apostrophe is kept.
 */
export function labelText(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[^ -~]/g, '')
    .replace(/,/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, MAX_LABEL)
    .replace(/_+$/, '')
}

/** A name folded for matching against other labels: lowercase letters and digits only. */
export function nameKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** EverQuest names generic spawns with a lowercase article ("a gnoll"); a named NPC has a proper name. */
export function isNamedMob(name: string): boolean {
  return /^[A-Z#]/.test(name) && !/^(A|An)\s/.test(name)
}

/** "56", "36-40", "~53" as a short level suffix; anything else (a "?", prose) is left off. */
export function levelSuffix(level: string | undefined): string {
  const m = /^~?\s*(\d+)(?:\s*[-~]\s*(\d+))?$/.exec((level ?? '').trim())
  if (!m) return ''
  return m[2] === undefined ? `(${m[1]})` : `(${m[1]}-${m[2]})`
}

function label(kind: PackKind, name: string, loc: LocPoint, text: string): PackLabel | null {
  const t = labelText(text)
  const key = nameKey(name)
  if (t === '' || key === '') return null
  return { kind, ...mapPointFromLoc(loc), text: t, key }
}

/**
 * The named mobs a zone's map can carry: the Mobs tab's join (`mobsInZone`), narrowed to pages that
 * name ONE zone, state a point, and carry a proper name.
 */
export function placedMobs(zoneName: string, mobs: readonly MobEntry[]): MobEntry[] {
  const keys = zoneSameKeys(zoneName)
  return mobs.filter((m) => m.zones?.length === 1 && (m.loc?.length ?? 0) > 0 && isNamedMob(m.name) && keys.has(zoneKey(m.zones[0])))
}

/** Named mobs placed in one zone. */
function mobLabels(zoneName: string, mobs: readonly MobEntry[]): PackLabel[] {
  const out: PackLabel[] = []
  for (const m of placedMobs(zoneName, mobs)) {
    const suffix = levelSuffix(m.level)
    for (const l of m.loc ?? []) {
      const made = label('mob', m.name, l, suffix ? `${m.name} ${suffix}` : m.name)
      if (made) out.push(made)
    }
  }
  return out
}

/** A chip that states a point on one map. */
function placed(c: QuestLocChip): c is QuestLocChip & { zone: ZoneShort; loc: LocPoint } {
  return c.zone !== undefined && c.loc !== undefined
}

/** Quest NPC and ground-spawn labels, keyed by map stem. */
function* questLabels(quests: readonly QuestEntry[], mobs: readonly MobEntry[]): Generator<void, Map<ZoneShort, PackLabel[]>> {
  const index = buildMobIndex(mobs, quests.map((q) => q.page))
  const out = new Map<ZoneShort, PackLabel[]>()
  const push = (zone: ZoneShort, l: PackLabel | null): void => {
    if (!l) return
    const list = out.get(zone) ?? []
    list.push(l)
    out.set(zone, list)
  }
  for (const q of quests) {
    yield
    const locs = questLocations(q, index)
    const npcChips: QuestLocChip[] = [...locs.steps.flat(), ...locs.npcs.flatMap((n) => n.chips.map((c) => ({ ...c, name: c.name ?? n.name })))]
    for (const c of npcChips) {
      if (!placed(c) || c.name === undefined) continue
      push(c.zone, label('quest', c.name, c.loc, `${c.name} (Quest)`))
    }
    for (const g of locs.groundSpawns) {
      if (!placed(g.chip)) continue
      const text = g.spawn.kind === 'object' ? g.spawn.item : `GS: ${g.spawn.item}`
      push(g.chip.zone, label('ground', g.spawn.item, g.chip.loc, text))
    }
  }
  return out
}

/** Within one zone: one label per name per spot, the most informative kind kept. Stable order. */
export function mergeSameSpot(labels: readonly PackLabel[]): PackLabel[] {
  const sorted = [...labels].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind])
  const kept: PackLabel[] = []
  for (const l of sorted) {
    const dup = kept.some((k) => k.key === l.key && Math.hypot(k.x - l.x, k.y - l.y) < SAME_SPOT)
    if (!dup) kept.push(l)
  }
  return kept
}

export interface PackInput {
  zones: readonly { short: ZoneShort; name: string }[]
  mobs: readonly MobEntry[]
  quests: readonly QuestEntry[]
}

/**
 * Every label the app's data can place, per map stem, before the shipped map is consulted (main
 * then drops what the map already labels and what falls off it - `fitToMap`). Stems with no labels
 * are absent. Deterministic: same data, same output, same order.
 */
export function candidateLabels(input: PackInput): Map<ZoneShort, PackLabel[]> {
  return runSteps(candidateSteps(input))
}

/**
 * Run a step generator to completion, synchronously. The generators yield between units of work
 * (one quest, one zone) so main can run the same code in slices (`drainSteps` in
 * src/main/mapPack/service.ts) without holding the main process for seconds at a time.
 */
export function runSteps<T>(steps: Generator<void, T>): T {
  for (;;) {
    const r = steps.next()
    if (r.done === true) return r.value
  }
}

/** `candidateLabels`, one unit of work per step. */
export function* candidateSteps(input: PackInput): Generator<void, Map<ZoneShort, PackLabel[]>> {
  const quest = yield* questLabels(input.quests, input.mobs)
  const out = new Map<ZoneShort, PackLabel[]>()
  const stems = new Set<ZoneShort>()
  for (const z of input.zones) {
    yield
    stems.add(z.short)
    const all = mergeSameSpot([...(quest.get(z.short) ?? []), ...mobLabels(z.name, input.mobs)])
    if (all.length > 0) out.set(z.short, all)
  }
  // Quest chips can name a stem the zone table does not carry (a map-only zone); keep those too.
  for (const [stem, list] of quest) {
    if (stems.has(stem)) continue
    const all = mergeSameSpot(list)
    if (all.length > 0) out.set(stem, all)
  }
  return out
}

/** A label already on the shipped map: where, and what it says. */
export interface ShippedPoint {
  x: number
  y: number
  label: string
}

/** The extent of the zone's own geometry, in map units. */
export interface PackBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** How near a shipped label must be (map units) to count as the same thing. */
export const ALREADY_ON_MAP_RADIUS = 100

/** Does the shipped label `shipped` name the thing `key` names? Containment either way, either side >= 4. */
function sameName(key: string, shipped: string): boolean {
  if (key.length < 4 || shipped.length < 4) return key === shipped
  return shipped.includes(key) || key.includes(shipped)
}

/** Is a label (near) the zone's own map? A 10% margin keeps a point on the edge of a wall. */
function onMap(l: PackLabel, b: PackBounds | null): boolean {
  if (b === null) return true
  const mx = (b.maxX - b.minX) * 0.1
  const my = (b.maxY - b.minY) * 0.1
  return l.x >= b.minX - mx && l.x <= b.maxX + mx && l.y >= b.minY - my && l.y <= b.maxY + my
}

/** What survives against one zone's shipped map, and why the rest did not. */
export interface FitResult {
  kept: PackLabel[]
  alreadyOnMap: number
  offMap: number
}

/**
 * Drop labels the shipped map already has (same name, within ALREADY_ON_MAP_RADIUS) and labels that
 * fall outside the zone's own map. `bounds` null = the base map had no geometry to judge by.
 */
export function fitToMap(labels: readonly PackLabel[], shipped: readonly ShippedPoint[], bounds: PackBounds | null): FitResult {
  const near = shipped.map((p) => ({ x: p.x, y: p.y, key: nameKey(p.label) }))
  const kept: PackLabel[] = []
  let alreadyOnMap = 0
  let offMap = 0
  for (const l of labels) {
    if (!onMap(l, bounds)) {
      offMap += 1
      continue
    }
    const dup = near.some((p) => Math.hypot(p.x - l.x, p.y - l.y) <= ALREADY_ON_MAP_RADIUS && sameName(l.key, p.key))
    if (dup) alreadyOnMap += 1
    else kept.push(l)
  }
  return { kept, alreadyOnMap, offMap }
}

const coord = (n: number): string => zeroless(n).toFixed(4)

/** One `P` record, spaced the way the game's own default maps write them. */
export function pointLine(l: PackLabel): string {
  const s = PACK_STYLE[l.kind]
  return `P ${coord(l.x)}, ${coord(l.y)}, ${coord(l.z)},  ${String(s.r)}, ${String(s.g)}, ${String(s.b)},  ${String(s.size)},  ${l.text}`
}

/**
 * A whole layer file. CRLF like every shipped map. There is no header: the format has no comment
 * syntax (map-viewer.md section 2), so the credit lives in the manifest and on the card instead.
 */
export function packFileText(labels: readonly PackLabel[]): string {
  return labels.map(pointLine).join('\r\n') + '\r\n'
}
