// ============================================================================
// foldWait.ts — WAITING OUT A CATCH-UP, WITH NO CLOCK TO GIVE UP ON (JOS-518).
// ============================================================================
//
// `engineClientHost.ts` polls `session.health` after every accepted attach until the engine says
// `live`, and THAT LOOP IS THE ARMING OF THE ENTIRE READ PATH: it is what records `engineLiveOn`,
// which is what `engineServeReadiness()` answers on every served IPC. Until it lands, every panel in
// the product is empty by construction.
//
// ── WHAT WAS WRONG WITH IT ─────────────────────────────────────────────────────────────────────
//
// It had a 120-second budget, and the budget was a SURVIVOR. It belonged to the parity probe
// (deleted by JOS-499), where it was honest: the probe compared two folds and a bound on its own
// patience only cost it a verdict — the comment said so, "how long the probe waits before it gives
// up and reports what it actually found". Post-cutover the same expiry strands the session. The
// loop returns, `engineLiveOn` is never set, readiness answers `notLive` FOREVER, and nothing ever
// asks again — while the engine on the other end is perfectly healthy and still folding.
//
// And it is worse than silent. The engine's LIVE TAIL keeps emitting progress frames, the banner is
// still in its `folding` phase because nothing ever moved it, so the bar sits at 100% with the event
// count climbing for the rest of the session. That is exactly what two 1.11.0 reports described —
// "100% for over 5 minutes, still reading the log and the number of events is still going up
// (9,087,066 and rising)" and "Log keeps catching up even while in-game".
//
// ── THE RULE THIS FILE ENCODES (owner, verbatim) ───────────────────────────────────────────────
//
// *"it should only give up if the engine isn't doing anything or not present due to AV - in all
// cases but the most pathological, if its already parsing, why are we having a timeout?"*
//
// A FOLDING ENGINE IS NEVER GIVEN UP ON. Every exit below is a real event and none of them is a
// timer:
//
//   * the engine says `live` — the fold landed, which is the answer the loop was waiting for;
//   * the engine says `idle` — the fold died (a panic, an I/O error) and nothing will move it again;
//   * the turn was superseded (`mine()` answers false) — a respawn, a character switch or a world
//     rebuild replaced the world, and the fresh turn is already waiting on its own fold;
//
// A RUN OF REFUSALS IS NOT AN EXIT EITHER. Three refused polls in a row used to return null, and a
// session whose engine was slow to answer for three seconds (a deadline missed under load, a sleep
// and resume) stayed `notLive` for good with a healthy engine on the other end. Past
// `FOLD_REFUSAL_LIMIT` the loop backs off instead, doubling up to `FOLD_BACKOFF_MAX_MS`, and keeps
// asking for as long as the turn is its own. A truly wedged process is the supervisor's to replace,
// and the respawn is a new turn.
//
// A log the size of the ones in those reports takes as long as it takes. The only thing this file
// owes a person waiting on one is to SAY SO, which is the narration below.
//
// ── WHY IT IS A LEAF WITH ITS DEPENDENCIES HANDED IN ───────────────────────────────────────────
//
// `readShim.ts`'s reason exactly: every interesting case here is a failure, and not one of them can
// be staged reliably against a real engine on a real socket — an engine that folds past two minutes,
// a poll refused once and then answered, a connection that dies mid-wait. So the loop takes its
// request, its turn, its sleep and its log sink as arguments and `tests/dataServerFoldWait.test.mts`
// drives the whole matrix with no Electron, no socket and no Rust binary in the room.
//
// NOTHING HERE READS A CLOCK. The narration counts POLLS rather than milliseconds, which is the same
// discipline the fold itself keeps (`tests/foldDeterminism.test.mts`: a historical replay reads no
// wall clock) and is what lets a test drive thirty simulated minutes in a millisecond.

import { EngineError } from '../../shared/dataServer/client'
import { humanBytes } from '../../shared/engineLaunch'

/** How often the fold is asked how it is getting on. The engine's own progress cadence is ~4 Hz,
 *  so this is a beat slower than the thing it is watching and costs one round trip. */
export const FOLD_POLL_MS = 400

/**
 * How many refusals IN A ROW before the wait backs off (and says so in errors.log).
 *
 * A refusal is the one failure here that is routinely transient, because the client's own
 * per-request deadline (JOS-518 item 2) turns a slow answer into a rejection. Three consecutive
 * refusals is a statement about the engine rather than about one ask, so the loop slows down; it
 * does not stop, because stopping stranded the session `notLive` for good.
 */
export const FOLD_REFUSAL_LIMIT = 3

/** The pause after a refused poll. Longer than the ordinary beat on purpose: a refusal is not a
 *  measurement that came back uninteresting, it is the engine failing to speak. */
export const FOLD_REFUSAL_PAUSE_MS = 1_000

/** The longest pause between two polls once refusals have passed the limit. The wait backs off to
 *  this and stays there; it never stops. */
export const FOLD_BACKOFF_MAX_MS = 30_000

/** The pause after the `refusals`th refusal in a row: the plain refusal pause below the limit, then
 *  doubling up to `FOLD_BACKOFF_MAX_MS`. */
export function refusalPauseMs(refusals: number): number {
  if (refusals < FOLD_REFUSAL_LIMIT) return FOLD_REFUSAL_PAUSE_MS
  const doublings = Math.min(refusals - FOLD_REFUSAL_LIMIT + 1, 16)
  return Math.min(FOLD_BACKOFF_MAX_MS, FOLD_REFUSAL_PAUSE_MS * 2 ** doublings)
}

/**
 * How many polls between two narration lines — thirty seconds' worth, counted rather than timed.
 *
 * COARSE BECAUSE THE DEV LOG IS A PLACE SOMEBODY READS. A line per poll would be 150 lines a minute
 * and would bury the very fold it was describing; a line every thirty seconds is enough for a person
 * reading `errors.log` after the fact to see the offset moving and know the engine is alive.
 */
export const FOLD_NARRATE_EVERY = Math.round(30_000 / FOLD_POLL_MS)

/** What `session.health` says, reduced to the fields this loop and its caller quote. */
export interface FoldHealth {
  readonly status: string
  readonly epoch: number
  readonly events?: number
  /** The engine's own (log identity, byte offset). Absent until it has folded something. */
  readonly mark?: { readonly logPath?: string; readonly offset?: number }
  /** THE LOG FILE'S mtime, as the ENGINE stats it (owner ruling 21). Absent before an attach, and
   *  absent when the stat failed — never zero, which would claim 1970. */
  readonly logMtimeMs?: number
}

/** Everything the loop cannot get for itself. One object rather than four arguments, so a caller
 *  cannot pass them in the wrong order. */
export interface FoldWaitDeps {
  /** Ask the engine how it is. Rejects when the connection refuses OR when the client's own
   *  per-request deadline expires — the loop treats those the same, because they are the same
   *  sentence: nobody answered. */
  readonly ask: () => Promise<FoldHealth>
  /** Is this still the turn that started the wait? Asked after every suspension point — the rule
   *  every `await` in `engineClientHost.ts` is followed by. */
  readonly mine: () => boolean
  /** Sleep, without ever being the reason this process stays alive. */
  readonly rest: (ms: number) => Promise<void>
  /** Every health answer, on the way past. The caller's go-live edge lives here — see
   *  `engineClientHost.ts`, which is the only thing that knows what going live MEANS. */
  readonly saw: (health: FoldHealth) => void
  /** The dev log. */
  readonly note: (line: string) => void
  /** The persisted error log. Fixed text and counts only: never an engine message, never a path. */
  readonly record: (line: string) => void
  /** What the engine last said this log's size was, or null before any progress frame. The
   *  narration's denominator, and the reason it is a callback: it moves while the fold runs
   *  (EverQuest is still appending), so a value captured at the start would go stale. */
  readonly logSize: () => number | null
}

/**
 * POLL UNTIL THE ENGINE IS LIVE. The health answer that said so, the `idle` answer that said the
 * fold died, or null when the turn ended.
 *
 * Null means exactly one thing: somebody replaced this world, and the fresh turn waits on its own
 * fold. Refusals never end the wait; past the limit they slow it down.
 */
export async function waitForFold(deps: FoldWaitDeps): Promise<FoldHealth | null> {
  let refusals = 0
  let sincePoll = 0
  for (;;) {
    let health: FoldHealth
    try {
      health = await deps.ask()
    } catch (err) {
      if (!deps.mine()) return null
      refusals += 1
      const pause = refusalPauseMs(refusals)
      sayRefusal(deps, refusals, pause, err)
      await deps.rest(pause)
      if (!deps.mine()) return null
      continue
    }
    if (!deps.mine()) return null
    // A POLL THAT WAS ANSWERED CLEARS THE COUNT. The limit is about consecutive silence; an engine
    // that refused once at minute three and has answered every poll since is not the pathology.
    if (refusals >= FOLD_REFUSAL_LIMIT) {
      deps.record(`fold wait: session.health answered again after ${String(refusals)} refusals`)
    }
    refusals = 0
    deps.saw(health)
    if (health.status === 'live') return health
    // IDLE AFTER AN ACCEPTED ATTACH IS A FOLD THAT DIED (KnineDHP, 1.31.20). The attach sets the
    // world to `starting` under its own lock before it answers, so the only way back to `idle` is
    // `report_idle`: the ingest panicked, hit an I/O error or never started. Nothing will move it
    // again, and polling it forever was a spinner forever. This is the ruling's own exception, an
    // engine that "isn't doing anything", so the wait ends and says so.
    if (health.status === 'idle') {
      deps.record('fold wait: the engine stopped reading the log before it caught up')
      return health
    }
    sincePoll += 1
    if (sincePoll >= FOLD_NARRATE_EVERY) {
      sincePoll = 0
      deps.note(stillFolding(health, deps.logSize()))
    }
    await deps.rest(FOLD_POLL_MS)
    if (!deps.mine()) return null
  }
}

/**
 * THE LINE A LONG FOLD EXPLAINS ITSELF WITH.
 *
 * It says the same two things the launch banner says, for the same reason: a percentage alone
 * cannot tell a person whether to wait, and a byte offset with no denominator cannot either. The
 * denominator comes from the engine's own progress frames rather than from a `statSync` here — the
 * engine owns log-file facts (owner ruling 21), and re-stating one it has already stated would be
 * this process reaching into a file it does not own to answer a question it was already told.
 *
 * IT DEGRADES RATHER THAN GUESSING. No mark yet, no denominator yet: each clause is omitted where
 * there is nothing true to put in it (world-model law 1), and the sentence still says the one thing
 * that matters, which is that the fold is running.
 */
export function stillFolding(health: FoldHealth, logSize: number | null): string {
  const offset = health.mark?.offset
  const where =
    offset === undefined
      ? 'nothing folded yet'
      : logSize === null
        ? humanBytes(offset)
        : `${humanBytes(offset)} of ${humanBytes(Math.max(offset, logSize))}`
  const events = health.events === undefined ? '' : `, ${health.events.toLocaleString('en-US')} events`
  return `data-server client: still folding — ${where}${events} (epoch ${String(health.epoch)})`
}

/** One refused poll, said: errors.log once when the backoff starts, the dev log for every refusal
 *  up to the limit and then only at powers of two. */
function sayRefusal(deps: FoldWaitDeps, refusals: number, pause: number, err: unknown): void {
  if (refusals === FOLD_REFUSAL_LIMIT) {
    deps.record(
      `fold wait: session.health refused ${String(refusals)} times running; backing off and still asking`
    )
  }
  if (refusals <= FOLD_REFUSAL_LIMIT || isPowerOfTwo(refusals)) {
    deps.note(
      `data-server client: session.health was refused (${describeErr(err)}); ` +
        `asking again in ${String(pause)} ms (${String(refusals)} running)`
    )
  }
}

function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0
}

/** What `attachWithRetry` needs: one attach, the turn, a sleep and the persisted log. */
export interface AttachRetryDeps {
  /** One `session.attach`: `ok` landed, `superseded` lost the turn, `refused` is worth retrying. */
  readonly attach: () => Promise<'ok' | 'superseded' | 'refused'>
  readonly mine: () => boolean
  readonly rest: (ms: number) => Promise<void>
  /** The persisted error log. Fixed text and counts only. */
  readonly record: (line: string) => void
}

/** The first pause after a refused attach, and the longest. */
export const ATTACH_RETRY_FIRST_MS = 2_000
export const ATTACH_RETRY_MAX_MS = 60_000

/** The pause after the `refusals`th refused attach in a row: doubling from the first, capped. */
export function attachRetryPauseMs(refusals: number): number {
  const doublings = Math.min(Math.max(refusals - 1, 0), 16)
  return Math.min(ATTACH_RETRY_MAX_MS, ATTACH_RETRY_FIRST_MS * 2 ** doublings)
}

/**
 * ATTACH, AND KEEP ASKING IF THE ENGINE SAYS NO. A refused attach used to leave the session
 * `notAttached` until something unrelated rebuilt the world. True when the attach landed, false
 * when the turn was replaced (the fresh turn attaches for itself).
 */
export async function attachWithRetry(deps: AttachRetryDeps): Promise<boolean> {
  let refusals = 0
  for (;;) {
    const outcome = await deps.attach()
    if (outcome === 'ok') {
      if (refusals > 0) deps.record(`attach: session.attach landed after ${String(refusals)} refusals`)
      return true
    }
    if (outcome === 'superseded' || !deps.mine()) return false
    refusals += 1
    if (refusals === 1 || isPowerOfTwo(refusals)) {
      deps.record(`attach: session.attach refused ${String(refusals)} times running; retrying`)
    }
    await deps.rest(attachRetryPauseMs(refusals))
    if (!deps.mine()) return false
  }
}

/** The same two lines four other files in this directory spell for themselves. */
function describeErr(err: unknown): string {
  if (err instanceof EngineError) return `${err.code}: ${err.message}`
  return err instanceof Error ? err.message : String(err)
}
