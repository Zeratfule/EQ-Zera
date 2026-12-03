// travel/options.ts - what the Travel tab remembers, and the readers that make a stored value
// degrade instead of error (the areaMemory rule). Two halves, two lifetimes:
//
//   * OPTIONS (restart tier): avoid boats, avoid zones, the self-travel switches. Chosen on purpose.
//   * ROUTE (session tier): the From and To picks. A question asked right now.
//
// Self-only travel is OFF by default, every switch of it. The owner's rule: no player ports; a
// character's own Gate, Origin or self port is allowed only when the user turns it on.

import { currentStem, ZONES } from '../zones'

export interface TravelOptions {
  /** Never take a boat (translocators still allowed). */
  avoidBoats: boolean
  /** Zones the route must not pass through (the start and the destination are never avoided). */
  avoidZones: string[]
  /** Use doors that need a finished quest (the Nektropos Castle gates). */
  questDoors: boolean
  /** Cast Gate (a ritual any character can use) to your bind point. */
  gate: boolean
  /** Where you are bound, for Gate. */
  bind: string | null
  /** Use Origin, the self-only port to your home city. */
  origin: boolean
  /** Your home city, for Origin. */
  home: string | null
  /** Cast your own wizard self ports (you have leveled a wizard). */
  wizardPorts: boolean
  /** Cast your own druid self ports (you have leveled a druid). */
  druidPorts: boolean
  /** Show the mob level range of each zone on the way. */
  showLevels: boolean
}

export const DEFAULT_TRAVEL_OPTIONS: TravelOptions = {
  avoidBoats: false,
  avoidZones: [],
  questDoors: false,
  gate: false,
  bind: null,
  origin: false,
  home: null,
  wizardPorts: false,
  druidPorts: false,
  showLevels: true
}

/**
 * "Wherever the log says I am": stored instead of a zone so the pick FOLLOWS the character. A
 * `from` of null reads the same way (it is the default), so only a swap ever writes HERE into `to`
 * - and that keeps the swap from pinning today's zone into storage.
 */
export const HERE = '@here'

export interface TravelRoutePick {
  /** a zone short, HERE, or null (= HERE) */
  from: string | null
  /** a zone short, HERE, or null (nothing picked) */
  to: string | null
}

/** A stored pick: a zone this build knows, HERE, or null. */
function routeValue(raw: unknown): string | null {
  return raw === HERE ? HERE : knownZone(raw)
}

/** The zone a pick means, given where the log says the character is. */
export function resolvePick(pick: string | null, here: string | null, isFrom: boolean): string | null {
  if (pick === HERE || (pick === null && isFrom)) return here
  return pick
}

/** Swap From and To WITHOUT resolving HERE: a "follow me" pick stays "follow me" on the other side. */
export function swapPicks(p: TravelRoutePick): TravelRoutePick {
  // nothing in To: swapping would only move "here" into it, so it is not a swap at all
  if (p.to === null) return p
  return { from: p.to, to: p.from ?? HERE }
}

export const EMPTY_TRAVEL_ROUTE: TravelRoutePick = { from: null, to: null }

const SHORTS = new Set(ZONES.map((z) => z.short))

/** A stored zone short this build knows, or null. */
export function knownZone(raw: unknown): string | null {
  // a stem a patch merged away (Cabilis West) reads as the zone it is now, not as nothing
  const z = typeof raw === 'string' ? currentStem(raw) : null
  return z !== null && SHORTS.has(z) ? z : null
}

function asRecord(raw: unknown): Record<string, unknown> | null {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
}

function bool(raw: unknown, fallback: boolean): boolean {
  return typeof raw === 'boolean' ? raw : fallback
}

function zoneList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const v of raw as unknown[]) {
    const z = knownZone(v)
    if (z !== null && !out.includes(z)) out.push(z)
  }
  return out
}

export function sanitizeTravelOptions(raw: unknown): TravelOptions {
  const o = asRecord(raw)
  if (o === null) return DEFAULT_TRAVEL_OPTIONS
  const d = DEFAULT_TRAVEL_OPTIONS
  return {
    avoidBoats: bool(o.avoidBoats, d.avoidBoats),
    avoidZones: zoneList(o.avoidZones),
    questDoors: bool(o.questDoors, d.questDoors),
    gate: bool(o.gate, d.gate),
    bind: knownZone(o.bind),
    origin: bool(o.origin, d.origin),
    home: knownZone(o.home),
    wizardPorts: bool(o.wizardPorts, d.wizardPorts),
    druidPorts: bool(o.druidPorts, d.druidPorts),
    showLevels: bool(o.showLevels, d.showLevels)
  }
}

export function sanitizeTravelRoute(raw: unknown): TravelRoutePick {
  const o = asRecord(raw)
  if (o === null) return EMPTY_TRAVEL_ROUTE
  return { from: routeValue(o.from), to: routeValue(o.to) }
}
