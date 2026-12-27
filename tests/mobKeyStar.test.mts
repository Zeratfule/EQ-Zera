// mobKeyStar.test.mts - the client's `*` on quest spawns (December 2026) is not part of a mob's
// identity: `*Zordak Ragefire` is the Zordak Ragefire the wiki, the catalog and the Mobs tab know.
// The engine's twin is pinned beside its own mob_key (engine/crates/fold/src/modules/consider/tests.rs).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { killIndex, killsFor, type KillMap } from '../src/shared/kills'
import { mobKey } from '../src/shared/mobKey'

test('a leading star is dropped, wherever the rest of the key goes', () => {
  assert.equal(mobKey('*Zordak Ragefire'), 'zordak ragefire')
  assert.equal(mobKey(' *Maligar`s Enraged Dopplganger (2) '), "maligar's enraged dopplganger")
  assert.equal(mobKey('*a plasmatic priest'), mobKey('a plasmatic priest'))
  assert.equal(mobKey('Old Used Robe*'), 'old used robe*', 'only a leading one')
})

test('a kill of the starred spawn counts for the catalog mob, together with any unstarred ones', () => {
  const kill = (display: string, count: number): KillMap[string] => ({ display, lastTs: count, tiers: { 0: { count, instances: {} } } }) as unknown as KillMap[string]
  const index = killIndex({ '*zordak ragefire': kill('*Zordak Ragefire', 1), 'zordak ragefire': kill('Zordak Ragefire', 2) })
  assert.ok(killsFor(index, 'Zordak Ragefire'), 'found under the name the Mobs tab asks with')
  assert.equal(Object.keys(index).length, 1)
})
