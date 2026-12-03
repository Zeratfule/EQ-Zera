// travel/types.ts - the shapes of the Travel tab's zone graph (EQ Zera).
//
// Two kinds of fact feed the graph and they have different authorities:
//
//   1. ZONE LINES AND ZONING DOORS, generated from the open-source ProjectEQ database's
//      `zone_points` and `doors` tables by `scripts/gen-travel-graph.mts` into
//      `zoneLines.json`, cross-checked against the zone-line labels the game's own map files
//      carry (`to_Qeynos_Hills`). Classic and Kunark geometry: EQ Legends is that world.
//   2. EVERYTHING EQ LEGENDS CHANGED OR ADDED - NPC porters, boats, EQL-new zone entrances -
//      hand-authored in `eqlEdges.ts`, every edge with its sources and a confidence.
//
// Player ports (druid and wizard spells, another player's help) are NOT in the graph at all.
// Self-only travel (Gate) is an option the user turns on, off by default.
//
// This module is PURE: no Node, no Electron, no renderer.

import type { ZoneShort } from '../maps'

/**
 * A point in EQ's own `/loc` order: north-south (the game's Y), east-west (the game's X), then
 * elevation. `null` on an axis means the source does not pin it: a zone line that spans a whole
 * edge of the zone is a LINE, and the database writes the free axis as 999999.
 */
export type Pt = readonly [ns: number | null, ew: number | null, z: number | null]

/** A generated zone line or zoning door: one directed exit from `from` that lands in `to`. */
export interface ZoneLine {
  from: ZoneShort
  to: ZoneShort
  kind: 'zoneline' | 'door'
  /** Where the exit is in `from`, or null when no source places it. */
  exit: Pt | null
  /** Where you land in `to`, or null when unknown. */
  arrive: Pt | null
  /**
   * A point ON the line for the map marker, when `exit` leaves an axis free (a line along a whole
   * zone edge): the map label for it, or the line's crossing nearest the zone's safe point.
   */
  mark?: Pt
  /** Who placed `exit`: the database, the map file's zone-line label, or nobody. */
  exitFrom: 'peq' | 'map' | 'none'
  /** True when the map file of `from` labels a line to `to` (an independent check). */
  mapConfirmed: boolean
}

/** The generated file, `zoneLines.json`. */
export interface ZoneLineData {
  /** Where the data came from, said plainly, for the source note. */
  source: string
  /** The PEQ expansion number the rows were filtered to (1 = The Ruins of Kunark). */
  expansion: number
  /** Each zone's safe point (where the database puts you with no other information). */
  safe: Record<string, Pt>
  /** A typical distance (game units) between two places in a zone, for crossings we cannot measure. */
  span: Record<string, number>
  lines: ZoneLine[]
}

/** How sure a hand-authored edge is. */
export type Confidence = 'high' | 'medium' | 'low'

/** A cited source for a hand-authored edge. */
export interface TravelSource {
  label: string
  url?: string
}

/** A hand-authored EQ Legends connection: an NPC port, a boat, or an entrance the database lacks. */
export interface SpecialEdge {
  from: ZoneShort
  to: ZoneShort
  kind: 'npcport' | 'boat' | 'zoneline' | 'door'
  /** Where to go in `from`: the NPC, the dock, the entrance. */
  at?: Pt
  /** Where you land in `to`, when known. */
  arrive?: Pt
  /** The NPC to talk to, for an NPC port. */
  npc?: string
  /** What to say to the NPC, verbatim, when there is a phrase. */
  say?: string
  /** Seconds from the request to the zone-in: the NPC's cast, or the ride itself. */
  sec: number
  /** Average seconds spent waiting before `sec` starts (a boat's wait at the dock). */
  waitSec?: number
  /** One plain sentence for the step, e.g. what it costs or a caveat. */
  note?: string
  /** What you need before it works (a quest that unlocks a door). Skipped unless the user allows it. */
  requires?: string
  sources: readonly TravelSource[]
  confidence: Confidence
  /** Set when the connection is known but not working in EQ Legends today (a boat that does not run). */
  disabled?: boolean
  /**
   * Set when no source shows the connection, only something that implies it (kunarkEdges.ts's ways
   * into Timorous Deep). The router uses it only for a trip that starts or ends in Kunark, or when
   * nothing else gets there, so a guess never reroutes a trip that worked without it.
   */
  unconfirmed?: boolean
  /**
   * Said on the step when `arrive` is an ASSUMPTION and the route goes on from it (the next run
   * is measured from there): e.g. which of two Timorous Deep translocators a port lands you at.
   */
  landingNote?: string
}
