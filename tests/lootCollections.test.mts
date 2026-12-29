// Armor routed to the Collections window is loot you still have: it counts as held and as owned.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeHeldCounts } from '../src/renderer/src/features/posky/heldCounts'
import { isAcquisition, isKept } from '../src/shared/lootDisposition'
import type { LootEvent } from '../src/shared/types'

test('a drop stored in collections is an acquisition, kept, and held', () => {
  const row = { ts: 1, item: 'Legionnaire Scale Helm', disposition: 'collection' } as LootEvent
  assert.equal(isAcquisition(row), true)
  assert.equal(isKept(row), true)
  assert.deepEqual(Object.values(computeHeldCounts([row])), [1])
})
