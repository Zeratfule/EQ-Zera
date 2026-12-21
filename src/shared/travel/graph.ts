// travel/graph.ts - the zone graph as one list of directed edges, built from the generated zone
// lines (zoneLines.json), the hand-authored EQ Legends edges (eqlEdges.ts) and, when the user
// turns them on, their own self-only travel.
//
// ONE RULE JOINS THE TWO SOURCES: a hand-authored edge for a zone pair REPLACES the database's
// lines for that pair. The database draws a boat crossing as a "zone line" at the dock (PEQ's
// butcher > oot sits exactly where Translocator Fithop stands) and a walker cannot take it; the
// hand-authored boat and translocator say what really happens there.

import { ZONES, type ZoneEntry } from '../zones'
import type { ZoneShort } from '../maps'
import {
  CLOSED_HUBS,
  DRUID_KUNARK_PORTS,
  DRUID_PORTS,
  EQL_EDGES,
  KUNARK_CLOSED,
  LINE_NOTES,
  OPEN_IN_EQL,
  ORIGIN_SEC,
  RITUAL_SEC,
  SAFE_POINTS,
  SELF_TRAVEL_SOURCES,
  VELIOUS_CLOSED,
  WIZARD_KUNARK_PORTS,
  WIZARD_PORTS,
  type ClosedZone,
  type LineNote
} from './eqlEdges'
import { KUNARK_EDGES, KUNARK_SAFE_POINTS, RETIRED_ZONES, UNKNOWN_SAFE_POINTS } from './kunarkEdges'
import { kunarkIsOut } from '../kunarkLaunch'
import type { TravelOptions } from './options'
import type { Confidence, Pt, SpecialEdge, TravelSource, ZoneLine, ZoneLineData } from './types'
import zoneLinesJson from './zoneLines.json'

export const ZONE_LINES = zoneLinesJson as unknown as ZoneLineData

export type EdgeKind = 'zoneline' | 'door' | 'boat' | 'npcport' | 'gate' | 'origin' | 'selfport'

/** One directed way from `from` to `to`. */
export interface Edge {
  /** Stable, content-derived: the same edge has the same id whatever order the lists are in. */
  id: string
  from: ZoneShort
  to: ZoneShort
  kind: EdgeKind
  /** Where to go in `from`, or null when no source places it. */
  exit: Pt | null
  /** True for a cast you can make anywhere (Gate, Origin, a self port): no walk at all. */
  anywhere: boolean
  /** Where you land in `to`, or null when unknown. */
  arrive: Pt | null
  /** Seconds for the act itself (a cast, a ride, a click), before zoning. */
  sec: number
  /** Average seconds spent waiting first (a boat). */
  waitSec: number
  /** Where the facts came from: the database, EQ Legends research, or the user's own abilities. */
  origin: 'peq' | 'eql' | 'self'
  npc?: string
  say?: string
  note?: string
  requires?: string
  sources: readonly TravelSource[]
  confidence?: Confidence
  /** The map file of `from` labels this zone line too. */
  mapConfirmed: boolean
  /** A point on the line for the map marker when `exit` leaves an axis free. */
  mark?: Pt
  /** The instruction, when "run to the zone line" would be wrong (a portal, a fall). */
  action?: string
  /** Seconds to reach a line that has no location (instead of the zone's span). */
  crossingSec?: number
  /** The way runs through a dungeon. */
  dungeon?: boolean
  /** Implied by a source but shown by none (types.ts SpecialEdge.unconfirmed); the step says so. */
  unconfirmed?: boolean
  /** Said when the route goes on from an assumed landing spot (types.ts SpecialEdge.landingNote). */
  landingNote?: string
}

const PEQ_SOURCE: TravelSource = { label: 'ProjectEQ database (EQEmu), zone_points and doors' }

function ptKey(p: Pt | null | undefined): string {
  return p ? p.map((v) => (v === null ? '*' : String(v))).join(',') : '-'
}

function edgeId(from: string, to: string, kind: string, exit: Pt | null | undefined): string {
  return `${from}>${to}:${kind}:${ptKey(exit)}`
}

function fromLine(l: ZoneLine): Edge {
  const extra = LINE_NOTES[`${l.from}>${l.to}`]
  return {
    id: edgeId(l.from, l.to, l.kind, l.exit) + `>${ptKey(l.arrive)}`,
    from: l.from,
    to: l.to,
    kind: l.kind,
    exit: l.exit,
    anywhere: false,
    arrive: l.arrive,
    sec: l.kind === 'door' ? 5 : 0,
    waitSec: 0,
    origin: 'peq',
    ...(l.mark ? { mark: l.mark } : {}),
    ...(extra ? noteFields(extra) : {}),
    sources: extra ? [PEQ_SOURCE, ...extra.sources] : [PEQ_SOURCE],
    mapConfirmed: l.mapConfirmed
  }
}

function noteFields(n: LineNote): Pick<Edge, 'note' | 'confidence' | 'action' | 'crossingSec' | 'dungeon'> {
  return {
    note: n.note,
    confidence: n.confidence,
    ...(n.action !== undefined ? { action: n.action } : {}),
    ...(n.crossingSec !== undefined ? { crossingSec: n.crossingSec } : {}),
    ...(n.dungeon === true ? { dungeon: true } : {})
  }
}

function fromSpecial(s: SpecialEdge): Edge {
  return {
    id: edgeId(s.from, s.to, s.kind, s.at),
    from: s.from,
    to: s.to,
    kind: s.kind,
    exit: s.at ?? null,
    anywhere: false,
    arrive: s.arrive ?? null,
    sec: s.sec,
    waitSec: s.waitSec ?? 0,
    origin: 'eql',
    ...(s.npc !== undefined ? { npc: s.npc } : {}),
    ...(s.say !== undefined ? { say: s.say } : {}),
    ...(s.note !== undefined ? { note: s.note } : {}),
    ...(s.requires !== undefined ? { requires: s.requires } : {}),
    ...(s.unconfirmed === true ? { unconfirmed: true } : {}),
    ...(s.landingNote !== undefined ? { landingNote: s.landingNote } : {}),
    sources: s.sources,
    confidence: s.confidence,
    mapConfirmed: false
  }
}

/** A cast from anywhere to `to`, landing at its safe point. */
function selfEdge(from: string, to: string, kind: 'gate' | 'origin' | 'selfport', sec: number): Edge {
  return {
    id: edgeId(from, to, kind, null),
    from,
    to,
    kind,
    exit: null,
    anywhere: true,
    arrive: safePoint(to),
    sec,
    waitSec: 0,
    origin: 'self',
    sources: SELF_TRAVEL_SOURCES,
    mapConfirmed: false
  }
}

/** The class ports the options turn on: every one the class gets in the current era (not the spellbook). */
export function classPorts(opts: Pick<TravelOptions, 'wizardPorts' | 'druidPorts'>, nowMs: number): string[] {
  const kunark = kunarkIsOut(nowMs)
  const wizard = opts.wizardPorts ? [...WIZARD_PORTS, ...(kunark ? WIZARD_KUNARK_PORTS : [])] : []
  const druid = opts.druidPorts ? [...DRUID_PORTS, ...(kunark ? DRUID_KUNARK_PORTS : [])] : []
  return [...new Set([...wizard, ...druid])]
}

function selfEdges(opts: TravelOptions, nowMs: number): Edge[] {
  const out: Edge[] = []
  const ports = classPorts(opts, nowMs)
  for (const z of ZONES) {
    if (opts.gate && opts.bind !== null && opts.bind !== z.short) out.push(selfEdge(z.short, opts.bind, 'gate', RITUAL_SEC))
    if (opts.origin && opts.home !== null && opts.home !== z.short) out.push(selfEdge(z.short, opts.home, 'origin', ORIGIN_SEC))
    for (const p of ports) if (p !== z.short) out.push(selfEdge(z.short, p, 'selfport', RITUAL_SEC))
  }
  return out
}

/** Every hand-authored edge: EQ Legends' own and the Kunark entrances from the 2026-12-01 patch. */
export const SPECIAL_EDGES: readonly SpecialEdge[] = [...EQL_EDGES, ...KUNARK_EDGES]

/** A generated line the patch made wrong: it touches a zone folded into another (Cabilis West). */
function retired(l: ZoneLine): boolean {
  return RETIRED_ZONES.has(l.from) || RETIRED_ZONES.has(l.to)
}

/** Every database line and hand-authored edge, before options (the data the integrity tests read). */
export function baseEdges(): Edge[] {
  const special = SPECIAL_EDGES.filter((s) => s.disabled !== true)
  const covered = new Set(special.map((s) => `${s.from}>${s.to}`))
  const lines = ZONE_LINES.lines.filter((l) => !retired(l) && !covered.has(`${l.from}>${l.to}`)).map(fromLine)
  return [...lines, ...special.map(fromSpecial)]
}

/**
 * The graph for these options: the base edges plus the self-only travel the user turned on. The
 * clock decides which class ports exist (Kunark ports only once Kunark is out).
 */
export function buildEdges(opts: TravelOptions, nowMs: number = Date.now()): Edge[] {
  return [...baseEdges(), ...selfEdges(opts, nowMs)]
}

const ENTRY = new Map<string, ZoneEntry>(ZONES.map((z) => [z.short, z]))

/** Is this a Kunark zone (zones.ts era)? Trips into or out of Kunark may use unconfirmed edges. */
export function isKunarkZone(short: string): boolean {
  return ENTRY.get(short)?.era === 'kunark'
}

/** The zone's display name, or the short itself. */
export function zoneName(short: string): string {
  return ENTRY.get(short)?.name ?? short
}

/**
 * Why a zone is closed in EQ Legends on the day `nowMs` falls on, or null when it is open. Kunark
 * is closed until KUNARK_DATE and open from that local day on (its entrances are already in the
 * graph, kunarkEdges.ts). The clock is passed in so both sides of launch day are testable.
 */
export function closedZone(short: string, nowMs: number = Date.now()): ClosedZone | null {
  const hub = CLOSED_HUBS[short]
  if (hub) return hub
  if (OPEN_IN_EQL.has(short)) return null
  const era = ENTRY.get(short)?.era
  if (era === 'velious') return VELIOUS_CLOSED
  if (era === 'kunark') return kunarkIsOut(nowMs) ? null : KUNARK_CLOSED
  return null
}

/** Where a route starting in `short` begins: the database's safe point, or EQ Legends' own. */
export function safePoint(short: string): Pt | null {
  if (UNKNOWN_SAFE_POINTS.has(short)) return null
  return SAFE_POINTS[short] ?? KUNARK_SAFE_POINTS[short] ?? ZONE_LINES.safe[short] ?? null
}
