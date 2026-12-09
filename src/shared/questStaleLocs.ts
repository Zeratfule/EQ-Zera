// questStaleLocs.ts — the zones Rulers of Kunark REBUILT, so a wiki /loc written for them is from
// before the rebuild (2026-12-08).
//
// The client patch of 2026-12-01 joined East and West Cabilis into one new city and turned Firiona
// Vie into Tomar's Terrorfields (src/shared/zones.ts has the evidence for both). The quest pages and
// the NPC pages were written against the OLD geometry, so a coordinate in either zone can point at
// a wall, the water, or nothing. The numbers are still what the wiki says, so they are shown, but
// marked: the chip is de-emphasised, its hover says why, and a jump opens the zone WITHOUT a target
// marker. A quest that STARTS there carries the note on its page too.
//
// Keyed by the map stem, so every spelling the zone table folds (East Cabilis, Cabilis West,
// Firiona Vie, Tomar's Terrorfields, the retired `cabwest` stem) lands on the same answer.

import type { QuestLocations } from './questLocations'
import type { QuestEntry } from './questTypes'
import { currentStem, zoneShortName } from './zones'

/** Rebuilt zone stem -> the one sentence a player reads. No em dashes: this is copy. */
const REBUILT: ReadonlyMap<string, string> = new Map([
  ['cabeast', 'Cabilis was rebuilt in Rulers of Kunark; this /loc is from before the rebuild.'],
  ['firiona', "Firiona Vie was rebuilt as Tomar's Terrorfields in Rulers of Kunark; this /loc is from before the rebuild."]
])

/** The note for a /loc in this zone (a stem or any spelling of its name), or null when it is not rebuilt. */
export function staleLocNote(zone: string | undefined | null): string | null {
  if (zone === undefined || zone === null || zone === '') return null
  const stem = currentStem(zoneShortName(zone) ?? zone)
  return REBUILT.get(stem) ?? null
}

/** A place a quest page draws: its zone (stem and/or words) and, when stated, a point. */
export interface PlacedLoc {
  zone?: string
  zoneName?: string
  loc?: unknown
}

/**
 * The note for a drawn place when it is a POINT in a rebuilt zone, else null (a bare zone is still
 * right). A point whose zone the words never stated is read as the quest's START zone, the zone a
 * walkthrough's bare /loc is written in.
 */
export function staleLocNoteFor(p: PlacedLoc, startZone?: string): string | null {
  if (p.loc === undefined) return null
  const zone = p.zone ?? p.zoneName ?? startZone
  return staleLocNote(zone)
}

/** Whether a drawn place is a POINT in a rebuilt zone. */
export function isStaleLoc(p: PlacedLoc, startZone?: string): boolean {
  return staleLocNoteFor(p, startZone) !== null
}

/** Every place a quest page draws, as one list: its steps', NPCs', item droppers' and ground spawns' chips. */
export function questPagePlaces(locs: QuestLocations): PlacedLoc[] {
  const out: PlacedLoc[] = []
  for (const step of locs.steps) out.push(...step)
  for (const n of locs.npcs) out.push(...n.chips)
  for (const i of locs.items) out.push(...i.chips)
  for (const g of locs.groundSpawns) out.push(g.chip)
  return out
}

/**
 * The page-level note: a quest that STARTS in a rebuilt zone has its /locs from before the rebuild,
 * and so does any page that draws a point in one. Null when nothing on the page is stale.
 */
export function questStaleLocNote(quest: Pick<QuestEntry, 'startZone'>, places: Iterable<PlacedLoc> = []): string | null {
  // No /loc on the page sits in a rebuilt zone: nothing to warn about, even when the quest starts
  // in one (a page written after the rebuild, with no /locs at all, must not carry the note).
  let anyStale = false
  for (const p of places) if (isStaleLoc(p, quest.startZone)) { anyStale = true; break }
  if (!anyStale) return null
  const start = staleLocNote(quest.startZone)
  if (start !== null) return start.replace('this /loc is', 'the /locs on this page are')
  return 'Some /locs on this page are in a zone Rulers of Kunark rebuilt; those are from before the rebuild.'
}
