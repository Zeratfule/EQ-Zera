// travel/kunarkEdges.ts - how EQ Legends' Rulers of Kunark (2026-12-08) is reached, hand-authored
// from the 2026-12-01 client patch, which shipped the Kunark zone files and maps a week early.
//
// SOURCE: the zone-line labels in the patched game maps (`<eqRoot>\maps\<zone>_1.txt`, dated
// 2026-12-01), read READ ONLY and through the same transform as eqlEdges.ts (/loc ns = -mapY,
// ew = -mapX). Every edge cites the map it came from; an edge no map draws but the patch implies
// is marked UNCONFIRMED (low confidence, a step note that says so) and the router uses it only for
// a trip into or out of Kunark, or when nothing else gets there (route.ts).
//
// GATED BY DATE, NOT BY THIS FILE: every edge here leads into a Kunark zone or starts in one, and
// graph.ts `closedZone` keeps the Kunark zones closed until KUNARK_DATE (shared/kunarkLaunch.ts).
// So the routes are data-ready now and open by themselves on launch day.
//
// WHAT THE PATCH SAYS (datamine 2026-12-01):
//   * Timorous Deep has a hub of twelve city zone lines (around /loc -12250, 4370) plus two
//     translocators, one to Butcherblock or Field of Bone and one to the Oasis of Marr or Field of
//     Bone. Field of Bone has a translocator back. The CITY maps were not in the patch, so the hub
//     lines are one way here.
//   * Cabilis is one city (`cabeast`, new geometry): Warsliks Woods, Field of Bone and the Swamp of
//     No Hope all say `to_Cabilis`. Cabilis West's generated lines are retired (RETIRED_ZONES).
//   * Veeshan's Peak has a line to East Freeport; the Lake of Ill Omen leads to Veksar.
//
// This module is PURE: no Node, no Electron, no renderer.

import { MERGED_STEMS } from '../zones'
import { kunarkIsOut } from '../kunarkLaunch'
import { TRANSLOCATOR_SEC } from './eqlEdges'
import type { Pt, SpecialEdge, TravelSource } from './types'

/** The patched client's own map labels: the source of every located edge here. */
export const CLIENT_MAP_1201: TravelSource = { label: 'EQL client map, 2026-12-01 patch' }
/** The launch-eve client maps (dated 2026-12-07): the first to draw the ways IN to Kunark. */
export const CLIENT_MAP_1207: TravelSource = { label: 'EQL client map, 2026-12-07 patch' }
/** A player in the live game on launch day, Dec 8 2026: Oasis and Butcherblock docks have translocators to Kunark. */
const LAUNCH_REPORT: TravelSource = { label: 'Player report, Kunark launch day (2026-12-08)' }
/** A label from the older Brewall map pack the game also ships (not updated by the patch). */
const BREWALL_LABEL: TravelSource = { label: 'Zone-line label in the Brewall map pack (older than the 2026-12-01 patch)' }
/**
 * The news post, at the address the app's own patch-notes fetcher reads it from: the site's news
 * index lists `pageName: "eql-kunark-producers-letter"` (tests/fixtures/patch-notes/news/index.html)
 * and `articleUrl` (shared/patchNotes.ts) builds `/news/<pageName>`, which is how the committed
 * article fixture beside it was fetched.
 */
const PRODUCERS_LETTER: TravelSource = {
  label: "EverQuest Legends: Producer's Letter: Rulers of Kunark (Cabilis East and West joined as one city)",
  url: 'https://www.everquestlegends.com/news/eql-kunark-producers-letter'
}

/**
 * Zones the patch folded into another: their generated lines are dropped (graph.ts).
 *
 * TO RESTORE CABILIS WEST AS ITS OWN ZONE (if the live game turns out to keep zone 82 separate,
 * e.g. logs print "You have entered Cabilis West." AND the place is not the unified city):
 *   1. zones.ts: move `Cabilis West` / `West Cabilis` off the `cabeast` aliases back onto a
 *      `{ short: 'cabwest', name: 'Cabilis West', aliases: ['West Cabilis'], era: 'kunark' }` row.
 *   2. zones.ts: delete `cabwest` from MERGED_STEMS (this set is its keys, so the generated
 *      lines come back from zoneLines.json, and a stored travel pick stops reading as Cabilis).
 *      Here: retarget `lakeofillomen>cabeast` / `cabeast>lakeofillomen` (and the Warsliks pair, if
 *      Warsliks' map says Cabilis West again) to `cabwest`.
 *   3. tests: zonesKunark.test.mts's Cabilis West cases and zoneLoot.test.mts's option count (+1).
 * Until then the alias keeps that log line resolving, to the one city.
 */
export const RETIRED_ZONES: ReadonlySet<string> = new Set(Object.keys(MERGED_STEMS))

// ---- the patched maps' points, in /loc order ------------------------------------------------

/** Timorous Deep's translocator for Butcherblock or Field of Bone. */
const TIMOROUS_BB_PORT: Pt = [-4543, -3257, 16]
/** Timorous Deep's translocator for the Oasis of Marr or Field of Bone. */
const TIMOROUS_OASIS_PORT: Pt = [5853, 3631, -1]
/** Butcherblock's Kunark translocator, `to_Timorous_Deep_(translocator)` on the 12-07 map: its own
 *  NPC on the dock, south of the Ocean of Tears one (FITHOP). */
const BUTCHER_KUNARK_PORT: Pt = [852, 3179, 8]
/** The Oasis of Marr's Kunark translocator, `to_Timorous_Deep_(translocator)` on the 12-07 map. */
const OASIS_KUNARK_PORT: Pt = [883, -833, -4]
/** Field of Bone's translocator to Timorous Deep. */
const FOB_PORT: Pt = [2271, 1746, -153]
const VEKSAR_LINE: Pt = [-640, -1, -31]
/** The Lake of Ill Omen's `to_Veksar` (Brewall pack). */
const LAKE_TO_VEKSAR: Pt = [-380, -49, 0]
/** The Lake of Ill Omen's `to_Cabilis_West` (Brewall pack): the gate is Cabilis's now. */
const LAKE_TO_CABILIS: Pt = [6415, -6700, 35]
const WARSLIKS_TO_CABILIS: Pt = [-2321, -1017, 262]
const FOB_TO_CABILIS: Pt = [-2633, 3592, 3]
const SWAMP_TO_CABILIS: Pt = [3040, 3137, -1]

/**
 * Where a route starting in a new zone begins (it has no database safe point). Veksar's is its
 * one zone line, the only place the patch locates in the zone: so a trip that STARTS in Veksar
 * prices its first run at 0 (you are standing on the line). Optimistic by design, and harmless,
 * since that line is the only way out.
 */
export const KUNARK_SAFE_POINTS: Readonly<Record<string, Pt>> = { veksar: VEKSAR_LINE }

/**
 * Zones whose database safe point the patch made wrong: Cabilis's [1362, -417] is a spot in the
 * OLD East Cabilis, and the city was rebuilt (new `cabeast.eqg`). graph.ts `safePoint` answers
 * null for these, so a run from there is priced as a guess instead of measured from a stale spot.
 */
export const UNKNOWN_SAFE_POINTS: ReadonlySet<string> = new Set(['cabeast'])

// ---- the Timorous Deep hub ------------------------------------------------------------------

const HUB_NOTE =
  'One of the twelve city zone lines at the Timorous Deep hub. One way: the city maps show no line back. Not yet confirmed in the live game.'

/** [city, /loc of its line in Timorous Deep] from `timorous_1.txt`. */
const HUB_LINES: readonly (readonly [string, Pt])[] = [
  ['cabeast', [-12322, 4425, -283]],
  ['freporte', [-12317, 4369, -283]],
  ['halas', [-12321, 4325, -278]],
  ['felwithea', [-12296, 4302, -283]],
  ['gfaydark', [-12250, 4302, -283]],
  ['neriakb', [-12204, 4301, -283]],
  ['erudnext', [-12189, 4330, -283]],
  ['oggok', [-12190, 4373, -283]],
  ['grobb', [-12193, 4415, -283]],
  ['rivervale', [-12220, 4436, -283]],
  ['akanon', [-12257, 4437, -283]],
  ['kaladima', [-12299, 4439, -283]]
]

const HUB_EDGES: SpecialEdge[] = HUB_LINES.map(([to, at]) => ({
  from: 'timorous',
  to,
  kind: 'zoneline',
  at,
  sec: 0,
  note: HUB_NOTE,
  sources: [CLIENT_MAP_1201],
  // Drawn on the map but not yet walked in the live game. Unconfirmed keeps a classic trip (e.g.
  // Butcherblock to Halas) from detouring through Kunark on a line nobody has used (route.ts);
  // a trip into or out of Kunark may still take one, labelled "likely".
  confidence: 'medium',
  unconfirmed: true
}))

// ---- translocators --------------------------------------------------------------------------

const PORT_NOTE = 'From the patched game map. The translocator has no name or price on file yet.'
/** The note on an unconfirmed step; its confidence chip (low) already reads "unconfirmed". */
export const UNCONFIRMED_NOTE =
  'No game map shows this translocator yet. The Timorous Deep translocator offers the trip the other way, so one is expected here.'

/** The step note on the two ways in. */
export const KUNARK_DOCK_NOTE = 'The translocator to Kunark on the dock. It sets you down in Timorous Deep.'

/** Said when a route goes on from the assumed Timorous Deep landing. */
export const TIMOROUS_LANDING_NOTE =
  'Unconfirmed landing: which Timorous Deep translocator this sets you beside is not on file. The next step assumes the Butcherblock one.'

/** A translocator hop: `ends` is [where the NPC stands, where you land], either unknown. */
function port(from: string, to: string, ends: readonly [Pt | undefined, Pt | undefined], inferred = false): SpecialEdge {
  const [at, arrive] = ends
  return {
    from,
    to,
    kind: 'npcport',
    ...(at ? { at } : {}),
    ...(arrive ? { arrive } : {}),
    sec: TRANSLOCATOR_SEC,
    note: inferred ? UNCONFIRMED_NOTE : PORT_NOTE,
    sources: [CLIENT_MAP_1201],
    confidence: inferred ? 'low' : 'medium',
    ...(inferred ? { unconfirmed: true } : {})
  }
}

/** The way in to Kunark from a dock: hail the translocator, land beside its Timorous Deep twin. */
function dockPort(from: string, at: Pt, arrive: Pt): SpecialEdge {
  return {
    from,
    to: 'timorous',
    kind: 'npcport',
    at,
    arrive,
    sec: TRANSLOCATOR_SEC,
    note: KUNARK_DOCK_NOTE,
    sources: [CLIENT_MAP_1207, LAUNCH_REPORT],
    confidence: 'high'
  }
}

const PORT_EDGES: SpecialEdge[] = [
  // Which Timorous translocator you land beside is not on file; the Butcherblock one is assumed,
  // and a route that goes on from there says so (landingNote). Pinning a spot also keeps the next
  // run measured instead of priced at the zone's span; route.ts forbids revisiting a zone, so a
  // Timorous > Field of Bone > Timorous bounce is impossible either way.
  { ...port('fieldofbone', 'timorous', [FOB_PORT, TIMOROUS_BB_PORT]), landingNote: TIMOROUS_LANDING_NOTE },
  port('timorous', 'fieldofbone', [TIMOROUS_BB_PORT, FOB_PORT]),
  port('timorous', 'fieldofbone', [TIMOROUS_OASIS_PORT, FOB_PORT]),
  port('timorous', 'butcher', [TIMOROUS_BB_PORT, BUTCHER_KUNARK_PORT]),
  port('timorous', 'oasis', [TIMOROUS_OASIS_PORT, OASIS_KUNARK_PORT]),
  // the ways IN from Faydwer and Antonica: drawn on the 12-07 maps and used in the live game
  dockPort('butcher', BUTCHER_KUNARK_PORT, TIMOROUS_BB_PORT),
  dockPort('oasis', OASIS_KUNARK_PORT, TIMOROUS_OASIS_PORT)
]

// ---- zone lines -----------------------------------------------------------------------------

const CABILIS_NOTE = 'Cabilis is one city now. Its map in the game files predates that, so this gate has no location on file.'

const LINE_EDGES: SpecialEdge[] = [
  {
    from: 'veeshan',
    to: 'freporte',
    kind: 'zoneline',
    at: [1342, -129, 439],
    sec: 0,
    note: 'One way: the East Freeport map shows no line back.',
    sources: [CLIENT_MAP_1201],
    confidence: 'high'
  },
  { from: 'lakeofillomen', to: 'veksar', kind: 'zoneline', at: LAKE_TO_VEKSAR, arrive: VEKSAR_LINE, sec: 0, sources: [CLIENT_MAP_1201, BREWALL_LABEL], confidence: 'medium' },
  { from: 'veksar', to: 'lakeofillomen', kind: 'zoneline', at: VEKSAR_LINE, arrive: LAKE_TO_VEKSAR, sec: 0, sources: [CLIENT_MAP_1201], confidence: 'high' },
  // unified Cabilis: the patched neighbours say `to_Cabilis`
  { from: 'warslikswood', to: 'cabeast', kind: 'zoneline', at: WARSLIKS_TO_CABILIS, sec: 0, sources: [CLIENT_MAP_1201, PRODUCERS_LETTER], confidence: 'high' },
  { from: 'fieldofbone', to: 'cabeast', kind: 'zoneline', at: FOB_TO_CABILIS, sec: 0, sources: [CLIENT_MAP_1201], confidence: 'high' },
  { from: 'swampofnohope', to: 'cabeast', kind: 'zoneline', at: SWAMP_TO_CABILIS, sec: 0, sources: [CLIENT_MAP_1201], confidence: 'high' },
  {
    from: 'lakeofillomen',
    to: 'cabeast',
    kind: 'zoneline',
    at: LAKE_TO_CABILIS,
    sec: 0,
    note: 'The lake map still calls this the line to Cabilis West, which is part of Cabilis now.',
    sources: [BREWALL_LABEL, PRODUCERS_LETTER],
    confidence: 'medium'
  },
  // the ways out of the rebuilt city. The database's Cabilis exits (e.g. to Field of Bone at
  // 1175, -620) are spots in the OLD East Cabilis; these replace them (a hand pair replaces the
  // database's lines, graph.ts) with no location until a patched Cabilis map ships.
  { from: 'cabeast', to: 'fieldofbone', kind: 'zoneline', arrive: FOB_TO_CABILIS, sec: 0, note: CABILIS_NOTE, sources: [CLIENT_MAP_1201], confidence: 'medium' },
  { from: 'cabeast', to: 'swampofnohope', kind: 'zoneline', arrive: SWAMP_TO_CABILIS, sec: 0, note: CABILIS_NOTE, sources: [CLIENT_MAP_1201], confidence: 'medium' },
  { from: 'cabeast', to: 'warslikswood', kind: 'zoneline', arrive: WARSLIKS_TO_CABILIS, sec: 0, note: CABILIS_NOTE, sources: [CLIENT_MAP_1201, PRODUCERS_LETTER], confidence: 'medium' },
  { from: 'cabeast', to: 'lakeofillomen', kind: 'zoneline', arrive: LAKE_TO_CABILIS, sec: 0, note: CABILIS_NOTE, sources: [BREWALL_LABEL, PRODUCERS_LETTER], confidence: 'medium' }
]

/** Every Kunark connection from the 2026-12-01 patch. */
export const KUNARK_EDGES: readonly SpecialEdge[] = [...HUB_EDGES, ...PORT_EDGES, ...LINE_EDGES]

// ---- the Kunark toggle's caption ------------------------------------------------------------

export const KUNARK_TOGGLE_BEFORE =
  'Opens on Dec 8, 2026 (Rulers of Kunark). Routes there come from the game maps in the Dec 1 patch and may change at launch.'
export const KUNARK_TOGGLE_AFTER = 'Kunark is open. Routes there come from the game maps in the Dec 1 patch and may have changed at launch.'

/** The caption under the Kunark toggle on the day `nowMs` falls on. */
export function kunarkToggleText(nowMs: number): string {
  return kunarkIsOut(nowMs) ? KUNARK_TOGGLE_AFTER : KUNARK_TOGGLE_BEFORE
}
