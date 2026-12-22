// questEra.ts — which expansion a catalog quest belongs to (EQ Zera, 1.31.19).
//
// Two witnesses, in strength order, and nothing guessed past them (law 1):
//   1. The quest page's OWN era claim, `QuestEntry.eraTag` (its `{{Kunark Era}}` banner or era
//      category), read through the item corpus's `TAG_ERA` table (`eraFromTag`), so "Epics",
//      "Temple" and "Paineel" mean what they mean everywhere else in the app.
//   2. Else the start zone's expansion (`zoneEra`), the zone table the planner already trusts.
// `null` when neither says: the Completed view files those under "Unknown" rather than calling
// them Classic.

import type { QuestEntry } from './questTypes'
import { type Era, eraFromTag, zoneEra } from './planner/era'

export function questEra(q: Pick<QuestEntry, 'eraTag' | 'startZone'>): Era | null {
  const tagged = q.eraTag ? eraFromTag(q.eraTag) : null
  if (tagged) return tagged
  return q.startZone ? zoneEra(q.startZone) : null
}
