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
//     this watch resets: nothing about combat in particular has failed. EXCEPT a stall: not
//     attached or not live with the fold not moving for `READINESS_STALL_MS` is a session that will
//     never load (a missed go-live edge, no log to attach), and the banner has nothing up for it.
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

/**
 * How long the engine may sit not attached or not live WITH THE FOLD NOT MOVING before the meter
 * says it is not going to load. Progress resets it, so a nine-gigabyte catch-up that is still
 * reading keeps its spinner however long it takes; only a fold that has gone still trips it.
 */
export const READINESS_STALL_MS = 60_000

/** The fallback reasons that are about the engine as a whole rather than about combat. */
const READINESS: ReadonlySet<FallbackReason> = new Set<FallbackReason>([
  'noClient',
  'notConnected',
  'notAttached',
  'notLive'
])

/** The readiness reasons a stalled fold can strand the session in. The other two (no client, not
 *  connected) are the launch banner's failure card, which already says so. */
const STALLABLE: ReadonlySet<FallbackReason> = new Set<FallbackReason>(['notAttached', 'notLive'])

/** What the watch is told about the fold on every readiness fallback. */
export interface FoldMotion {
  /** When the fold last visibly moved (same clock as `now`), or null when it never has. */
  readonly movedAt: number | null
  /** There is a character log to read at all. */
  readonly hasTarget: boolean
  /** The engine stopped reading this log before it caught up (it said `idle` after the attach).
   *  Definitive, so the card goes up at once rather than after `READINESS_STALL_MS`. */
  readonly ended?: boolean
}

const NO_MOTION: FoldMotion = { movedAt: null, hasTarget: true }

/** Which stalled state the card names, for the record. */
export type StallCause = 'no-target' | 'not-attached' | 'not-live' | 'read-ended'

export class CombatServeWatch {
  /** When the current run of combat-specific failures began, or null when there is none. */
  private failingSince: number | null = null
  /** When the current run of stallable readiness fallbacks began, or null when there is none. */
  private stalledSince: number | null = null
  /** What the last stalled answer named, or null when the last answer was not a stall. */
  private stalledAs: StallCause | null = null

  constructor(
    private readonly stuckMs: number = COMBAT_STUCK_MS,
    private readonly stallMs: number = READINESS_STALL_MS
  ) {}

  /** A real answer arrived. Whatever was failing has stopped failing. */
  served(): void {
    this.failingSince = null
    this.stalledSince = null
    this.stalledAs = null
  }

  /** The stall the last fallback was called, or null. `serveShim.ts` records the edges. */
  stall(): StallCause | null {
    return this.stalledAs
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
  fellBack(why: FallbackReason, now: number, fold: FoldMotion = NO_MOTION): CombatUnavailable | null {
    if (READINESS.has(why)) {
      this.failingSince = null
      return this.readinessFallback(why, now, fold)
    }
    this.stalledSince = null
    this.stalledAs = null
    this.failingSince ??= now
    if (now - this.failingSince < this.stuckMs) return null
    return { reason: 'not-answering', detail: FALLBACK_WORDS[why] }
  }

  /**
   * THE READINESS-STUCK RULE. Not attached or not live keeps loading while the fold moves; once
   * nothing has moved for `stallMs` (measured from the later of the run's start and the last
   * movement) the meter says why it is not coming. Movement after that takes the card back down.
   */
  private readinessFallback(why: FallbackReason, now: number, fold: FoldMotion): CombatUnavailable | null {
    if (!STALLABLE.has(why)) {
      this.stalledSince = null
      this.stalledAs = null
      return null
    }
    this.stalledSince ??= now
    if (fold.ended === true && fold.hasTarget) {
      this.stalledAs = 'read-ended'
      return { reason: 'read-ended', detail: STALL_WORDS['read-ended'] }
    }
    const since = Math.max(this.stalledSince, fold.movedAt ?? Number.NEGATIVE_INFINITY)
    if (now - since < this.stallMs) {
      this.stalledAs = null
      return null
    }
    const cause: StallCause = !fold.hasTarget ? 'no-target' : why === 'notLive' ? 'not-live' : 'not-attached'
    this.stalledAs = cause
    return { reason: 'not-ready', detail: STALL_WORDS[cause] }
  }
}

/** What the card says happened, per stall. Plain words, no em dashes. */
export const STALL_WORDS: Readonly<Record<StallCause, string>> = {
  'no-target': 'EQ Zera has not found a character log to read.',
  'not-attached': 'The data engine has not started reading your character log.',
  'not-live': 'Reading your log stopped making progress before it caught up.',
  'read-ended': 'The data engine stopped reading your log partway through.'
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
