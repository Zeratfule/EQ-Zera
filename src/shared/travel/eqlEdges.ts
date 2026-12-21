// travel/eqlEdges.ts - what EQ Legends changed about getting around, hand-authored.
//
// The generated graph (zoneLines.json) is the classic world as the ProjectEQ database draws it.
// EQ Legends added NPC translocators, kept two of the classic boats, opened new zones (New Sebilis
// Expedition, Lake Nerius, Nektropos) and has not opened others yet. Every edge here carries its
// sources and a confidence, and the Travel tab shows both on the step.
//
// RESEARCHED 2026-11-29 (scratchpad travel-research.json): eqlwiki.com's Translocators, Travel
// Guide, zone and patch-notes pages. Locations marked "map label" are the zone-line labels in the
// game's own map files (`<eqRoot>\maps\<zone>_1.txt`), read through the map transform
// (ns = -mapY, ew = -mapX). Two of them double as a check of that transform: the East Freeport
// translocator label sits at /loc (-16, -1036) and the wiki's Translocator Setikan page says
// (-25, -1032); the Butcherblock label at (1354, 3256) and the wiki's Fithop at (1350, 3264).
//
// NOT HERE, ON PURPOSE: player ports (another player's druid or wizard spell, Gather Party).

import type { Confidence, Pt, SpecialEdge, TravelSource } from './types'

const WIKI = 'https://eqlwiki.com/'
const src = (label: string, page?: string): TravelSource => (page === undefined ? { label } : { label, url: WIKI + page })

const TRANSLOCATORS = src('EQL wiki: Translocators', 'Translocators')
const MAP_LABEL = src('Zone-line label in the game map file')
const PATCH_0528 = src('EQL wiki: patch notes 2026-05-28', 'Patch_Notes#2026-05-28_-_Patch_Notes')

/** Seconds from hailing a translocator to zoning (the dialog and the cast). An estimate. */
export const TRANSLOCATOR_SEC = 15
/** What a translocator charges, as the step says it. */
export const TRANSLOCATOR_COST =
  'Free if you have never been above level 20, otherwise 1pp per level of your highest level (up to 50pp).'

/** A translocator hop: hail the gnome on `from`'s dock, pick the destination. */
function gnome(from: string, to: string, npc: string, extra: readonly TravelSource[] = []): SpecialEdge {
  const at = DOCKS[from]
  return {
    from,
    to,
    kind: 'npcport',
    npc,
    ...(at ? { at } : {}),
    ...landing(to),
    sec: TRANSLOCATOR_SEC,
    note: TRANSLOCATOR_COST,
    sources: [TRANSLOCATORS, ...extra],
    confidence: 'high'
  }
}

// The six translocators. Locations: the wiki NPC page where one exists, else the dock's map label.
const SETIKAN: Pt = [-25, -1032, -53]
const NARRIK: Pt = [264, -9202, 3]
/** Butcherblock's dock translocator (the Timorous Deep translocator lands here too, kunarkEdges.ts). */
export const FITHOP: Pt = [1350, 3264, 10]
/** South Qeynos dock, map label `to_Erud's_Crossing_or_Freeport_(boat_or_translocator)`. */
const SEDINA: Pt = [11, 221, -1]
/** Erud's Crossing dock, map label `to_Erudin_or_South_Qeynos_(boat_or_translocator)`. */
const JEMPAR: Pt = [-1773, 666, -1]
/** Erudin dock, map label `to_Erud's_Crossing_(translocator)`. */
const ENIELA: Pt = [107, -354, 22]

/** Each dock's translocator: where a translocator or a boat sets you down in that zone. */
const DOCKS: Readonly<Record<string, SpecialEdge['at']>> = {
  erudnext: ENIELA,
  erudsxing: JEMPAR,
  qeynos: SEDINA,
  freporte: SETIKAN,
  oot: NARRIK,
  butcher: FITHOP
}

/** `{ arrive }` at the destination's dock, when it has one. */
function landing(to: string): Pick<SpecialEdge, 'arrive'> {
  const dock = DOCKS[to]
  return dock ? { arrive: dock } : {}
}

const TRANSLOCATOR_EDGES: SpecialEdge[] = [
  gnome('erudnext', 'erudsxing', 'Translocator Eniela', [MAP_LABEL]),
  gnome('erudsxing', 'erudnext', 'Translocator Jempar', [MAP_LABEL]),
  gnome('erudsxing', 'qeynos', 'Translocator Jempar', [MAP_LABEL]),
  gnome('qeynos', 'erudsxing', 'Translocator Sedina', [MAP_LABEL]),
  gnome('qeynos', 'freporte', 'Translocator Sedina', [MAP_LABEL, PATCH_0528]),
  gnome('freporte', 'qeynos', 'Translocator Setikan', [src('EQL wiki: Translocator Setikan', 'Translocator_Setikan'), PATCH_0528]),
  gnome('freporte', 'oot', 'Translocator Setikan', [src('EQL wiki: Translocator Setikan', 'Translocator_Setikan')]),
  gnome('oot', 'freporte', 'Translocator Narrik', [src('EQL wiki: Translocator Narrik', 'Translocator_Narrik')]),
  gnome('oot', 'butcher', 'Translocator Narrik', [src('EQL wiki: Translocator Narrik', 'Translocator_Narrik')]),
  gnome('butcher', 'oot', 'Translocator Fithop', [src('EQL wiki: Translocator Fithop', 'Translocator_Fithop'), MAP_LABEL])
]

// ---- boats ----------------------------------------------------------------------------------
// Two classic routes still run (the wiki times them). Average wait = half the round trip; ride
// time per leg = the wiki's dock-to-dock time split across the legs. Kunark and Velious boats are
// out of era and absent; the Stonebrunt dock goes nowhere.

/** Qeynos - Erud's Crossing - Erudin: round trip about 17 minutes. */
const QEYNOS_BOAT_WAIT = 8.5 * 60
const QEYNOS_BOAT_LEG = 4 * 60
/** Freeport - Ocean of Tears - Butcherblock: round trip 32m53s; Butcherblock to Freeport 15m35s. */
const FREEPORT_BOAT_WAIT = 16.5 * 60
const FREEPORT_BOAT_LEG = 7.75 * 60

const QEYNOS_BOAT_SOURCES = [src('EQL wiki: Travel Guide (Qeynos-Erudin route)', 'Travel_Guide#Qeynos-Erudin_Route'), src("EQL wiki: Erud's Crossing", "Erud's_Crossing")]
const FREEPORT_BOAT_SOURCES = [src('EQL wiki: Travel Guide (Freeport-Butcherblock route)', 'Travel_Guide#Freeport-Butcherblock_Route'), src('EQL wiki: Ocean of Tears', 'Ocean_of_Tears')]

function boat(from: string, to: string, at: SpecialEdge['at'], qeynosLine: boolean): SpecialEdge {
  return {
    from,
    to,
    kind: 'boat',
    ...(at ? { at } : {}),
    ...landing(to),
    sec: qeynosLine ? QEYNOS_BOAT_LEG : FREEPORT_BOAT_LEG,
    waitSec: qeynosLine ? QEYNOS_BOAT_WAIT : FREEPORT_BOAT_WAIT,
    note: qeynosLine ? 'The boat runs a loop of about 17 minutes.' : 'The boat runs a loop of about 33 minutes.',
    sources: qeynosLine ? QEYNOS_BOAT_SOURCES : FREEPORT_BOAT_SOURCES,
    confidence: 'medium'
  }
}

/** Erudin's boat dock, map label `to_Erud's_Crossing_(ferry_to_ship)`. */
const ERUDIN_FERRY: Pt = [50, -336, 20]
/** East Freeport's dock (the translocator stands on it). */
const FREEPORT_DOCK = SETIKAN
/** Butcherblock's dock, map label `to_The_Ocean_of_Tears_(boat_or_translocator)`. */
const BUTCHER_DOCK: Pt = [1354, 3256, 9]

const BOAT_EDGES: SpecialEdge[] = [
  boat('qeynos', 'erudsxing', SEDINA, true),
  boat('erudsxing', 'qeynos', JEMPAR, true),
  boat('erudnext', 'erudsxing', ERUDIN_FERRY, true),
  boat('erudsxing', 'erudnext', JEMPAR, true),
  boat('freporte', 'oot', FREEPORT_DOCK, false),
  boat('oot', 'freporte', NARRIK, false),
  boat('oot', 'butcher', NARRIK, false),
  boat('butcher', 'oot', BUTCHER_DOCK, false)
]

// ---- one-way object ports -------------------------------------------------------------------

const OBJECT_PORTS: SpecialEdge[] = [
  {
    from: 'freporte',
    to: 'airplane',
    kind: 'door',
    // map label `portal_to_The_Plane_of_Sky_(click)`; the wiki says about (-425, -1200)
    at: [-419, -1205, -52],
    sec: 5,
    note: 'Click the glowing blue orb on the small rock island in the harbor. One way.',
    sources: [src('EQL wiki: Plane of Sky', 'Plane_of_Sky'), src('EQL wiki: Travel Guide (Sky and Hate)', 'Travel_Guide#Plane_of_Sky_and_Plane_of_Hate'), MAP_LABEL],
    confidence: 'high'
  },
  {
    from: 'oasis',
    to: 'hateplane',
    kind: 'door',
    // map label `to_The_Plane_of_Hate_(click)`
    at: [-379, 411, 131],
    sec: 5,
    note: 'Click the sword at the top of the tower on the spectre island in the lake. Spectres guard it. One way.',
    sources: [src('EQL wiki: Plane of Hate', 'Plane_of_Hate'), src('EQL wiki: Oasis of Marr', 'Oasis_of_Marr'), MAP_LABEL],
    confidence: 'high'
  }
]

// ---- EQ Legends' new zones ------------------------------------------------------------------

const NSE = [src('EQL wiki: New Sebilis Expedition', 'New_Sebilis_Expedition'), src('EQL wiki: Updated Zones', 'Updated_Zones'), MAP_LABEL]
const NERIUS = [src('EQL wiki: Lake Nerius', 'Lake_Nerius'), src('EQL wiki: Nektulos Forest', 'Nektulos_Forest'), MAP_LABEL]
const CASTLE = [
  src('EQL wiki: Nektropos Castle', 'Nektropos_Castle'),
  { label: 'EverQuest Legends: Nektropos Castle news', url: 'https://www.everquestlegends.com/news/eql-nektropos-castle' }
]
const UNDERCROFT = [src('EQL wiki: The Nektropos Undercroft', 'The_Nektropos_Undercroft'), src('EQL wiki: Nektropos Undercrofts', 'Nektropos_Undercrofts')]

// Both ends of each new connection, from the map labels (and the wiki where it gives a loc).
const NRO_DOOR: Pt = [2420, -796, 2]
const NSE_DOOR: Pt = [646, -144, -24]
const NEKTULOS_LINE: Pt = [-348, 1400, -27]
const NERIUS_LINE: Pt = [-386, -1328, -19]
const GATES: Pt = [2630, -875, -18]
const CASTLE_DOOR: Pt = [-80, -1, -11]
/** The wiki's cellar door loc. */
const CELLAR: Pt = [2435, -1155, -10]
const UNDER_DOOR: Pt = [-2, 4, 0]

/** The quest that unlocks the castle gates. */
export const CASTLE_QUEST = 'Hate, Betrayal, and Trust'
const CASTLE_REQUIRES = `the quest ${CASTLE_QUEST} (level 46 or higher)`

/**
 * Where you stand in a zone the database has no safe point for (EQ Legends' new zones): its
 * zone-line arrival point, so a route starting there measures its first run instead of guessing.
 */
export const SAFE_POINTS: Readonly<Record<string, Pt>> = {
  lakenerius: NERIUS_LINE,
  nektrunder: UNDER_DOOR,
  newsebexp: NSE_DOOR
}

const NEW_ZONE_EDGES: SpecialEdge[] = [
  {
    from: 'nro',
    to: 'newsebexp',
    kind: 'door',
    at: NRO_DOOR,
    arrive: NSE_DOOR,
    sec: 5,
    note: 'Click the door in the hillside near the shore, next to the tents and shipwrecks.',
    sources: NSE,
    confidence: 'high'
  },
  { from: 'newsebexp', to: 'nro', kind: 'door', at: NSE_DOOR, arrive: NRO_DOOR, sec: 5, sources: NSE, confidence: 'high' },
  { from: 'nektulos', to: 'lakenerius', kind: 'zoneline', at: NEKTULOS_LINE, arrive: NERIUS_LINE, sec: 0, sources: NERIUS, confidence: 'high' },
  { from: 'lakenerius', to: 'nektulos', kind: 'zoneline', at: NERIUS_LINE, arrive: NEKTULOS_LINE, sec: 0, sources: NERIUS, confidence: 'high' },
  {
    from: 'lakenerius',
    to: 'nektropos',
    kind: 'door',
    at: GATES,
    arrive: CASTLE_DOOR,
    sec: 5,
    note: 'Click the castle gates, north of Retainer Ozval at (201, -97).',
    requires: CASTLE_REQUIRES,
    sources: [...CASTLE, src(`EQL wiki: ${CASTLE_QUEST}`, 'Hate,_Betrayal,_and_Trust'), MAP_LABEL],
    confidence: 'high'
  },
  { from: 'nektropos', to: 'lakenerius', kind: 'door', at: CASTLE_DOOR, arrive: GATES, sec: 5, sources: [...CASTLE, MAP_LABEL], confidence: 'high' },
  {
    from: 'lakenerius',
    to: 'nektrunder',
    kind: 'door',
    at: CELLAR,
    arrive: UNDER_DOOR,
    sec: 5,
    note: 'Take the short tunnel through the hills at (1620, -930) into the walled yard, then click the cellar door on the castle wall.',
    sources: UNDERCROFT,
    confidence: 'high'
  },
  { from: 'nektrunder', to: 'lakenerius', kind: 'door', at: UNDER_DOOR, arrive: CELLAR, sec: 5, sources: [...UNDERCROFT, MAP_LABEL], confidence: 'high' },
  // The castle is the castle whichever door you use: the quest that opens the gates opens this too.
  {
    from: 'nektrunder',
    to: 'nektropos',
    kind: 'door',
    sec: 5,
    note: 'One way, from the Undercrofts into the castle.',
    requires: CASTLE_REQUIRES,
    sources: CASTLE,
    confidence: 'medium'
  }
]

/**
 * Notes for GENERATED zone lines EQ Legends players describe differently, keyed `from>to`. The
 * line itself stays the database's; the note is what the step says beside it.
 */
export interface LineNote {
  note: string
  sources: readonly TravelSource[]
  confidence: Confidence
  /** The instruction itself, when "run to the zone line" would be wrong (a portal, a fall). */
  action?: string
  /**
   * Seconds to cross the zone to this line when the line has no location. Without it a vouched
   * line with no location would be priced at the zone's span, and The Hole's span is its tiny
   * entrance cluster: a level 30-55 dungeon crossed in 17 seconds.
   */
  crossingSec?: number
  /** The way runs through a dungeon: the step warns with the zone's mob levels. */
  dungeon?: boolean
}

/** Fighting through a dungeon to a portal deep inside it. A pessimistic estimate, on purpose. */
export const DUNGEON_CROSSING_SEC = 8 * 60

const HOLE = [src('EQL wiki: The Hole', 'The_Hole'), src('EQL wiki: Updated Zones', 'Updated_Zones')]

export const LINE_NOTES: Readonly<Record<string, LineNote>> = {
  'tox>kerraridge': {
    note: 'Swim west across the channel from the dock on the west coast.',
    sources: [src('EQL wiki: Kerra Island', 'Kerra_Island'), src('EQL wiki: Toxxulia Forest', 'Toxxulia_Forest')],
    confidence: 'high'
  },
  'hole>neriakc': {
    note: 'You arrive on top of the cleric guild.',
    action: 'Click the portal to Neriak - Third Gate deep in The Hole.',
    crossingSec: DUNGEON_CROSSING_SEC,
    dungeon: true,
    sources: HOLE,
    confidence: 'medium'
  },
  'hole>erudnint': {
    note: 'The portal has no location on file.',
    action: 'Click the portal to Erudin Palace deep in The Hole.',
    crossingSec: DUNGEON_CROSSING_SEC,
    dungeon: true,
    sources: HOLE,
    confidence: 'medium'
  },
  'airplane>freporte': {
    note: 'You fall into the East Freeport harbor.',
    action: 'Jump off the edge of an island.',
    crossingSec: 60,
    sources: [src('EQL wiki: Plane of Sky', 'Plane_of_Sky')],
    confidence: 'high'
  }
}

/** Every hand-authored connection. */
export const EQL_EDGES: readonly SpecialEdge[] = [...TRANSLOCATOR_EDGES, ...BOAT_EDGES, ...OBJECT_PORTS, ...NEW_ZONE_EDGES]

// ---- closed zones ---------------------------------------------------------------------------

const ZONES_PAGE = src('EQL wiki: Zones', 'Zones')

/** Why a zone is not open in EQ Legends, and whether the user may route through it anyway. */
export interface ClosedZone {
  reason: string
  /** The Kunark toggle opens it (Rulers of Kunark, 2026-12-08). */
  kunark: boolean
  sources: readonly TravelSource[]
}

const HUB: ClosedZone = { reason: 'Not part of EQ Legends.', kunark: false, sources: [ZONES_PAGE] }

/**
 * Chardok: The Halls of Betrayal. The 2026-12-01 client lists it (ZoneNames 277) but with the
 * switched-off flags every closed Velious zone carries, while every Kunark zone carries the open
 * ones; so it stays closed on Kunark's launch day too. An inference from the flags, said plainly.
 */
const NOT_ENABLED: ClosedZone = {
  reason: 'The game files list it, but switched off like the closed Velious zones.',
  kunark: false,
  sources: [{ label: 'EQL client ZoneNames, 2026-12-01 patch' }]
}

/** Zones EQ Legends does not have open whatever the date: Luclin and Planes of Power hubs, and chardokb. */
export const CLOSED_HUBS: Readonly<Record<string, ClosedZone>> = {
  poknowledge: HUB,
  guildlobby: HUB,
  nexus: HUB,
  bazaar: HUB,
  barter: HUB,
  chardokb: NOT_ENABLED
}

/** Said on every Kunark destination before launch day. */
export const KUNARK_OPENS = 'Kunark opens on Dec 8, 2026, with Rulers of Kunark.'

/**
 * Kunark zones before launch day. The entrances are in the graph already (kunarkEdges.ts, from
 * the 2026-12-01 patch's maps); graph.ts `closedZone` answers this until KUNARK_DATE and nothing
 * after it, so the routes open by themselves.
 */
export const KUNARK_CLOSED: ClosedZone = {
  reason: KUNARK_OPENS,
  kunark: true,
  sources: [ZONES_PAGE, { label: 'EverQuest Legends: Rulers of Kunark announcement' }]
}

/**
 * Zones zones.ts tags Velious that EQ Legends has open anyway. The Warrens and Stonebrunt arrived
 * in the January 2001 patch (hence the tag, which the Exaltation planner's era logic reads and
 * must keep), but EQ Legends' wiki lists both as open: the Warrens from Paineel is the only way
 * into Stonebrunt. Overridden here, in travel only, rather than by changing the era tag.
 */
export const OPEN_IN_EQL: ReadonlySet<string> = new Set(['warrens', 'stonebrunt'])

/** Velious zones: not open. */
export const VELIOUS_CLOSED: ClosedZone = { reason: 'A Velious zone. Velious is not open in EQ Legends.', kunark: false, sources: [ZONES_PAGE] }

// ---- self-only travel -----------------------------------------------------------------------

/** Rituals cast in 20 seconds (Travel Guide, Ritual Casting). Gate and self ports use it. */
export const RITUAL_SEC = 20
/** Origin: every character's self-only port home. The cast time is not published; an estimate. */
export const ORIGIN_SEC = 10
export const ORIGIN_COOLDOWN_MIN = 18

export const SELF_TRAVEL_SOURCES: readonly TravelSource[] = [
  src('EQL wiki: Skill Origin', 'Skill_Origin'),
  src('EQL wiki: Travel Guide (Ritual Casting)', 'Travel_Guide#Ritual_Casting'),
  src('EQL wiki: Travel Guide (Teleportation Spell Lists)', 'Travel_Guide#Teleportation_Spell_Lists')
]

// The port lists are every destination the class gets in the era, not the player's spellbook
// (travel never reads the spellbook export). tests/travelGraph.test.mts checks them against the
// committed spells.json both ways, so a list cannot drift from the spell data.

/**
 * Classic wizard self-port destinations open in EQ Legends (Alter Plane needs reagents, so Sky and
 * Hate are left out). Stonebrunt Gate is a Velious-tagged spell for a zone EQ Legends has open.
 */
export const WIZARD_PORTS: readonly string[] = ['gfaydark', 'northkarana', 'tox', 'cazicthule', 'nektulos', 'nro', 'commons', 'qey2hh1', 'stonebrunt']
/** Kunark wizard port destinations (Combine Gate / Combine Portal): edges only once Kunark is out. */
export const WIZARD_KUNARK_PORTS: readonly string[] = ['dreadlands']
/** Kunark druid port destinations (Ring of the Combines / Circle of the Combines): edges only once Kunark is out. */
export const DRUID_KUNARK_PORTS: readonly string[] = ['dreadlands']
/** Classic druid self-port destinations. */
export const DRUID_PORTS: readonly string[] = [
  'butcher',
  'northkarana',
  'tox',
  'commons',
  'qrg',
  'feerrott',
  'lavastorm',
  'sro',
  'steamfont',
  'misty',
  'stonebrunt'
]

/** When this file's research was done, for the source note. */
export const EQL_RESEARCHED = '2026-11-29'
