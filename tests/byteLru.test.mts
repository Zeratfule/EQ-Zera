// byteLru.test.mts - the eqModel archive cache's bound (src/main/eqassets/byteLru.ts, perf plan M3).
//
// The cache used to be unbounded; these pin the three properties the bound rests on: the oldest
// goes first, a read refreshes recency, and the newest entry is kept even when it alone is over
// the cap (a request that needs one big archive must get it).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ByteLru } from '../src/main/eqassets/byteLru'

test('evicts the least recently used entries until the byte cap holds', () => {
  const lru = new ByteLru<string>(10)
  lru.set('a', 'A', 4)
  lru.set('b', 'B', 4)
  lru.set('c', 'C', 4)
  assert.equal(lru.get('a'), undefined)
  assert.equal(lru.get('b'), 'B')
  assert.equal(lru.get('c'), 'C')
  assert.equal(lru.bytes(), 8)
})

test('a read refreshes recency, so the entry read survives the next insert', () => {
  const lru = new ByteLru<string>(10)
  lru.set('a', 'A', 4)
  lru.set('b', 'B', 4)
  assert.equal(lru.get('a'), 'A')
  lru.set('c', 'C', 4)
  assert.equal(lru.get('b'), undefined)
  assert.equal(lru.get('a'), 'A')
})

test('the newest entry is kept even when it alone exceeds the cap', () => {
  const lru = new ByteLru<string>(10)
  lru.set('a', 'A', 4)
  lru.set('big', 'BIG', 25)
  assert.equal(lru.get('a'), undefined)
  assert.equal(lru.get('big'), 'BIG')
  assert.equal(lru.size(), 1)
  assert.equal(lru.bytes(), 25)
})

test('null values are cached at zero weight and replacing a key re-weighs it', () => {
  const lru = new ByteLru<string | null>(10)
  lru.set('missing', null, 0)
  assert.equal(lru.get('missing'), null)
  lru.set('a', 'A', 6)
  lru.set('a', 'A2', 3)
  assert.equal(lru.bytes(), 3)
  assert.equal(lru.get('a'), 'A2')
  lru.clear()
  assert.equal(lru.size(), 0)
  assert.equal(lru.bytes(), 0)
})
