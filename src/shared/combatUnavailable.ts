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
    }
  }
  return words[u.reason]
}

/** The one-line version, for an overlay header with room for a few words and no buttons. */
export const COMBAT_UNAVAILABLE_SHORT = 'Meter unavailable'

/**
 * What the report button seeds the feedback form with: the class, as a greppable marker, and
 * nothing else. The `detail` stays on the card: it is code-level text, but a panic message can quote
 * the string it failed on, and a string out of a log is the user's to send, not the app's to seed.
 */
export function combatReportPrefill(u: CombatUnavailable): string {
  return `combat-unavailable: ${u.reason}\n\nWhat happened just before this appeared:\n`
}
