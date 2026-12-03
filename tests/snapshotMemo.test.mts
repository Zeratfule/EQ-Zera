// snapshotMemo.test.mts - ONE ENGINE READ PER MODULE MOVE, SHARED BY EVERY WINDOW
// (src/main/dataServer/snapshotMemo.ts, perf plan R6).
//
// The Run, Farm and XP overlays plus the main window each re-read `loot` and `coin` whole on every
// cursor. The memo makes that one read per move. These pin that it can never hand a window an
// answer older than the cursor it is reacting to, never holds an answer while the engine is not
// serving, and empties on a world change.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SnapshotMemo } from '../src/main/dataServer/snapshotMemo'
import { MAX_AGE_MS } from '../src/main/dataServer/cursorGate'

interface Snap {
  seq: number
  state: string
}

/** A fake engine: each read answers the module's current seq, and can be held open. */
class Engine {
  seq = 1
  reads = 0
  private gates: (() => void)[] = []
  hold = false
  read = (id: string): Promise<Snap | null> => {
    this.reads += 1
    const answer = { seq: this.seq, state: `${id}@${String(this.seq)}` }
    if (!this.hold) return Promise.resolve(answer)
    return new Promise((resolve) => this.gates.push(() => resolve(answer)))
  }
  release(): void {
    for (const g of this.gates.splice(0)) g()
  }
}

const serving = (): boolean => true

test('windows asking with nothing moved share one read', async () => {
  const memo = new SnapshotMemo<Snap>(() => 0)
  const engine = new Engine()
  const a = await memo.get('loot', engine.read, serving)
  const b = await memo.get('loot', engine.read, serving)
  const c = await memo.get('loot', engine.read, serving)
  assert.equal(engine.reads, 1)
  assert.equal(a, b)
  assert.equal(b, c)
})

test('a cursor above the held seq makes the next ask read again, once', async () => {
  const memo = new SnapshotMemo<Snap>(() => 0)
  const engine = new Engine()
  await memo.get('coin', engine.read, serving)
  engine.seq = 2
  memo.note('coin', 2)
  const fresh = await memo.get('coin', engine.read, serving)
  await memo.get('coin', engine.read, serving)
  assert.equal(fresh?.seq, 2)
  assert.equal(engine.reads, 2)
  memo.note('coin', 2)
  await memo.get('coin', engine.read, serving)
  assert.equal(engine.reads, 2, 'a cursor at the held seq is not a move')
})

test('concurrent asks share the read in flight, but not one a newer cursor overtook', async () => {
  const memo = new SnapshotMemo<Snap>(() => 0)
  const engine = new Engine()
  engine.hold = true
  const first = memo.get('loot', engine.read, serving)
  const second = memo.get('loot', engine.read, serving)
  assert.equal(engine.reads, 1, 'shared while nothing moved')
  engine.seq = 5
  memo.note('loot', 5) // a window hears this and asks: it must not get the older read
  const third = memo.get('loot', engine.read, serving)
  assert.equal(engine.reads, 2)
  engine.release()
  assert.equal((await first)?.seq, 1)
  assert.equal((await second)?.seq, 1)
  assert.equal((await third)?.seq, 5)
  engine.hold = false
  assert.equal((await memo.get('loot', engine.read, serving))?.seq, 5)
  assert.equal(engine.reads, 2)
})

test('nothing is held while the engine is not serving, and a not-serving ask empties the memo', async () => {
  const memo = new SnapshotMemo<Snap>(() => 0)
  const engine = new Engine()
  await memo.get('kills', engine.read, serving)
  let up = false
  await memo.get('kills', engine.read, () => up)
  assert.equal(engine.reads, 2, 'not serving always reads through')
  up = true
  await memo.get('kills', engine.read, () => up)
  assert.equal(engine.reads, 3, 'and what was held before it was dropped')
})

test('a world change empties it, and a reply from before the change is not held', async () => {
  const memo = new SnapshotMemo<Snap>(() => 0)
  const engine = new Engine()
  engine.hold = true
  const old = memo.get('loot', engine.read, serving)
  memo.reset()
  engine.release()
  assert.equal((await old)?.seq, 1, 'its caller still gets its answer')
  engine.hold = false
  await memo.get('loot', engine.read, serving)
  assert.equal(engine.reads, 2, 'but nobody else is handed it')
})

test('an out-of-order reply older than the held one is never held over it', async () => {
  const memo = new SnapshotMemo<Snap>(() => 0)
  let release: ((s: Snap) => void) | null = null
  const slow = (): Promise<Snap | null> =>
    new Promise((resolve) => {
      release = resolve
    })
  const oldRead = memo.get('loot', slow, serving) // started first, will answer last
  memo.note('loot', 9) // a cursor overtakes it, so the next ask reads afresh
  const fresh = await memo.get('loot', () => Promise.resolve({ seq: 9, state: 'new' }), serving)
  assert.equal(fresh?.seq, 9)
  ;(release as ((s: Snap) => void) | null)?.({ seq: 5, state: 'old' })
  assert.equal((await oldRead)?.seq, 5, 'its own caller still gets its answer')
  const held = await memo.get('loot', () => Promise.reject(new Error('must not read')), serving)
  assert.equal(held?.state, 'new', 'the newer answer stands')
})

test('a module outside CURSOR_GATED_MODULES (it ages with the clock) is read every time', async () => {
  const memo = new SnapshotMemo<Snap>(() => 0)
  const engine = new Engine()
  await memo.get('buffTimers', engine.read, serving)
  await memo.get('buffTimers', engine.read, serving)
  await memo.get('buffs', engine.read, serving)
  assert.equal(engine.reads, 3)
})

test('a null answer is never held, and an aged answer is read again', async () => {
  let now = 0
  const memo = new SnapshotMemo<Snap>(() => now)
  let reads = 0
  const empty = (): Promise<Snap | null> => {
    reads += 1
    return Promise.resolve(null)
  }
  await memo.get('respawn', empty, serving)
  await memo.get('respawn', empty, serving)
  assert.equal(reads, 2)
  const engine = new Engine()
  await memo.get('deaths', engine.read, serving)
  now = MAX_AGE_MS
  await memo.get('deaths', engine.read, serving)
  assert.equal(engine.reads, 2)
})
