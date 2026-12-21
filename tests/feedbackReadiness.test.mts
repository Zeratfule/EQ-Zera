// IS THE ENGINE READING THIS LOG, on a bug report - `src/shared/feedbackReadiness.ts`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateEnv } from '../src/shared/feedback'
import {
  formatReadiness,
  readinessKb,
  readinessReason,
  validateReadiness
} from '../src/shared/feedbackReadiness'

const BLOCK = { reason: 'notLive', engineLive: false, attached: true, logKb: 9_437_184, banner: 'folding' }

test('the block round-trips, field by field, and nothing else rides', () => {
  const v = validateReadiness({ ...BLOCK, logPath: 'C:/secret/eqlog_X_y.txt' })
  assert.ok(v.ok)
  assert.deepEqual(v.value, BLOCK)
  assert.deepEqual(validateReadiness(undefined), { ok: true, value: null })
})

test('a malformed block is a named 400', () => {
  for (const bad of [
    { ...BLOCK, reason: 'refused' },
    { ...BLOCK, banner: 'spinning' },
    { ...BLOCK, engineLive: 'no' },
    { ...BLOCK, logKb: 1.5 },
    { ...BLOCK, logKb: -1 }
  ]) {
    const v = validateReadiness(bad)
    assert.equal(v.ok, false, JSON.stringify(bad))
  }
})

test('it is additive on env and reads as one line', () => {
  const env = {
    appVersion: '1.31.17',
    channel: 'prod',
    updateChannel: 'stable',
    platform: 'win32',
    osRelease: '10.0.26100',
    arch: 'x64',
    electron: '37.0.0',
    chrome: '138.0.0',
    node: '22.0.0'
  }
  const without = validateEnv(env)
  assert.ok(without.ok)
  assert.equal('readiness' in without.value, false)
  const withIt = validateEnv({ ...env, readiness: BLOCK })
  assert.ok(withIt.ok)
  assert.deepEqual(withIt.value.readiness, BLOCK)
  assert.equal(
    formatReadiness(BLOCK),
    'Engine readiness: notLive, live no, attached yes, log 9,437,184 KB, banner folding'
  )
  assert.equal(readinessKb(null), undefined)
  assert.equal(readinessKb(2048), 2)
  assert.equal(readinessReason('timedOut'), null)
  assert.equal(readinessReason('ok'), 'ok')
})
