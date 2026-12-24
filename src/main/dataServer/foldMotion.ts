// ============================================================================
// foldMotion.ts - has the fold moved lately, and the record of readiness edges.
// ============================================================================
//
// `combatServeWatch.ts` tells a long fold (keep the spinner) from a stalled one (say so) by asking
// when the fold last MOVED, not how long it has been: an accepted attach, a historical progress
// frame whose mark moved, or a not-yet-live health answer whose mark moved. Live-tail frames do not
// count; they keep arriving after a fold whose go-live edge was missed, which is the stall itself.
//
// IT OUTLIVES THE TURN on purpose: a world rebuild is not movement.

import { logError } from '../errorLog'
import type { Readiness } from './readShim'

let movedAt: number | null = null
let movedMark: number | null = null

/** A mark seen on the way past. Only a mark that differs from the last one is movement. */
export function noteFoldMoved(offset: number | undefined, now: number): void {
  if (offset === undefined || offset === movedMark) return
  movedMark = offset
  movedAt = now
}

/** The engine said `idle` after an accepted attach: the fold died and will not move again. */
let endedEarly = false

/** An accepted attach: a fold has just begun, which is movement with no mark yet. */
export function noteFoldStarted(now: number): void {
  movedMark = null
  movedAt = now
  endedEarly = false
}

/** The fold wait saw `idle` (see `foldWait.ts`). Cleared by the next accepted attach. */
export function noteFoldEnded(): void {
  endedEarly = true
}

/** Did the current fold die before it caught up? */
export function foldEndedEarly(): boolean {
  return endedEarly
}

/** When the fold last visibly moved (host clock), or null when it never has. */
export function foldMovedAt(): number | null {
  return movedAt
}

/** errors.log, for the engine-readiness edges a bug report needs. `line` is fixed text and counts:
 *  never an engine message and never a path. */
export function recordReadiness(line: string): void {
  const err = new Error(line)
  err.name = 'EngineReadiness'
  logError('engine.readiness', err)
}

/** The facts behind a readiness answer, for the stuck rule and a bug report. No path rides. */
export interface EngineReadinessFacts {
  readonly readiness: Readiness
  /** The engine has said `live` on the log this app folded, in this turn. */
  readonly live: boolean
  /** The engine is attached to the log this app folded. */
  readonly attached: boolean
  /** There is a log to point the engine at at all (a character with a log file). */
  readonly hasTarget: boolean
  /** The engine's last word on the log's size, in bytes, or null before a progress frame. */
  readonly logSize: number | null
  /** When the fold last visibly moved (host clock), or null when it never has. */
  readonly foldMovedAt: number | null
  /** The engine stopped reading this log before it caught up (it said `idle`). */
  readonly foldEnded: boolean
}
