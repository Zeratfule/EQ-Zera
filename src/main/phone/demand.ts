// ============================================================================
// phone/demand.ts - WHEN the phone snapshots are worth asking for, and WHICH ones.
// ============================================================================
//
// PURE: no electron, no engine, no real timers. `snapshots.ts` owns the asking; this file owns the
// two decisions that made the phone feature cost 15% of a core in the engine and 4.4% in main on a
// machine with no phone open (perf plan M1/E2, 2026-12-03), so `tests/phoneDemand.test.mts` can
// stage them with a fake clock.
//
// ── 1. ONLY WHILE SOMEBODY IS LOOKING ──────────────────────────────────────────────────────────
//
// The room tells the desk how many phones are attached (`{"t":"v"}`), and that count is the demand.
// The beats start the moment it goes above zero (with an immediate refresh, so the first fresh
// frame follows the attach by one engine round trip plus one desk tick) and stop GRACE_MS after it
// returns to zero, so a phone that reloads its page or flips tabs does not restart a cold beat.
// While nobody is looking the room still holds the last frame of every channel for the next viewer,
// which is what makes the gap invisible: that viewer is handed the held frames at once and the
// fresh ones within about a second.
//
// ── 2. ONLY WHAT MOVED ─────────────────────────────────────────────────────────────────────────
//
// While watched, a module is re-asked only when the engine has said it moved (`moduleChanged`, the
// same cursor every renderer's `moduleStore` rides), when nothing is held for it yet, or when what
// is held is older than MAX_AGE_MS (a backstop, never the mechanism): `dataServer/cursorGate.ts`,
// the same bookkeeping the shared window snapshot memo uses.

import { CursorGate, type ResetReason } from '../dataServer/cursorGate'

export { CursorGate, MAX_AGE_MS } from '../dataServer/cursorGate'

/** How long the beats keep running after the last phone detaches. */
export const GRACE_MS = 60_000

export type Cancel = () => void

export interface DemandDeps {
  setTimer: (fn: () => void, ms: number) => Cancel
  /** Start the beats (and refresh at once). Called only on a stopped-to-running edge. */
  start: () => void
  /** Stop them. Called only on a running-to-stopped edge. */
  stop: () => void
}

export interface PhoneDemand {
  /** The room's viewer count, as the desk last heard it. 0 when the socket closed. */
  viewers: (n: number) => void
  /** The feature switched off: stop now, grace or not. */
  halt: () => void
  running: () => boolean
}

/** The viewer-count edge machine. See the header, part 1. */
export function createPhoneDemand(deps: DemandDeps): PhoneDemand {
  let running = false
  let cancelGrace: Cancel | null = null
  const clearGrace = (): void => {
    cancelGrace?.()
    cancelGrace = null
  }
  return {
    viewers: (n) => {
      if (n > 0) {
        clearGrace()
        if (!running) {
          running = true
          deps.start()
        }
        return
      }
      if (!running || cancelGrace) return
      cancelGrace = deps.setTimer(() => {
        cancelGrace = null
        running = false
        deps.stop()
      }, GRACE_MS)
    },
    halt: () => {
      clearGrace()
      if (!running) return
      running = false
      deps.stop()
    },
    running: () => running
  }
}

/**
 * ── 3. A NEW WORLD EMPTIES THE BUNDLE AT ONCE, AND READS IT AGAIN LATER ──────────────────────────
 *
 * The listener `snapshots.ts` hangs on the gate's reset. `clear` runs synchronously, inside the
 * reset, so the very next desk pass sends EMPTY frames and the room stops holding the previous
 * character's. `prime` is DEFERRED: a character switch resets the gate before the data server has
 * re-attached, and a read taken inside the reset would be answered by the OLD world.
 */
export function phoneWorldEdge(deps: {
  clear: (reason: ResetReason) => void
  prime: () => void
  defer: (fn: () => void) => void
}): (reason: ResetReason) => void {
  return (reason) => {
    deps.clear(reason)
    deps.defer(deps.prime)
  }
}

/**
 * THE PROCESS'S ONE GATE. `serveDeltas.ts` feeds it every cursor and world edge (this file is pure,
 * so that file's unit tests stay Electron-free) and `snapshots.ts` asks it before every module read.
 */
export const phoneCursors = new CursorGate()
