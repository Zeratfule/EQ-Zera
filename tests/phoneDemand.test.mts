// phoneDemand.test.mts - WHEN the phone link asks the engine, and WHICH modules (src/main/phone/demand.ts).
//
// Perf plan M1/E2 (2026-12-03): the phone beats used to run whenever the switch was on, phone or
// no phone, at 15% of a core in the engine. These pin the two rules that replaced that:
//
//   * THE BEATS FOLLOW THE ROOM'S VIEWER COUNT. They start on the first viewer (once), survive a
//     reload inside the grace, stop GRACE_MS after the last one leaves, and stop at once when the
//     feature is switched off.
//   * A MODULE IS RE-ASKED ONLY WHEN IT MOVED: a cursor above the held seq, nothing held, or a held
//     answer past MAX_AGE_MS. A cursor that lands during a fetch is not lost, and a reply from the
//     world before a reset is dropped.
//
// Plus the desk's half: it reports viewer counts on change, and 0 when its socket closes.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CursorGate, GRACE_MS, MAX_AGE_MS, createPhoneDemand } from '../src/main/phone/demand'
import { createDesk, type DeskSocket, type DeskSocketHandlers } from '../src/main/phone/desk'
import { mintPairing } from '../src/main/phone/crypto'

class Clock {
  now = 0
  private queue: { at: number; fn: () => void; dead: boolean }[] = []
  timer = (fn: () => void, ms: number): (() => void) => {
    const entry = { at: this.now + ms, fn, dead: false }
    this.queue.push(entry)
    return () => {
      entry.dead = true
    }
  }
  advance(ms: number): void {
    const target = this.now + ms
    for (;;) {
      const due = this.queue.filter((e) => !e.dead && e.at <= target).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      due.dead = true
      this.now = due.at
      due.fn()
    }
    this.now = target
  }
}

function demandOn(clock: Clock): { calls: string[]; demand: ReturnType<typeof createPhoneDemand> } {
  const calls: string[] = []
  const demand = createPhoneDemand({
    setTimer: clock.timer,
    start: () => calls.push('start'),
    stop: () => calls.push('stop')
  })
  return { calls, demand }
}

test('nothing runs until a viewer attaches, and the first one starts the beats once', () => {
  const clock = new Clock()
  const { calls, demand } = demandOn(clock)
  demand.viewers(0)
  clock.advance(GRACE_MS * 2)
  assert.deepEqual(calls, [])
  demand.viewers(1)
  demand.viewers(2)
  assert.deepEqual(calls, ['start'])
  assert.equal(demand.running(), true)
})

test('the beats stop GRACE_MS after the last viewer leaves, and a return inside the grace keeps them', () => {
  const clock = new Clock()
  const { calls, demand } = demandOn(clock)
  demand.viewers(1)
  demand.viewers(0)
  clock.advance(GRACE_MS - 1)
  demand.viewers(1)
  clock.advance(GRACE_MS * 2)
  assert.deepEqual(calls, ['start'], 'a reload inside the grace never stopped them')
  demand.viewers(0)
  clock.advance(GRACE_MS - 1)
  assert.equal(demand.running(), true)
  clock.advance(1)
  assert.deepEqual(calls, ['start', 'stop'])
  assert.equal(demand.running(), false)
})

test('switching the feature off stops them at once, grace or not', () => {
  const clock = new Clock()
  const { calls, demand } = demandOn(clock)
  demand.viewers(1)
  demand.viewers(0)
  demand.halt()
  clock.advance(GRACE_MS * 2)
  assert.deepEqual(calls, ['start', 'stop'])
})

test('a module is due when nothing is held, when a cursor moved past it, or when it aged out', () => {
  const gate = new CursorGate()
  assert.equal(gate.due('loot', 0), true, 'nothing held yet')
  const g = gate.begin('loot')
  assert.equal(gate.took('loot', 10, 0, g), true)
  assert.equal(gate.due('loot', 1), false, 'held, and nothing said it moved')
  gate.note('loot', 10)
  assert.equal(gate.due('loot', 1), false, 'a cursor at the held seq is not a move')
  gate.note('loot', 11)
  assert.equal(gate.due('loot', 1), true, 'a cursor above it is')
  gate.took('loot', 11, 2, gate.begin('loot'))
  assert.equal(gate.due('loot', 2 + MAX_AGE_MS - 1), false)
  assert.equal(gate.due('loot', 2 + MAX_AGE_MS), true, 'the backstop')
})

test('a cursor that lands during a fetch is not lost, and a failed fetch holds nothing', () => {
  const gate = new CursorGate()
  gate.took('kills', 5, 0, gate.begin('kills'))
  gate.note('kills', 6)
  const g = gate.begin('kills')
  gate.note('kills', 7) // arrives while the fetch is in flight
  gate.took('kills', 6, 1, g)
  assert.equal(gate.due('kills', 1), true, 'the in-flight cursor re-marked it')
  gate.took('kills', null, 2, gate.begin('kills'))
  assert.equal(gate.due('kills', 2), true, 'the engine could not serve, so ask again')
})

test('a reply from before a world change is dropped, and the reset makes everything due', () => {
  const gate = new CursorGate()
  gate.took('buffs', 100, 0, gate.begin('buffs'))
  const g = gate.begin('coin')
  gate.reset()
  assert.equal(gate.took('coin', 50, 1, g), false, 'the old world answered; the caller drops it')
  assert.equal(gate.due('coin', 1), true)
  assert.equal(gate.due('buffs', 1), true)
})

test('a reset tells its one listener, after the gate is already cleared', () => {
  const gate = new CursorGate()
  gate.took('loot', 3, 0, gate.begin('loot'))
  const seen: boolean[] = []
  gate.onReset(() => seen.push(gate.due('loot', 0)))
  gate.reset()
  gate.onReset(null)
  gate.reset()
  assert.deepEqual(seen, [true])
})

class FakeSocket implements DeskSocket {
  constructor(readonly handlers: DeskSocketHandlers) {}
  send(): void {
    /* frames are phoneDesk.test.mts's business */
  }
  close(): void {
    this.handlers.onClose()
  }
}

test('the desk reports the viewer count on change, and 0 when its socket closes', async () => {
  const clock = new Clock()
  const heard: number[] = []
  let socket: FakeSocket | null = null
  const desk = createDesk({
    socket: (_url, _protocols, handlers) => (socket = new FakeSocket(handlers)),
    now: () => clock.now,
    setTimer: clock.timer,
    socketUrl: (room) => `wss://example.invalid/${room}`,
    createRoom: () => Promise.resolve(true),
    deleteRoom: () => Promise.resolve(),
    channels: () => ({}) as never,
    savePairing: () => undefined,
    onViewers: (n) => heard.push(n)
  })
  await desk.start(mintPairing())
  const live = socket as FakeSocket | null
  assert.ok(live)
  live.handlers.onMessage('{"t":"v","n":1}')
  live.handlers.onMessage('{"t":"v","n":1}')
  live.handlers.onMessage('{"t":"v","n":2}')
  live.handlers.onClose()
  desk.stop()
  assert.deepEqual(heard, [1, 2, 0], 'a repeated count is not news, and a close is a zero')
})
