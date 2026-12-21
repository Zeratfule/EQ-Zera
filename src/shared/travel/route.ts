// travel/route.ts - the fastest way from one zone to another: Dijkstra over estimated seconds.
//
// EVERY TIME HERE IS AN ESTIMATE, and the UI says so. The model:
//   - inside a zone you run in a straight line from where you came in to where you leave,
//     at RUN_SPEED_UNITS_PER_SEC (an unbuffed run; walls and hills make real paths longer);
//   - every zone change costs ZONE_LOAD_SEC;
//   - an NPC port costs the walk to the NPC plus its cast, a boat the walk to the dock plus its
//     average wait plus the ride, a cast from anywhere (Gate, Origin) just the cast;
//   - a crossing with no coordinates on file costs the zone's typical span (zoneLines.json `span`),
//     except a line with no location that eqlEdges.ts vouches for, which carries its own crossing
//     time (The Hole's portals: DUNGEON_CROSSING_SEC, deliberately pessimistic).
//   - a closed start or destination is refused before any search ('closed', naming the zone).
//
// THE SEARCH STATE IS THE EDGE YOU ARRIVED BY, not the zone: crossing a zone costs a different
// amount depending on which side you came in, so "in Qeynos Hills" is not one state. The start
// state is the start zone's safe point. Ties break on fewer steps, then on the edge ids, so the
// answer never depends on the order the data was listed in.

import type { ZoneShort } from '../maps'
import { buildEdges, closedZone, isKunarkZone, safePoint, ZONE_LINES, type Edge } from './graph'
import type { TravelOptions } from './options'
import type { Pt } from './types'

/** Assumed run speed, in game units per second. An unbuffed run; an estimate. */
export const RUN_SPEED_UNITS_PER_SEC = 30
/** Assumed seconds for one zone change (the load screen). An estimate. */
export const ZONE_LOAD_SEC = 15
/** A zone with no span on file is assumed this wide. */
const FALLBACK_SPAN = 1500

/** One leg of the trip: everything done in `zone` and the hop out of it. */
export interface RouteLeg {
  zone: ZoneShort
  edge: Edge
  /** Where you start in this zone, when known. */
  enter: Pt | null
  runSec: number
  /** True when the run had no coordinates and used the zone's typical span. */
  runGuessed: boolean
  /** Wait + act + zone load. */
  hopSec: number
  sec: number
}

export type RouteResult =
  | { ok: true; legs: RouteLeg[]; totalSec: number; zones: ZoneShort[] }
  | { ok: false; reason: 'same' | 'closed' | 'unreachable'; zone?: ZoneShort; requires?: string }

/** Straight-line distance on the axes both points pin, or null when they share none. */
export function distance(a: Pt | null, b: Pt | null): number | null {
  if (!a || !b) return null
  let sq = 0
  let n = 0
  for (const i of [0, 1] as const) {
    const p = a[i]
    const q = b[i]
    if (p === null || q === null) continue
    sq += (p - q) * (p - q)
    n += 1
  }
  return n === 0 ? null : Math.sqrt(sq)
}

/** Seconds to run from `enter` to the edge's exit in its zone, and whether that was a guess. */
export function runCost(edge: Edge, enter: Pt | null): { sec: number; guessed: boolean } {
  if (edge.anywhere) return { sec: 0, guessed: false }
  const d = distance(enter, edge.exit)
  if (d !== null) return { sec: d / RUN_SPEED_UNITS_PER_SEC, guessed: false }
  // a vouched line with no location carries its own (pessimistic) crossing, e.g. a dungeon portal
  if (edge.exit === null && edge.crossingSec !== undefined) return { sec: edge.crossingSec, guessed: true }
  return { sec: (ZONE_LINES.span[edge.from] ?? FALLBACK_SPAN) / RUN_SPEED_UNITS_PER_SEC, guessed: true }
}

function hopCost(edge: Edge): number {
  return edge.waitSec + edge.sec + ZONE_LOAD_SEC
}

interface State {
  cost: number
  hops: number
  zone: ZoneShort
  at: Pt | null
  /** the edge that reached this state, and the state it left */
  edge: Edge | null
  prev: string | null
}

/** Is `a` strictly better than `b`? Cost, then fewer hops, then the smaller key. */
function better(a: State, aKey: string, b: State, bKey: string): boolean {
  if (a.cost !== b.cost) return a.cost < b.cost
  if (a.hops !== b.hops) return a.hops < b.hops
  return aKey < bKey
}

/**
 * The options plus the clock the search reads closed zones at (Kunark opens on a date). `nowMs`
 * defaults to the real clock; tests pass one so both sides of launch day are testable.
 */
export interface RouteOptions extends TravelOptions {
  nowMs?: number
}

/** One search's fixed inputs. */
interface Search {
  from: ZoneShort
  to: ZoneShort
  opts: TravelOptions
  avoid: ReadonlySet<string>
  nowMs: number
  /** May the search use unconfirmed edges (types.ts SpecialEdge.unconfirmed)? */
  guesses: boolean
}

function allowed(edge: Edge, q: Search): boolean {
  if (edge.unconfirmed === true && !q.guesses) return false
  if (q.opts.avoidBoats && edge.kind === 'boat') return false
  if (edge.requires !== undefined && !q.opts.questDoors) return false
  if (edge.to === q.from) return false
  if (edge.to === q.to) return true
  return !q.avoid.has(edge.to) && closedZone(edge.to, q.nowMs) === null
}

/**
 * Has the route that reached state `key` already been in `zone`? A route never enters a zone
 * twice: a loop can only look cheaper through a guessed landing spot (Timorous > Field of Bone >
 * Timorous, to come back beside a different translocator), never in the real world.
 */
function onPath(done: ReadonlyMap<string, State>, key: string, zone: string): boolean {
  for (let k: string | null = key; k !== null; k = done.get(k)?.prev ?? null) {
    if (done.get(k)?.zone === zone) return true
  }
  return false
}

/** Offer every allowed edge out of the settled state `key` to the open set. */
function relax([key, s]: [string, State], out: readonly Edge[], q: Search, sets: { open: Map<string, State>; done: ReadonlyMap<string, State> }): void {
  for (const e of out) {
    if (sets.done.has(e.id) || !allowed(e, q) || onPath(sets.done, key, e.to)) continue
    const cand: State = { cost: s.cost + runCost(e, s.at).sec + hopCost(e), hops: s.hops + 1, zone: e.to, at: e.arrive, edge: e, prev: key }
    const cur = sets.open.get(e.id)
    if (!cur || better(cand, key, cur, cur.prev ?? '')) sets.open.set(e.id, cand)
  }
}

function pickNext(open: Map<string, State>): [string, State] | null {
  let best: [string, State] | null = null
  for (const [k, s] of open) if (best === null || better(s, k, best[1], best[0])) best = [k, s]
  return best
}

function legsOf(states: ReadonlyMap<string, State>, endKey: string): RouteLeg[] {
  const legs: RouteLeg[] = []
  let key: string | null = endKey
  while (key !== null) {
    const s = states.get(key)
    if (!s?.edge || s.prev === null) break
    const before = states.get(s.prev)
    const run = runCost(s.edge, before?.at ?? null)
    const hopSec = hopCost(s.edge)
    legs.unshift({ zone: s.edge.from, edge: s.edge, enter: before?.at ?? null, runSec: run.sec, runGuessed: run.guessed, hopSec, sec: run.sec + hopSec })
    key = s.prev
  }
  return legs
}

/** Dijkstra over a given edge list. Pure: the tests hand it small graphs. */
export function findRoute(edges: readonly Edge[], from: ZoneShort, to: ZoneShort, opts: RouteOptions): RouteResult {
  if (from === to) return { ok: false, reason: 'same' }
  const nowMs = opts.nowMs ?? Date.now()
  const shut = [from, to].find((z) => closedZone(z, nowMs) !== null)
  if (shut !== undefined) return { ok: false, reason: 'closed', zone: shut }
  const byFrom = new Map<string, Edge[]>()
  for (const e of edges) byFrom.set(e.from, [...(byFrom.get(e.from) ?? []), e])
  // An unconfirmed edge (a guessed translocator) is for trips into or out of Kunark only; any
  // other trip gets it only when there is no way at all without it, so a guess never reroutes a
  // trip that worked without one.
  const guesses = isKunarkZone(from) || isKunarkZone(to)
  const q: Search = { from, to, opts, nowMs, guesses, avoid: new Set(opts.avoidZones.filter((z) => z !== from && z !== to)) }
  const found = search(byFrom, q) ?? (guesses ? null : search(byFrom, { ...q, guesses: true }))
  return found ?? unreachable(edges, to, opts)
}

/** One Dijkstra pass; null when `q.to` is not reached. */
function search(byFrom: ReadonlyMap<string, Edge[]>, q: Search): RouteResult | null {
  const start: State = { cost: 0, hops: 0, zone: q.from, at: safePoint(q.from), edge: null, prev: null }
  const sets = { open: new Map<string, State>([['start', start]]), done: new Map<string, State>() }
  for (let next = pickNext(sets.open); next !== null; next = pickNext(sets.open)) {
    const [key, s] = next
    sets.open.delete(key)
    sets.done.set(key, s)
    if (s.zone === q.to) {
      const legs = legsOf(sets.done, key)
      return { ok: true, legs, totalSec: s.cost, zones: [q.from, ...legs.map((l) => l.edge.to)] }
    }
    relax(next, byFrom.get(s.zone) ?? [], q, sets)
  }
  return null
}

/** No way there. When a quest door into `to` was skipped, say which quest would open it. */
function unreachable(edges: readonly Edge[], to: ZoneShort, opts: TravelOptions): RouteResult {
  const locked = opts.questDoors ? undefined : edges.find((e) => e.to === to && e.requires !== undefined)
  return locked?.requires !== undefined ? { ok: false, reason: 'unreachable', requires: locked.requires } : { ok: false, reason: 'unreachable' }
}

/** The fastest route in the real graph under these options, on the day `nowMs` falls on. */
export function planRoute(from: ZoneShort, to: ZoneShort, opts: TravelOptions, nowMs: number = Date.now()): RouteResult {
  return findRoute(buildEdges(opts, nowMs), from, to, { ...opts, nowMs })
}
