// ============================================================================
// combatFetchHealth.ts - when the combat snapshot REQUEST itself keeps failing.
// ============================================================================
//
// `useCombat` polls `getCombatSnapshot` every second. A rejected call used to be swallowed by
// `void tick()`, the snapshot stayed null, and null draws as "Reading log..." forever. This is the
// count that turns a run of rejections into an error state, and says which ones to record.
//
// Pure, so `tests/combatFetchHealth.test.mts` drives it without a window.

import type { CombatUnavailable } from '../../../../shared/combat'

/** Consecutive rejected snapshot requests before the Combat tab stops saying "loading". At the
 *  one-second poll that is a few seconds of failing, which is not a hiccup. */
export const COMBAT_FETCH_FAIL_LIMIT = 5

export interface CombatFetchHealth {
  /** Rejections in a row; zero after any answer. */
  readonly failures: number
}

export const COMBAT_FETCH_OK: CombatFetchHealth = { failures: 0 }

/** What the meter card says when the request keeps being rejected. */
export const COMBAT_FETCH_FAILED: CombatUnavailable = {
  reason: 'not-answering',
  detail: 'This window could not get combat data from EQ Zera several times in a row.'
}

/** One outcome. `record` is the line to put in errors.log, or null to say nothing: the first
 *  rejection of a run, the one that crosses the limit, and a recovery after it. */
export function combatFetchOutcome(
  prev: CombatFetchHealth,
  ok: boolean
): { readonly next: CombatFetchHealth; readonly record: string | null } {
  if (ok) {
    const record =
      prev.failures >= COMBAT_FETCH_FAIL_LIMIT
        ? `the combat snapshot request answered again after ${String(prev.failures)} failures`
        : null
    return { next: COMBAT_FETCH_OK, record }
  }
  const failures = prev.failures + 1
  const record =
    failures === 1
      ? 'the combat snapshot request failed'
      : failures === COMBAT_FETCH_FAIL_LIMIT
        ? `the combat snapshot request failed ${String(failures)} times in a row; showing an error`
        : null
  return { next: { failures }, record }
}

/** Has the request failed long enough that "loading" would be a lie? */
export function combatFetchFailed(h: CombatFetchHealth): boolean {
  return h.failures >= COMBAT_FETCH_FAIL_LIMIT
}
