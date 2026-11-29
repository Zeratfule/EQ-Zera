// levelingGuide/pace.ts — "WHERE YOU LEVELED FASTEST": the player's own measured pace per zone,
// for the guide's level band.
//
// NO NEW ARITHMETIC. Every number comes from `progressionStats.rangeStats` - the same range query
// the Leveling tab's per-zone table reads - and the rates are derived by its own `finishRows`.
// What this file adds is only WHICH ranges to ask about:
//
//   * A LEVEL SPAN is the stretch between one level statement and the next: a ding to N opens a
//     span at level N, a reincarnation opens one at level 1. The stretch before the first ding is
//     left out, because the log never said what level it was (law 1: never guess). A loadout swap
//     prints nothing, so a span can still hide one; the spans are the ding series' own word.
//   * Each span inside the band is one `rangeStats` call. Its zone rows are summed by the row fold
//     (`zoneIdKey`, the identity rangeStats groups by), so a camp visited across two lives is one
//     row, and `finishRows` turns the summed columns into rates exactly as a single query would.
//   * The trio per zone is the combo seam's own answer (`comboAt`) at the middle of each visit.
//
// The honesty rules are rangeStatsRows.ts's: the numbers are LEVELS of progress, never XP; a rate
// the log could not state is null and prints as a dash; a zone with no experience lines is left
// out rather than shown at zero.

import type { ProgressionSnap } from '../progressionTypes'
import type { ComboSource, ZoneRangeRow } from '../progressionStatsTypes'
import { finishRows, rangeStats, zoneIdKey } from '../progressionStats'
import { zoneEntryFor } from '../zones'
import { SPOTS } from './spots'

/** The band the pace list reads: the guide's level, two either side, inside 1-50. */
export const PACE_BAND_HALF = 2
export const MAX_LEVEL = 50

export function paceBand(level: number): { lo: number; hi: number } {
  return { lo: Math.max(1, level - PACE_BAND_HALF), hi: Math.min(MAX_LEVEL, level + PACE_BAND_HALF) }
}

export interface LevelSpan {
  t0: number
  /** exclusive */
  t1: number
  level: number
}

/** Every stretch of the log at one stated level, oldest first. */
export function levelSpans(snap: ProgressionSnap): LevelSpan[] {
  const marks: { ts: number; level: number }[] = snap.levelTs.map((ts, i) => ({ ts, level: snap.levelValue[i] }))
  for (const ts of snap.rebirthTs ?? []) marks.push({ ts, level: 1 })
  marks.sort((a, b) => a.ts - b.ts)
  const end = snap.lastTs + 1
  const out: LevelSpan[] = []
  for (let i = 0; i < marks.length; i++) {
    const t1 = i + 1 < marks.length ? marks[i + 1].ts : end
    if (t1 > marks[i].ts) out.push({ t0: marks[i].ts, t1, level: marks[i].level })
  }
  return out
}

export interface PaceRow {
  /** RAW zone name, the first spelling seen (law 2) */
  zone: string
  levelsPerHourActive: number | null
  levelEquiv: number
  activeMs: number
  expSamples: number
  expUnstated: number
  kills: number
  /** distinct loadouts run here, as the combo seam spells them (`PAL/MNK/ENC`) */
  trios: string[]
  /** any of those loadouts was inferred rather than stated */
  trioInferred: boolean
  /** the community spot this zone is, when it is one */
  spotId: string | null
}

/** The community spot a zone name (raw, tier suffix and all) belongs to. */
export function spotForZone(zone: string): string | null {
  const entry = zoneEntryFor(zone)
  if (!entry) return null
  return SPOTS.find((s) => s.zone === entry.name)?.id ?? null
}

/** The rangeStats row for time before the first zone line - not a place, so never a pace row. */
const UNKNOWN_ZONE = 'unknown'

function blankRow(zone: string): ZoneRangeRow {
  return {
    zone,
    spanMs: 0,
    activeMs: 0,
    idleMs: 0,
    offlineMs: 0,
    visits: 0,
    kills: 0,
    killsSelf: 0,
    killsPet: 0,
    levelEquiv: 0,
    expUnstated: 0,
    expSamples: 0,
    levelsPerHourActive: null,
    levelsPerHourWall: null,
    killsPerHourActive: null,
    killsPerHourWall: null
  }
}

/** Add one range's row into the running sum. Only raw columns; `finishRows` derives the rest. */
function addRow(into: ZoneRangeRow, z: ZoneRangeRow): void {
  into.spanMs += z.spanMs
  into.idleMs += z.idleMs
  into.offlineMs += z.offlineMs
  into.visits += z.visits
  into.kills += z.kills
  into.killsSelf += z.killsSelf
  into.killsPet += z.killsPet
  into.levelEquiv += z.levelEquiv
  into.expUnstated += z.expUnstated
  into.expSamples += z.expSamples
}

interface TrioNote {
  trios: string[]
  inferred: boolean
}

/** The loadout at the middle of every visit inside the span, filed by zone. */
function noteTrios(snap: ProgressionSnap, span: LevelSpan, combo: ComboSource, into: Map<string, TrioNote>): void {
  for (let i = 0; i < snap.zoneStart.length; i++) {
    const a = Math.max(span.t0, snap.zoneStart[i])
    const b = Math.min(span.t1, snap.zoneEnd[i] === 0 ? snap.lastTs + 1 : snap.zoneEnd[i])
    if (b <= a) continue
    const c = combo.comboAt((a + b) / 2)
    if (!c || c.classes.every((x) => x === '-')) continue
    const key = zoneIdKey(snap.zoneName[i])
    const note = into.get(key) ?? { trios: [], inferred: false }
    const trio = c.classes.join('/')
    if (!note.trios.includes(trio)) note.trios.push(trio)
    note.inferred ||= c.inferred
    into.set(key, note)
  }
}

function byPace(a: PaceRow, b: PaceRow): number {
  const av = a.levelsPerHourActive
  const bv = b.levelsPerHourActive
  if (av == null && bv == null) return b.activeMs - a.activeMs
  if (av == null) return 1
  if (bv == null) return -1
  return bv - av || b.activeMs - a.activeMs
}

/** The player's zones inside the band, fastest measured pace first; unstated rates last. */
export function paceRows(o: { snap: ProgressionSnap; band: { lo: number; hi: number }; combo?: ComboSource }): PaceRow[] {
  const { snap, band, combo } = o
  const sums = new Map<string, ZoneRangeRow>()
  const trios = new Map<string, TrioNote>()
  for (const span of levelSpans(snap)) {
    if (span.level < band.lo || span.level > band.hi) continue
    const stats = rangeStats({ snap, range: { t0: span.t0, t1: span.t1 }, combo })
    for (const z of stats.zones) {
      if (z.zone === UNKNOWN_ZONE) continue
      const key = zoneIdKey(z.zone)
      const row = sums.get(key) ?? blankRow(z.zone)
      addRow(row, z)
      sums.set(key, row)
    }
    if (combo) noteTrios(snap, span, combo, trios)
  }
  const rows = [...sums.values()]
  finishRows(rows)
  return rows
    .filter((r) => r.expSamples > 0)
    .map((r) => {
      const note = trios.get(zoneIdKey(r.zone))
      return {
        zone: r.zone,
        levelsPerHourActive: r.levelsPerHourActive,
        levelEquiv: r.levelEquiv,
        activeMs: r.activeMs,
        expSamples: r.expSamples,
        expUnstated: r.expUnstated,
        kills: r.kills,
        trios: note?.trios ?? [],
        trioInferred: note?.inferred ?? false,
        spotId: spotForZone(r.zone)
      }
    })
    .sort(byPace)
}

/** The fastest measured pace per community spot, for the spot rows' "you measured" mark. */
export function measuredBySpot(rows: readonly PaceRow[]): Map<string, PaceRow> {
  const out = new Map<string, PaceRow>()
  for (const r of rows) {
    if (r.spotId === null || r.levelsPerHourActive === null) continue
    const prev = out.get(r.spotId)
    if (!prev || (prev.levelsPerHourActive ?? 0) < r.levelsPerHourActive) out.set(r.spotId, r)
  }
  return out
}
