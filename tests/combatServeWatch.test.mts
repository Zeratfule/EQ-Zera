// THE COMBAT METER THAT NEVER STOPPED SAYING "Reading log…" (v1.31.0 report, no log attached):
// "After Zera launches and reads my logs it just spins on reading logs over and over. Its only for
// the combat side everything else seems like its working."
//
// Every way the combat read could fail for good ended in `world.ts emptyCombat`, whose
// `hydrating: true` the surfaces draw as loading. `combatServeWatch.ts` is what now tells a meter
// that is still loading from one that is not going to, and `combatUnavailable.ts` is what a person
// reads when it is the second. This suite holds both, plus the one readShim change that carries
// the reason across (`own(why, detail)`).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  COMBAT_STUCK_MS,
  CombatServeWatch,
  ENGINE_FAULT_WORDS,
  FALLBACK_WORDS
} from '../src/main/dataServer/combatServeWatch'
import { createReadShim, SERVABLE, type FallbackReason } from '../src/main/dataServer/readShim'
import {
  COMBAT_UNAVAILABLE_SHORT,
  combatReportPrefill,
  combatUnavailableWords,
  skippedLinesNote
} from '../src/shared/combatUnavailable'
import type { CombatUnavailable } from '../src/shared/combat'
import type { ParamsFor, RequestOp, ResultFor } from '../src/shared/dataServer/ops'

const T0 = 1_000_000

// ---- the watch ---------------------------------------------------------------------------------

test('A RUN OF COMBAT FAILURES WITH THE ENGINE UP BECOMES "not answering" - and not before', () => {
  const w = new CombatServeWatch()
  // One poll a second, refused every time: the first fifteen seconds are a hiccup, said as loading.
  for (let s = 0; s < COMBAT_STUCK_MS / 1000; s += 1) {
    assert.equal(w.fellBack('refused', T0 + s * 1000), null, `still loading at ${String(s)}s`)
  }
  assert.deepEqual(w.fellBack('timedOut', T0 + COMBAT_STUCK_MS), {
    reason: 'not-answering',
    detail: FALLBACK_WORDS.timedOut
  })
})

test('ONE REAL ANSWER FORGIVES THE RUN - a loaded machine missing a few deadlines never trips it', () => {
  const w = new CombatServeWatch()
  w.fellBack('timedOut', T0)
  w.fellBack('timedOut', T0 + COMBAT_STUCK_MS - 1)
  w.served()
  assert.equal(w.fellBack('timedOut', T0 + COMBAT_STUCK_MS + 1), null, 'the clock restarted')
})

test('THE ENGINE NOT BEING READY IS THE BANNER’S STORY, NOT COMBAT’S - it keeps loading and resets', () => {
  // A catch-up that takes ten minutes is ten minutes of honest loading. The four readiness reasons
  // are about the engine as a whole, which the shell's launch banner owns (the catch-up bar, or its
  // failure card), so none of them can ever turn the meter into an error - however long they last.
  const readiness: FallbackReason[] = ['noClient', 'notConnected', 'notAttached', 'notLive']
  for (const why of readiness) {
    const w = new CombatServeWatch()
    for (let s = 0; s <= 600; s += 1) assert.equal(w.fellBack(why, T0 + s * 1000), null, why)
  }
  // …and one of them in the middle of a combat-specific run starts that run over.
  const w = new CombatServeWatch()
  w.fellBack('refused', T0)
  w.fellBack('notLive', T0 + 10_000)
  assert.equal(w.fellBack('refused', T0 + COMBAT_STUCK_MS + 1), null)
})

test('THE ENGINE’S OWN FAULT IS A STATEMENT, SO IT IS SAID AT ONCE', () => {
  const w = new CombatServeWatch()
  assert.deepEqual(w.engineFault(), { reason: 'engine-fault', detail: ENGINE_FAULT_WORDS })
})

test('WHAT THE CARD SAYS HAPPENED IS PLAIN WORDS - never an op name, an error code or quoted text', () => {
  // The card's "What happened" line used to be the request's own error text
  // ("combat.snapshot — unavailable: …"). It is a fixed sentence per reason now.
  for (const words of [ENGINE_FAULT_WORDS, ...Object.values(FALLBACK_WORDS)]) {
    assert.ok(words.length > 10, 'a real sentence')
    assert.doesNotMatch(words, /—|combat\.snapshot|`|'|"|[a-z][A-Z]/, words)
  }
})

// ---- the reason reaches the empty shape --------------------------------------------------------

test('THE FALLBACK THUNK IS TOLD WHY - the one fact the watch is built on', async () => {
  const seen: [FallbackReason, string][] = []
  const shim = createReadShim({
    readiness: () => SERVABLE,
    request: <O extends RequestOp>(_op: O, _p: ParamsFor<O>): Promise<ResultFor<O>> =>
      Promise.reject(Object.assign(new Error('the combat engine stopped'), { code: 'unavailable' })),
    note: () => undefined,
    now: () => T0,
    timeoutMs: 5,
    noteEveryMs: 5_000,
    delay: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))
  })
  const got = await shim.serve('combat.snapshot', { opts: {} }, () => 'served', (why, detail) => {
    seen.push([why, detail])
    return 'empty'
  })
  assert.equal(got, 'empty')
  assert.deepEqual(seen, [['refused', 'combat.snapshot — unavailable: the combat engine stopped']])
})

// ---- the words ---------------------------------------------------------------------------------

const EVERY: readonly CombatUnavailable[] = [
  { reason: 'engine-fault', detail: 'index out of bounds' },
  { reason: 'not-answering', detail: 'combat.snapshot after 2000 ms' }
]

test('EVERY CAUSE HAS WORDS, AND THEY SAY THE REST OF THE APP STILL WORKS', () => {
  for (const u of EVERY) {
    const words = combatUnavailableWords(u)
    assert.ok(words.headline.length > 10, `${u.reason} has no headline`)
    assert.match(words.body, /rest of the app keeps working/, `${u.reason} implies more is broken than is`)
    assert.match(words.body, /bug report/, `${u.reason} does not point at the button beside it`)
    // No em dashes in anything a person reads (owner rule).
    assert.doesNotMatch(`${words.headline} ${words.body}`, /—/, `${u.reason} has an em dash`)
  }
  assert.doesNotMatch(COMBAT_UNAVAILABLE_SHORT, /—|Reading/)
})

test('A SKIPPED LINE IS A QUIET FOOTNOTE ON ITS FIGHT, counted and nothing more', () => {
  assert.equal(skippedLinesNote(1), '1 log line could not be read in this fight')
  assert.equal(skippedLinesNote(3), '3 log lines could not be read in this fight')
  assert.doesNotMatch(skippedLinesNote(2), /—|error|wrong|warning/i, 'non-alarming, no em dash')
  // Past the engine's rollback budget the fight's numbers may carry part of a line, and only then
  // does the note say so.
  assert.equal(
    skippedLinesNote(1, true),
    '1 log line could not be read in this fight; its numbers may be slightly off'
  )
})

test('THE REPORT PREFILL CARRIES THE CLASS AND NEVER THE DETAIL', () => {
  // A panic message can quote the string it failed on, and a string out of a log is the user's to
  // send. The card shows it; the seed does not carry it.
  const u: CombatUnavailable = { reason: 'engine-fault', detail: 'byte index 3 is not a char boundary of `Zoë`' }
  const seed = combatReportPrefill(u)
  assert.match(seed, /^combat-unavailable: engine-fault/)
  assert.doesNotMatch(seed, /Zoë|char boundary/)
})
