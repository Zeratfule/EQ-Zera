// ============================================================================
// mapPackLabels - WHICH things the in-game map pack labels, as pure data (shared/mapPack.ts has
// the why; ./mapPackLayout.ts fits them to a shipped map and writes the lines).
// ============================================================================
//
// "NOTABLE", not "everything the wiki places" (integrator review of c89953c: the first cut wrote
// 5,941 labels, 412 in Kael, 637 guard-titled, 549 generic "a_..._(Quest)"). Each label comes from
// data the app already ships and is placed ONLY where a source stated a point (world-model law 1):
//
//   * NAMED MOBS (`mobs.json`): a page that states a `|location` and names exactly ONE zone (a
//     multi-zone page's numbers cannot be attributed to a map - the Maps tab pane's rule,
//     features/maps/mobPins.ts), carries a PROPER name (EverQuest names generic spawns "a gnoll" /
//     "an orc pawn"), and is not a SERVICE NPC (guards, merchants, bankers, innkeepers...). Of
//     those, only the notable: a RARE spawn (a stated spawn chance below 100% at a point) or one
//     whose page lists LOOT. A service NPC or loot-less named mob a quest names is kept as a quest
//     label instead. The zone join is the Mobs tab's (`mobsInZone`, pinned equal in the tests).
//   * QUEST NPCs (shared/questLocations.ts chips): the giver, related NPCs and NPCs a step names,
//     where the chip carries a map stem AND a point - proper names only, never "a_/an_" generics.
//   * QUEST GROUND SPAWNS: the quest pages' ground-spawn tables, same chips.
//
// ONE NAME, ONE PLACE: repeated spawn points of one name within CLUSTER_RADIUS collapse to the
// first STATED point of the cluster (never a centroid - a centroid is a point nobody stated).
//
// AREAS / CAMPS: none. Nothing the app ships names a camp or area with a coordinate.
//
// PURE and Electron-free; RELATIVE value imports (the repo-wide rule for node-tested modules).

import type { MapPackCategory } from './mapPack'
import type { ZoneShort } from './maps'
import type { MobEntry } from './mobTypes'
import type { QuestEntry } from './questTypes'
import { buildMobIndex, questLocations, type LocPoint, type QuestLocChip } from './questLocations'
import { zoneKey, zoneSameKeys } from './zones'

/** One label, in MAP coordinates (the file's own axes). */
export interface PackLabel {
  category: MapPackCategory
  x: number
  y: number
  z: number
  /** The label as written: escaped, underscores for spaces. */
  text: string
  /** The thing's own name, folded (`nameKey`), for de-duplication. */
  key: string
}

/** Longest label written. The shipped labels' long tail is ~45 characters. */
export const MAX_LABEL = 48

/** Spawn points of one name closer than this (map units) are one place, labelled once. */
export const CLUSTER_RADIUS = 150

/** Which kind wins when two kinds name the same thing: the quest says most, then rarity. */
export const PRIORITY: Readonly<Record<MapPackCategory, number>> = { quest: 0, rare: 1, loot: 2, ground: 3 }

/**
 * `/loc` (ns, ew, z) to map-file coordinates: `mapX = -ew, mapY = -ns, mapZ = z`. The renderer's
 * `mapFromLoc` (features/maps/mapGeometry.ts) is the authority; this is the same arithmetic, here
 * because shared may not import from the renderer, and the tests pin the two equal.
 */
export function mapPointFromLoc(loc: LocPoint): { x: number; y: number; z: number } {
  return { x: zeroless(-loc.ew), y: zeroless(-loc.ns), z: zeroless(loc.z ?? 0) }
}

/** -0 written as "-0.0000" would be a needless difference; fold it to 0. */
export const zeroless = (n: number): number => (Object.is(n, -0) ? 0 : n)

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

const SERVICE_TITLE =
  /^(Guard|Guards|Guardsman|Trooper|Sentinel|Sentry|Watchman|Watcher|Deputy|Merchant|Banker|Innkeep|Innkeeper|Bartender|Barkeep|Barmaid|Bouncer|Shopkeeper|Clerk|Teller|Jailer|Gatekeeper)\b/
const SERVICE_WORD = /\b(Guard|Guards|Guardsman|Sentry|Watchman|Merchant|Banker|Shopkeeper|Innkeeper)\b/

/** A town-service NPC: a guard, merchant, banker, innkeeper... by title. Not notable on its own. */
export function isServiceNpc(name: string): boolean {
  return SERVICE_TITLE.test(name) || SERVICE_WORD.test(name)
}

/** "56", "36-40", "~53" as a short level suffix; anything else (a "?", prose) is left off. */
export function levelSuffix(level: string | undefined): string {
  const m = /^~?\s*(\d+)(?:\s*[-~]\s*(\d+))?$/.exec((level ?? '').trim())
  if (!m) return ''
  return m[2] === undefined ? `(${m[1]})` : `(${m[1]}-${m[2]})`
}

function label(category: MapPackCategory, name: string, loc: LocPoint, text: string): PackLabel | null {
  const t = labelText(text)
  const key = nameKey(name)
  if (t === '' || key === '') return null
  return { category, ...mapPointFromLoc(loc), text: t, key }
}

/** Single-zone, located pages in one zone, by the Mobs tab's join (`mobsInZone`), proper names only. */
export function placedMobs(zoneName: string, mobs: readonly MobEntry[]): MobEntry[] {
  const keys = zoneSameKeys(zoneName)
  return mobs.filter((m) => m.zones?.length === 1 && (m.loc?.length ?? 0) > 0 && isNamedMob(m.name) && keys.has(zoneKey(m.zones[0])))
}

/** Why a placed named mob is notable, or null when it is not. */
export function mobCategory(m: MobEntry, questNames: ReadonlySet<string>): MapPackCategory | null {
  if (questNames.has(nameKey(m.name))) return 'quest'
  if (isServiceNpc(m.name)) return null
  if ((m.loc ?? []).some((l) => l.pct !== undefined && l.pct < 100)) return 'rare'
  if ((m.drops?.length ?? 0) > 0) return 'loot'
  return null
}

function mobLabels(zoneName: string, mobs: readonly MobEntry[], questNames: ReadonlySet<string>): PackLabel[] {
  const out: PackLabel[] = []
  for (const m of placedMobs(zoneName, mobs)) {
    const category = mobCategory(m, questNames)
    if (category === null) continue
    const suffix = category === 'quest' ? '(Quest)' : levelSuffix(m.level)
    for (const l of m.loc ?? []) {
      const made = label(category, m.name, l, suffix ? `${m.name} ${suffix}` : m.name)
      if (made) out.push(made)
    }
  }
  return out
}

/** A chip that states a point on one map. */
function placed(c: QuestLocChip): c is QuestLocChip & { zone: ZoneShort; loc: LocPoint } {
  return c.zone !== undefined && c.loc !== undefined
}

/** A quest NPC worth a label: a proper name, or the quest's giver unless the giver is a generic. */
export function isQuestNpc(name: string, giver: string | undefined): boolean {
  if (/^(a|an)\s/i.test(name)) return false
  return isNamedMob(name) || name === giver
}

/**
 * A chip's name is an NPC when the bestiary knows it, or when it is the quest's giver (the quest page
 * itself placed them). A step linking an item or another quest ("Armor of Zek") is not an NPC.
 */
function isKnownNpc(name: string, giver: string | undefined, bestiary: ReadonlySet<string>): boolean {
  return isQuestNpc(name, giver) && (name === giver || bestiary.has(nameKey(name)))
}

/** Every NPC name any quest gives a role (giver, related NPCs), folded. */
export function questNpcNames(quests: readonly QuestEntry[]): Set<string> {
  const out = new Set<string>()
  for (const q of quests) {
    for (const n of [q.giver, ...(q.relatedNpcs ?? [])]) if (n !== undefined && isQuestNpc(n, q.giver)) out.add(nameKey(n))
  }
  out.delete('')
  return out
}

function pushTo(out: Map<ZoneShort, PackLabel[]>, zone: ZoneShort, l: PackLabel | null): void {
  if (!l) return
  const list = out.get(zone) ?? []
  list.push(l)
  out.set(zone, list)
}

/** Quest NPC and ground-spawn labels, keyed by map stem. One quest per step. */
function* questLabels(quests: readonly QuestEntry[], mobs: readonly MobEntry[]): Generator<void, Map<ZoneShort, PackLabel[]>> {
  const index = buildMobIndex(mobs, quests.map((q) => q.page))
  const bestiary = new Set(mobs.map((m) => nameKey(m.name)))
  const out = new Map<ZoneShort, PackLabel[]>()
  for (const q of quests) {
    yield
    const locs = questLocations(q, index)
    const npcChips: QuestLocChip[] = [...locs.steps.flat(), ...locs.npcs.flatMap((n) => n.chips.map((c) => ({ ...c, name: c.name ?? n.name })))]
    for (const c of npcChips) {
      if (!placed(c) || c.name === undefined || !isKnownNpc(c.name, q.giver, bestiary)) continue
      pushTo(out, c.zone, label('quest', c.name, c.loc, `${c.name} (Quest)`))
    }
    for (const g of locs.groundSpawns) {
      if (!placed(g.chip)) continue
      const text = g.spawn.kind === 'object' ? g.spawn.item : `GS: ${g.spawn.item}`
      pushTo(out, g.chip.zone, label('ground', g.spawn.item, g.chip.loc, text))
    }
  }
  return out
}

/**
 * One label per name per place: points of one name within CLUSTER_RADIUS collapse onto the first
 * stated point of the highest-priority kind. Different names are left for the layout to merge.
 */
export function collapseClusters(labels: readonly PackLabel[]): PackLabel[] {
  const sorted = [...labels].sort((a, b) => PRIORITY[a.category] - PRIORITY[b.category])
  const kept: PackLabel[] = []
  for (const l of sorted) {
    if (!kept.some((k) => k.key === l.key && Math.hypot(k.x - l.x, k.y - l.y) < CLUSTER_RADIUS)) kept.push(l)
  }
  return kept
}

export interface PackInput {
  zones: readonly { short: ZoneShort; name: string }[]
  mobs: readonly MobEntry[]
  quests: readonly QuestEntry[]
}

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

/**
 * Every notable label the app's data can place, per map stem, before any shipped map is consulted
 * (./mapPackLayout.ts does that). Stems with none are absent. Deterministic.
 */
export function* candidateSteps(input: PackInput): Generator<void, Map<ZoneShort, PackLabel[]>> {
  const quest = yield* questLabels(input.quests, input.mobs)
  const questNames = questNpcNames(input.quests)
  const out = new Map<ZoneShort, PackLabel[]>()
  const stems = new Set<ZoneShort>()
  for (const z of input.zones) {
    yield
    stems.add(z.short)
    const all = collapseClusters([...(quest.get(z.short) ?? []), ...mobLabels(z.name, input.mobs, questNames)])
    if (all.length > 0) out.set(z.short, all)
  }
  // Quest chips can name a stem the zone table does not carry (a map-only zone); keep those too.
  for (const [stem, list] of quest) {
    if (stems.has(stem)) continue
    const all = collapseClusters(list)
    if (all.length > 0) out.set(stem, all)
  }
  return out
}
