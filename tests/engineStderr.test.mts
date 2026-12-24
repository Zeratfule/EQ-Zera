// THE ENGINE'S OWN REASON, PICKED OUT OF STDERR (KnineDHP, 1.31.20) — `src/main/dataServer/engineStderr.ts`.
//
// A fold that died said why on stderr and nowhere else, so the errors.log a person attached said
// only "refused". These cases pin the shapes that become errors.log lines, and that none of them
// carries a path or the engine's own words.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { engineStderrRecord } from '../src/main/dataServer/engineStderr'

const HOME_LOG = 'C:\\Users\\SomePlayer\\EverQuest\\Logs\\eqlog_Somebody_server.txt'

test('a panic keeps its thread and a short code location', () => {
  assert.equal(
    engineStderrRecord(
      'data-server engine: [z-engine] thread zengine-ingest panicked at crates\\fold\\src\\lane.rs:120:9 (message withheld)'
    ),
    'engine: thread zengine-ingest panicked at fold/src/lane.rs:120'
  )
})

test("a dependency's absolute path is cut to its tail, so the build machine's home never rides", () => {
  const line = engineStderrRecord(
    '[z-engine] thread zengine-ingest panicked at C:\\Users\\runneradmin\\.cargo\\registry\\src\\index\\memchr-2.7.4\\src\\lib.rs:10:5 (message withheld)'
  )
  assert.equal(line, 'engine: thread zengine-ingest panicked at memchr-2.7.4/src/lib.rs:10')
})

test('a panic with no location still names the thread', () => {
  assert.equal(
    engineStderrRecord('[z-engine] thread main panicked (message withheld)'),
    'engine: thread main panicked'
  )
})

test('the ingest PANICKED line is fixed text, never the log path', () => {
  const line = engineStderrRecord(
    `[z-engine] the ingest of ${HOME_LOG} PANICKED; the world is idle and the epoch is untouched`
  )
  assert.equal(line, 'engine: the log read panicked and the engine stopped reading the log')
})

test('an ingest that ended on an I/O error keeps only the OS error number', () => {
  const line = engineStderrRecord(
    `[z-engine] the ingest of ${HOME_LOG} ended: The process cannot access the file because it is being used by another process. (os error 32)`
  )
  assert.equal(line, 'engine: the log read ended on an error (os error 32)')
  assert.equal(
    engineStderrRecord(`[z-engine] the ingest of ${HOME_LOG} ended: stream did not contain valid UTF-8`),
    'engine: the log read ended on an error'
  )
})

test('a stack overflow, which the panic hook never sees, is still caught', () => {
  assert.equal(
    engineStderrRecord("thread 'zengine-ingest' has overflowed its stack"),
    'engine: thread zengine-ingest overflowed its stack'
  )
})

test('ordinary engine chatter is not recorded', () => {
  for (const line of [
    '[z-engine] ingest: spell db ready in 12 ms',
    `[z-engine] no character name in ${HOME_LOG}; the self-referential rules will decline every line`,
    'data-server engine: restarting in 2000 ms (failure 1)',
    ''
  ]) {
    assert.equal(engineStderrRecord(line), null, line)
  }
})

test('no record ever carries a user path', () => {
  const lines = [
    `[z-engine] the ingest of ${HOME_LOG} PANICKED; the world is idle and the epoch is untouched`,
    `[z-engine] the ingest of ${HOME_LOG} ended: oops (os error 5)`
  ]
  for (const l of lines) {
    const r = engineStderrRecord(l)
    assert.ok(r !== null && !r.includes('SomePlayer') && !r.includes('eqlog_'), String(r))
  }
})
