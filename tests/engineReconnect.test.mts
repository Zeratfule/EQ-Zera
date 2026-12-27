// engineReconnect.test.mts - a live engine whose connection dropped is dialled again
// (src/main/dataServer/reconnect.ts), and an answer the size of a long log's loot history is read
// rather than hung up on (src/shared/dataServer/ndjson.ts). Both halves of the "Reading log..."
// report: 8.7 MB of loot met an 8 MB limit, and nothing ever reconnected.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createReconnector, dropCode, RECONNECT_FIRST_MS, RECONNECT_HEALTHY_MS, RECONNECT_MAX_MS } from '../src/main/dataServer/reconnect'
import type { ConnectionState, StateListener } from '../src/shared/dataServer/client'
import { EngineError } from '../src/shared/dataServer/ops'
import { createNdjsonTransport, encodeLine, LineDecoder } from '../src/shared/dataServer/ndjson'
import { TransportError } from '../src/shared/dataServer/transport'

const settle = (): Promise<void> => new Promise((r) => setImmediate(r))

function rig(): {
  lines: string[]
  pauses: number[]
  clock: { now: number }
  redials: { n: number }
  fail: (error?: EngineError, mine?: () => boolean) => Promise<void>
  opened: () => void
} {
  const lines: string[] = []
  const pauses: number[] = []
  const clock = { now: 1_000_000 }
  const redials = { n: 0 }
  const reconnector = createReconnector({
    now: () => clock.now,
    rest: async (ms) => {
      pauses.push(ms)
      await settle()
    },
    record: (line) => lines.push(line)
  })
  return {
    lines,
    pauses,
    clock,
    redials,
    opened: () => reconnector.opened(),
    fail: async (error, mine = () => true) => {
      let tell: StateListener = () => undefined
      const client = {
        onState: (l: StateListener): (() => void) => {
          tell = l
          return () => undefined
        }
      }
      reconnector.watch(client, mine, () => (redials.n += 1))
      const states: ConnectionState[] = ['ready', 'failed']
      for (const s of states) tell(s, s === 'failed' ? error : undefined)
      await settle()
      await settle()
    }
  }
}

const tooLarge = new EngineError('unavailable', 'C:\\Users\\Someone\\secret', undefined, new TransportError('frameTooLarge', 'x'))

test('a dropped connection is redialled, and errors.log gets the code and never the message', async () => {
  const r = rig()
  r.opened()
  await r.fail(tooLarge)
  assert.equal(r.redials.n, 1)
  assert.deepEqual(r.pauses, [RECONNECT_FIRST_MS])
  assert.deepEqual(r.lines, ['connection: dropped (frameTooLarge), 1 in a row; reconnecting'])
})

test('repeated drops back off to the cap and are logged at powers of two; a long healthy run starts over', async () => {
  const r = rig()
  for (let i = 0; i < 9; i++) await r.fail()
  assert.equal(r.redials.n, 9)
  assert.equal(r.pauses[1], RECONNECT_FIRST_MS * 2)
  assert.equal(r.pauses.at(-1), RECONNECT_MAX_MS)
  assert.equal(r.lines.length, 4, '1, 2, 4 and 8')
  r.opened()
  r.clock.now += RECONNECT_HEALTHY_MS
  await r.fail()
  assert.equal(r.pauses.at(-1), RECONNECT_FIRST_MS)
})

test('a connection that was replaced is not redialled, before or after the pause', async () => {
  const r = rig()
  await r.fail(tooLarge, () => false)
  assert.deepEqual([r.redials.n, r.pauses.length, r.lines.length], [0, 0, 0])
  let asked = 0
  await r.fail(tooLarge, () => ++asked === 1)
  assert.deepEqual([r.redials.n, r.pauses.length], [0, 1])
})

test('dropCode: a transport code, through the engine error that wraps it, or `lost`', () => {
  assert.equal(dropCode(tooLarge), 'frameTooLarge')
  assert.equal(dropCode(new TransportError('decode', 'x')), 'decode')
  assert.equal(dropCode(new Error('ECONNREFUSED')), 'lost')
  assert.equal(dropCode(undefined), 'lost')
})

test('an answer past the old 8 MB limit arrives whole, in socket-sized pieces', () => {
  const message = { kind: 'reply', rows: Array.from({ length: 120_000 }, (_v, i) => ({ item: `Rusty Long Sword ${String(i)}`, source: 'a decaying skeleton', ts: 1_785_256_161_000 + i })) }
  const wire = encodeLine(message) + encodeLine({ kind: 'after' })
  assert.ok(wire.length > 8 * 1024 * 1024, `${String(wire.length)} characters`)
  let feed: (chunk: string) => void = () => undefined
  const got: unknown[] = []
  const errors: unknown[] = []
  const transport = createNdjsonTransport<unknown, unknown>({ write: () => undefined, onData: (h) => (feed = h), onClose: () => undefined, close: () => undefined })
  transport.onMessage((m) => got.push(m))
  transport.onError((e) => errors.push(e))
  for (let i = 0; i < wire.length; i += 65_536) feed(wire.slice(i, i + 65_536))
  assert.deepEqual(errors, [])
  assert.deepEqual(got, [message, { kind: 'after' }])
})

test('the decoder keeps an unfinished line, and a delimiter that starts a chunk ends it', () => {
  const d = new LineDecoder()
  assert.deepEqual(d.push('ab'), [])
  assert.deepEqual(d.push('cd'), [])
  assert.equal(d.pending, 'abcd')
  assert.deepEqual(d.push('\nef\n\ngh'), ['abcd', 'ef', ''])
  assert.equal(d.pending, 'gh')
  assert.deepEqual(d.push('\n'), ['gh'])
  assert.equal(d.pending, '')
})
