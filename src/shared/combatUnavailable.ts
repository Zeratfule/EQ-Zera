// ============================================================================
// combatUnavailable.ts — the words for a combat meter that is not going to load.
// ============================================================================
//
// The v1.31.0 report this answers: "After Zera launches and reads my logs it just spins on reading
// logs over and over. Its only for the combat side everything else seems like its working." Every
// meter surface drew "Reading log…" for as long as the combat read kept failing, because the only
// state it had for "no meter" was the loading one. `CombatSnapshot.unavailable` is the second state
// (main decides it: `main/dataServer/combatServeWatch.ts`), and this file is what a person reads
// when it is set.
//
// PURE AND IMPORT-FREE apart from a type, so `tests/combatServeWatch.test.mts` reads every sentence.
// No em dashes in anything a person reads (owner rule).

import type { CombatUnavailable } from './combat'

export interface CombatUnavailableWords {
  /** What happened, in the fewest words that are still true. */
  readonly headline: string
  /** Why, and what still works, for somebody who has never heard of an engine. */
  readonly body: string
}

/** The card's prose for one cause. Exhaustive over the reason by the type. */
export function combatUnavailableWords(u: CombatUnavailable): CombatUnavailableWords {
  const words: Readonly<Record<CombatUnavailable['reason'], CombatUnavailableWords>> = {
    'engine-fault': {
      headline: 'The combat meter stopped working',
      body:
        'EQ Zera hit an internal error while reading the combat in your log, so this meter cannot ' +
        'be shown. The rest of the app keeps working. A bug report helps us fix it, and restarting ' +
        'EQ Zera may get the meter back.'
    },
    'not-answering': {
      headline: 'The combat meter is not responding',
      body:
        'Your log is being read, but the combat data has stopped answering, so this meter cannot be ' +
        'shown. The rest of the app keeps working. Restarting EQ Zera may help, and a bug report ' +
        'helps us fix it.'
    },
    'not-ready': {
      headline: 'Your log is not being read',
      body:
        'EQ Zera has made no progress reading your log for over a minute, so there are no fights ' +
        'to show. Check that the EverQuest folder under Preferences is right and that your ' +
        'character has a log file there (logging is turned on in game with /log on). Restarting ' +
        'EQ Zera may help, and a bug report helps us fix it.'
    },
    'read-ended': {
      headline: 'EQ Zera could not finish reading your log',
      body:
        'Something in this character log stopped EQ Zera partway through, so there are no fights ' +
        'to show. The rest of the app keeps working. A bug report helps us find the line and fix ' +
        'it. Until then, renaming the log file (add .old to its name) lets the game start a fresh ' +
        'one that EQ Zera can read.'
    }
  }
  return words[u.reason]
}

/**
 * The footnote a fight carries when the engine skipped lines in it (`SegmentView.skippedLines`).
 * Non-alarming by design: the numbers are exact without the line (the engine rolled it back), so
 * this is a statement that something was left out, not a warning that the meter is wrong.
 */
export function skippedLinesNote(n: number, approximate = false): string {
  const lines =
    n === 1
      ? '1 log line could not be read in this fight'
      : `${String(n)} log lines could not be read in this fight`
  // Past the engine's rollback budget a skipped line may have left part of itself behind, and only
  // then does the note say the numbers may be off - quietly, as the rest of it is said.
  return approximate ? `${lines}; its numbers may be slightly off` : lines
}

/** The one-line version, for an overlay header with room for a few words and no buttons. */
export const COMBAT_UNAVAILABLE_SHORT = 'Meter unavailable'

/**
 * What the report button seeds the feedback form with: the class, as a greppable marker, and
 * nothing else. The card's `detail` is a fixed sentence and could ride along, but the class says the
 * same thing in the form triage greps for.
 */
export function combatReportPrefill(u: CombatUnavailable): string {
  return `combat-unavailable: ${u.reason}\n\nWhat happened just before this appeared:\n`
}
