// travel/zonePicks.ts - the zone pickers' options and the per-zone mob level ranges the route
// can show beside each zone it passes. Pure: the mob catalog is handed in.

import { ZONES } from '../zones'
import { zoneShortNameFromCatalog } from '../zones'
import { closedZone } from './graph'

export interface ZonePick {
  short: string
  name: string
  /** Other spellings the autocomplete matches (aliases and wiki spellings). */
  also: string[]
  /** Why it is closed in EQ Legends under the current options, or null. */
  closed: string | null
}

/** Every zone in the zone table, by name, with why it is closed on the day `nowMs` falls on. */
export function zonePicks(nowMs: number = Date.now()): ZonePick[] {
  return ZONES.map((z) => ({
    short: z.short,
    name: z.name,
    also: [...(z.aliases ?? []), ...(z.mobCatalogNames ?? [])],
    closed: closedZone(z.short, nowMs)?.reason ?? null
  })).sort((a, b) => a.name.localeCompare(b.name))
}

/** Does `pick` match what was typed: its name, any spelling, or its short name. */
export function zonePickMatches(pick: ZonePick, typed: string): boolean {
  const t = typed.trim().toLowerCase()
  if (t === '') return true
  return [pick.name, pick.short, ...pick.also].some((s) => s.toLowerCase().includes(t))
}

/** The picks matching what was typed, in their order (the autocomplete's filter). */
export function filterZonePicks(picks: readonly ZonePick[], typed: string): ZonePick[] {
  return picks.filter((p) => zonePickMatches(p, typed))
}

/** The picks for these shorts, in pick order (the avoid-zones chips). */
export function picksFor(picks: readonly ZonePick[], shorts: readonly string[]): ZonePick[] {
  return picks.filter((p) => shorts.includes(p.short))
}

export interface LevelBand {
  lo: number
  hi: number
}

/** The shape of a mob catalog row this needs. */
export interface MobLevelRow {
  name?: string | null
  level?: string | number | null
  zones?: readonly string[] | null
}

function levelsOf(raw: string | number | null | undefined): number[] {
  if (typeof raw === 'number') return [raw]
  if (typeof raw !== 'string') return []
  return (raw.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0 && n <= 100)
}

/** 10th and 90th percentile of the levels, so one stray raid boss does not stretch a zone's range. */
function band(levels: number[]): LevelBand {
  const sorted = [...levels].sort((a, b) => a - b)
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
  return { lo: at(0.1), hi: at(0.9) }
}

/** City guards are not what a traveller meets on the road; they would stretch every city's range. */
const GUARD_RE = /\bguard/i

/** Per zone short, the typical mob level range from the mob catalog (guards left out). */
export function zoneLevelBands(mobs: readonly MobLevelRow[]): Map<string, LevelBand> {
  const acc = new Map<string, number[]>()
  for (const m of mobs) {
    const levels = levelsOf(m.level)
    if (levels.length === 0 || GUARD_RE.test(m.name ?? '')) continue
    for (const z of new Set((m.zones ?? []).map((n) => zoneShortNameFromCatalog(n)))) {
      if (z === null) continue
      const list = acc.get(z) ?? []
      list.push(...levels)
      acc.set(z, list)
    }
  }
  const out = new Map<string, LevelBand>()
  for (const [z, levels] of acc) out.set(z, band(levels))
  return out
}

/** The warning on a step that runs through a dungeon: "A level 30-55 dungeon: ...". */
export function dungeonWarning(b: LevelBand | undefined): string {
  const what = b ? `A ${b.lo === b.hi ? `level ${String(b.lo)}` : `level ${String(b.lo)}-${String(b.hi)}`} dungeon` : 'A dungeon'
  return `${what}: expect to fight your way to the portal.`
}

/** `levels 10-25`, or null when the catalog has nothing for the zone. */
export function levelText(b: LevelBand | undefined): string | null {
  if (!b) return null
  return b.lo === b.hi ? `level ${String(b.lo)}` : `levels ${String(b.lo)}-${String(b.hi)}`
}
