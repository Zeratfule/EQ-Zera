// The saved half of combined logs (src/shared/combinedLogs.ts): what a stored map may contain, and
// what moving one switch does to it. The merge itself is engine/crates/zengine/tests/combined_logs.rs,
// and the panel is tests/e2e/combined-logs.e2e.mts.
//
// Run: `npm test`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeCombinedLogs, withCombinedLog } from '../src/shared/combinedLogs'

test('a hand-edited or broken map becomes a valid one', () => {
  for (const bad of [undefined, null, 'x', 3, [], ['a']]) assert.deepEqual(sanitizeCombinedLogs(bad), {})
  assert.deepEqual(
    sanitizeCombinedLogs({ a_srv: ['b_srv', 'b_srv', 'a_srv', 4, ''], c_srv: 'b_srv', d_srv: [] }),
    { a_srv: ['b_srv'] }
  )
})

test('a switch belongs to the character it was moved for, and off leaves nothing behind', () => {
  const on = withCombinedLog({}, 'main_srv', 'alias_srv', true)
  assert.deepEqual(on, { main_srv: ['alias_srv'] })
  assert.deepEqual(withCombinedLog(on, 'main_srv', 'alias_srv', true), on)
  const two = withCombinedLog(on, 'alias_srv', 'main_srv', true)
  assert.deepEqual(two, { main_srv: ['alias_srv'], alias_srv: ['main_srv'] })
  assert.deepEqual(withCombinedLog(two, 'main_srv', 'alias_srv', false), { alias_srv: ['main_srv'] })
})
