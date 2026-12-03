// ============================================================================
// combatServeWatch.ts — when the combat meter has stopped loading and started failing.
// ============================================================================
//
// THE REPORT (a v1.31.0 user, no log attached): "After Zera launches and reads my logs it just
// spins on reading logs over and over. Its only for the combat side everything else seems like its
// working." Every combat surface drew "Reading log…" because every way the `combat.snapshot` read
// can fail ends in the same place: `world.ts emptyCombat`, whose `hydrating: true` is the honest
// answer while the engine is still folding and a LIE once it is not. The other modules arrive as
// pushed deltas and kept working; combat is polled, and every poll fell back to the loading shape.
//
// So this file tells the two apart. It is fed every outcome of the combat read and answers one
// question: is the empty meter about to be drawn "still loading", or is it "not going to load"?
//
//   * The four READINESS reasons (no client, not connected, attached elsewhere, not live yet) are
//     the engine as a whole not being ready, and the shell's engine banner owns that story - the
//     catch-up bar, or its failure card. The combat surface keeps saying "Reading log…" there, and
//     this watch resets: nothing about combat in particular has failed.
//   * A REFUSAL, a TIMEOUT or an answer that was not one, while the engine is otherwise ready, IS
//     about combat. One of them is a hiccup (a two-second deadline missed under load); a run of
//     them lasting `COMBAT_STUCK_MS` is a meter that will never draw, and is said as such.
//   * The ENGINE'S OWN FAULT (`CombatSnapshot.engineFault`: the combat lane's thread is gone)
//     is a statement rather than a symptom, so it is said at once.
//
// Pure: the clock is an argument, so `tests/combatServeWatch.test.mts` drives the whole matrix.

import type { CombatUnavailable } from '../../shared/combat'
import type { FallbackReason } from './readShim'

/**
 * How long combat answers must keep failing, with the engine otherwise ready, before the meter is
 * called unavailable. Long enough that a few missed two-second deadlines on a loaded machine never
 * flash an error at somebody mid-fight; short enough that nobody watches a spinner for a minute
 * before being told it is not coming.
 */
export const COMBAT_STUCK_MS = 15_000

/** The fallback reasons that are about the engine as a whole rather than about combat. */
const READINESS: ReadonlySet<FallbackReason> = new Set<FallbackReason>([
  'noClient',
  'notConnected',
  'notAttached',
  'notLive'
])

export class CombatServeWatch {
  /** When the current run of combat-specific failures began, or null when there is none. */
  private failingSince: number | null = null

  constructor(private readonly stuckMs: number = COMBAT_STUCK_MS) {}

  /** A real answer arrived. Whatever was failing has stopped failing. */
  served(): void {
    this.failingSince = null
  }

  /**
   * The engine said its combat fold stopped. Definitive, so it is said at once. The engine's own
   * text is NOT carried: it is code-level, and a panic can quote the log line it failed on, so it
   * stays in the dev log at most and the card gets a fixed sentence.
   */
  engineFault(): CombatUnavailable {
    this.failingSince = null
    return { reason: 'engine-fault', detail: ENGINE_FAULT_WORDS }
  }

  /**
   * One read fell back. Returns what to draw instead of the loading state, or null to keep loading.
   * The detail is the reason in plain words - never the request's own error text.
   */
  fellBack(why: FallbackReason, now: number): CombatUnavailable | null {
    if (READINESS.has(why)) {
      this.failingSince = null
      return null
    }
    this.failingSince ??= now
    if (now - this.failingSince < this.stuckMs) return null
    return { reason: 'not-answering', detail: FALLBACK_WORDS[why] }
  }
}

/** What the card says happened when the engine's combat fold stopped. */
export const ENGINE_FAULT_WORDS = 'An internal error stopped the combat part of the data engine.'

/**
 * What the card says happened, per fallback reason, for a person: no op names, no error codes, no
 * em dashes. The readiness reasons never reach a card (see `READINESS`) but are worded anyway, so
 * the table is total and no future caller can put an empty line on screen.
 */
export const FALLBACK_WORDS: Readonly<Record<FallbackReason, string>> = {
  noClient: 'The data engine is not running.',
  notConnected: 'EQ Zera lost its connection to the data engine.',
  notAttached: 'The data engine is reading a different log.',
  notLive: 'The data engine is still reading your log.',
  refused: 'The data engine turned the request down.',
  timedOut: 'The data engine took too long to answer.',
  guess: 'The data engine answered with out of date combat data.'
}
