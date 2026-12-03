// overlay/loadingHeader.ts — what a meter overlay's header says while it has no meter to draw.
//
// "Reading log…" while the engine is still folding, which is the honest answer almost always. But
// when main has said the combat meter will not load (`CombatSnapshot.unavailable`, the v1.31.0
// "only the combat side spins" report) an overlay pinned over the game would otherwise say
// "Reading log…" for the rest of the session. It has room for a few words and no buttons, so it
// says the short version; the main window's Combat tab carries the explanation and the report.

import type { CombatSnapshot } from '../../../shared/combat'
import { COMBAT_UNAVAILABLE_SHORT } from '../../../shared/combatUnavailable'

export function loadingHeader(snap: CombatSnapshot | null): string {
  return snap?.unavailable !== undefined ? COMBAT_UNAVAILABLE_SHORT : 'Reading log…'
}
