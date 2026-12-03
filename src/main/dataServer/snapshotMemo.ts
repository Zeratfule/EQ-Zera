// ============================================================================
// dataServer/snapshotMemo.ts - ONE ENGINE READ PER MODULE MOVE, SHARED BY EVERY WINDOW (perf plan R6).
// ============================================================================
//
// Every window that folds a module asks main for the WHOLE snapshot whenever the module's cursor
// moves (`module:getSnapshot`, `ipc/world.ts`). With the Run, Farm and XP overlays open, a loot or
// coin line cost three full `loot` (776 KB) and `coin` (753 KB) reads from the engine, plus the
// main window's own, for one changed row. This memo makes it one: the first window to ask after a
// cursor pays for the read, a window asking while it is in flight shares it, and the rest are
// handed the same answer until the next cursor.
//
// WHY THIS IS NOT THE CACHE AGENTS.md's RULING 5 FORBIDS, in `serveMirrors.ts`'s words: the ENGINE
// decides when it is stale (`moduleChanged` is its own publication edge, `cursorGate.ts`), the app
// never extends its life, and the world edges empty it. It holds at most one module answer per
// module, and only what the engine said; `null` (not serving) is never held. On top of the cursor:
//
//   * ONLY `CURSOR_GATED_MODULES` ARE HELD (cursorGate.ts says which and why). Every other module
//     is read through exactly as before.
//   * NOT SERVING IS NOT CACHED. `get` asks `isServing` first; a world that is not answering empties
//     the memo and falls straight through to the read, which is the shim's own honest `null`.
//   * A WORLD CHANGE OR A CHARACTER SWITCH EMPTIES IT (`serveDeltas.pushWorldChanged`,
//     `worldRebuilt.sendWorldRebuilt`), and a reply from before the change is handed to its caller
//     but never held.
//   * A FETCH THAT A CURSOR OVERTOOK IS NOT SHARED. A window that heard the newer cursor gets a read
//     started after it, never the older one still in flight.
//
// PURE: the read and the readiness question are passed in, so `tests/snapshotMemo.test.mts` stages
// every race above with plain promises.

import { CURSOR_GATED_MODULES, CursorGate } from './cursorGate'

export interface MemoSnap {
  readonly seq: number
}

export class SnapshotMemo<T extends MemoSnap> {
  private readonly gate = new CursorGate()
  private readonly held = new Map<string, T>()
  private readonly inflight = new Map<string, Promise<T | null>>()

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** A `moduleChanged` cursor for one module. */
  note(moduleId: string, seq: number): void {
    this.gate.note(moduleId, seq)
  }

  /** The world changed hands (or the character did): nothing held describes it any more. */
  reset(): void {
    this.gate.reset()
    this.held.clear()
    this.inflight.clear()
  }

  /** One module's snapshot: held when nothing moved, shared when in flight, read otherwise. */
  get(moduleId: string, read: (id: string) => Promise<T | null>, isServing: () => boolean): Promise<T | null> {
    if (!CURSOR_GATED_MODULES.has(moduleId)) return read(moduleId)
    if (!isServing()) {
      if (this.held.size > 0 || this.inflight.size > 0) this.reset()
      return read(moduleId)
    }
    const held = this.held.get(moduleId)
    if (held !== undefined && !this.gate.due(moduleId, this.now())) return Promise.resolve(held)
    const pending = this.inflight.get(moduleId)
    if (pending !== undefined && !this.gate.isDirty(moduleId)) return pending
    return this.fetch(moduleId, read)
  }

  private fetch(moduleId: string, read: (id: string) => Promise<T | null>): Promise<T | null> {
    const generation = this.gate.begin(moduleId)
    const settle = (): void => {
      if (this.inflight.get(moduleId) === promise) this.inflight.delete(moduleId)
    }
    const promise = read(moduleId).then(
      (snap) => {
        settle()
        if (this.gate.took(moduleId, snap?.seq ?? null, this.now(), generation)) {
          if (snap) this.held.set(moduleId, snap)
          else this.held.delete(moduleId)
        }
        return snap
      },
      (err: unknown) => {
        settle()
        this.gate.took(moduleId, null, this.now(), generation)
        throw err
      }
    )
    this.inflight.set(moduleId, promise)
    return promise
  }
}

/**
 * THE PROCESS'S ONE MEMO for `module:getSnapshot`. Fed by `serveDeltas.ts` (cursors, world edges)
 * and `worldRebuilt.ts` (character switches); read by `ipc/world.ts`.
 */
export const windowSnapshots = new SnapshotMemo<MemoSnap>()
