// A REJECTED COMBAT SNAPSHOT REQUEST - `src/renderer/src/features/combat/combatFetchHealth.ts`.
//
// `useCombat` used to `void tick()`: a rejected `getCombatSnapshot` was swallowed, the snapshot
// stayed null, and null draws as "Reading log..." forever. This is the count that ends that.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  COMBAT_FETCH_FAIL_LIMIT,
  COMBAT_FETCH_FAILED,
  COMBAT_FETCH_OK,
  combatFetchFailed,
  combatFetchOutcome,
  type CombatFetchHealth
} from '../src/renderer/src/features/combat/combatFetchHealth'

function run(outcomes: boolean[]): { health: CombatFetchHealth; records: string[] } {
  let health = COMBAT_FETCH_OK
  const records: string[] = []
  for (const ok of outcomes) {
    const { next, record } = combatFetchOutcome(health, ok)
    health = next
    if (record !== null) records.push(record)
  }
  return { health, records }
}

test('A RUN OF REJECTIONS BECOMES AN ERROR STATE at the limit, and not before', () => {
  const below = run(Array<boolean>(COMBAT_FETCH_FAIL_LIMIT - 1).fill(false))
  assert.equal(combatFetchFailed(below.health), false, 'a few misses are still loading')
  const at = run(Array<boolean>(COMBAT_FETCH_FAIL_LIMIT).fill(false))
  assert.equal(combatFetchFailed(at.health), true)
  // Recorded twice: the first failure and the crossing. Never per poll.
  const many = run(Array<boolean>(100).fill(false))
  assert.equal(many.records.length, 2)
  assert.match(many.records[1] ?? '', new RegExp(`${String(COMBAT_FETCH_FAIL_LIMIT)} times in a row`))
})

test('ONE ANSWER CLEARS IT, and a recovery after the error is recorded', () => {
  const r = run([...Array<boolean>(COMBAT_FETCH_FAIL_LIMIT + 2).fill(false), true])
  assert.equal(combatFetchFailed(r.health), false)
  assert.equal(r.health.failures, 0)
  assert.match(r.records.at(-1) ?? '', /answered again after 7 failures/)
  // A blip below the limit recovers silently.
  const blip = run([false, true])
  assert.deepEqual(blip.records, ['the combat snapshot request failed'])
})

test('the error card says what happened in fixed words', () => {
  assert.equal(COMBAT_FETCH_FAILED.reason, 'not-answering')
  assert.doesNotMatch(COMBAT_FETCH_FAILED.detail, /—|`/)
})
