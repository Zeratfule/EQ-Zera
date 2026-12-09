// openTravel.ts — open the Travel tab on a destination from another tab (quest guide wave).
//
// The Travel tab reads its picks from its own remembered field (`eq.travel.route`, useTravel.ts),
// so opening it on a zone is that write and a tab switch: the Quests tab's epic rows open the Epics
// tab on a class the same way. From is written as null, which the tab reads as "follow the zone the
// log last put me in" — a quest's "Route from where you are" means exactly that, whatever From the
// player last picked by hand.

import { knownZone } from '../../../../shared/travel/options'
import { writeRemembered } from '../gear/useAreaMemory'

/** Whether the Travel tab can route to this zone stem (the travel graph's zones, merged stems folded). */
export function travelZone(stem: string | undefined | null): string | null {
  return stem == null ? null : knownZone(stem)
}

/** Point the Travel tab at `stem` from "where I am", then switch to it. False when it cannot route there. */
export function openTravelTo(stem: string, selectTravel: () => void): boolean {
  const to = travelZone(stem)
  if (to === null) return false
  writeRemembered('eq.travel.route', { from: null, to })
  selectTravel()
  return true
}
