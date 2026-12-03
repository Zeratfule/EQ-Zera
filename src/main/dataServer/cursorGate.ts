// ============================================================================
// dataServer/cursorGate.ts - "HAS THIS MODULE MOVED SINCE I ASKED?" (perf plan M1/E2 + R6).
// ============================================================================
//
// PURE. The bookkeeping behind every main-side reader that wants to ask the engine for a module only
// when the module moved: the phone link's beats (`phone/demand.ts`) and the shared snapshot memo
// that every window's `module:getSnapshot` goes through (`snapshotMemo.ts`).
//
// The rule is the renderer's `moduleStore` rule exactly, because it rides the same signal: the
// engine's `moduleChanged` cursor. A cursor above the held snapshot's seq marks the module dirty;
// starting a fetch clears the mark; a cursor that lands during the fetch marks it again, so the next
// ask fetches once more. It is FRAME-driven rather than a comparison against the newest cursor on
// purpose: a module whose cursor is announced strictly above its own seq (`fold/src/announce.rs`, a
// wall-clock retirement in buffs) would otherwise look dirty forever. A world change empties it, a
// reply from before that change is refused (`took` answers false), and anything held longer than
// MAX_AGE_MS is asked again: a backstop, never the mechanism.

/** The oldest a held module snapshot may be before it is re-asked even with no cursor. */
export const MAX_AGE_MS = 30_000

/**
 * THE MODULES WHOSE ANSWER MAY BE HELD BETWEEN CURSORS: the ones whose published state is a pure
 * function of the events folded, so "no cursor" really means "same answer". These are also the big
 * growing ones (loot and coin are 750+ KB each on a season-long log).
 *
 * EVERYTHING ELSE IS ASKED EVERY TIME, as before, and that is MEASURED rather than assumed: holding
 * `buffs`/`buffTimers` between cursors made `buffs-overlay.e2e.mts` miss a fresh mez for its whole
 * 30 s window. Their state ages against the wall clock (`fold/src/modules/buffs.rs` says its
 * announce cursor is "a bet for a window whose remaining times are a function of now"), and
 * `respawn` and `character` (a file mtime grafted on in `serveShim.ts`) have the same shape.
 */
export const CURSOR_GATED_MODULES: ReadonlySet<string> = new Set([
  'loot',
  'coin',
  'progression',
  'kills',
  'deaths',
  'combo'
])

/** Why a gate was reset: the engine's world changed hands, or the app switched character. */
export type ResetReason = 'world' | 'character'

export class CursorGate {
  private readonly held = new Map<string, { seq: number; at: number }>()
  private readonly dirty = new Set<string>()
  /** Bumped by every reset, so a reply from the previous world cannot be recorded in this one. */
  private generation = 0
  private resetListener: ((reason: ResetReason) => void) | null = null

  /** A `moduleChanged` cursor. Only a cursor above what is held makes the module due. */
  note(module: string, seq: number): void {
    const held = this.held.get(module)
    if (held !== undefined && seq <= held.seq) return
    this.dirty.add(module)
  }

  /**
   * The world changed hands: nothing held describes it any more. The generation moves FIRST, then
   * the one listener is told, so anything it starts already belongs to the new generation.
   */
  reset(reason: ResetReason = 'world'): void {
    this.held.clear()
    this.dirty.clear()
    this.generation += 1
    this.resetListener?.(reason)
  }

  /**
   * Who hears a reset (one slot). `phone/snapshots.ts` uses it to drop everything it holds and to
   * schedule ONE read of the new world, so the room never keeps the previous character's frames.
   */
  onReset(listener: ((reason: ResetReason) => void) | null): void {
    this.resetListener = listener
  }

  /** The generation now, for a caller that must know after an `await` whether a reset happened. */
  current(): number {
    return this.generation
  }

  /** Is `generation` still the gate's? False once any reset has happened since it was taken. */
  isCurrent(generation: number): boolean {
    return generation === this.generation
  }

  /** Should this module be asked again? */
  due(module: string, now: number): boolean {
    const held = this.held.get(module)
    return held === undefined || this.dirty.has(module) || now - held.at >= MAX_AGE_MS
  }

  /** Has a cursor marked this module since its last fetch began? */
  isDirty(module: string): boolean {
    return this.dirty.has(module)
  }

  /** A fetch is starting: the mark is consumed, and a cursor during the fetch re-marks it. The
   *  answer is the generation to hand back to `took`. */
  begin(module: string): number {
    this.dirty.delete(module)
    return this.generation
  }

  /**
   * What the fetch got. `null` (the engine could not serve) holds nothing, so it is asked again.
   *
   * FALSE MEANS "DO NOT KEEP THIS ANSWER", in two cases: the world changed hands while it was in
   * flight, or it is OLDER than what is already held (two fetches of one module can land out of
   * order). `isCurrent(generation)` tells the two apart.
   */
  took(module: string, seq: number | null, now: number, generation: number): boolean {
    if (generation !== this.generation) return false
    if (seq === null) {
      this.held.delete(module)
      return true
    }
    const held = this.held.get(module)
    if (held !== undefined && seq < held.seq) return false
    this.held.set(module, { seq, at: now })
    return true
  }
}
