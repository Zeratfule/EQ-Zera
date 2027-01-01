// A spell the client renamed is one spell, under either name, in every key the app joins on. Logs keep
// the old name forever, so both have to answer. The engine's half is in engine/crates/eqlog/src/names.rs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import renames from '../src/shared/spellRenames.json'
import { spellCanonKey } from '../src/shared/spellKey'
import { spellLineKey } from '../src/shared/spellLines'
import { timerNameKey } from '../src/shared/buffTimers'
import { loadSpellDb } from '../src/main/data/spellDb'

test('every renamed spell reaches its present record by its old name', () => {
  const db = loadSpellDb()
  for (const [old, now] of Object.entries(renames)) {
    assert.ok(db.byKey.has(now), `${now} is not in the spell catalog`)
    for (const key of [spellCanonKey, spellLineKey, timerNameKey]) assert.equal(key(old), now, `${key.name}(${old})`)
  }
})

test('an old name that is a spell of its own is never renamed', () => {
  const names = new Set(loadSpellDb().spells.map((s) => s.name.toLowerCase()))
  for (const old of Object.keys(renames)) assert.ok(!names.has(old), `${old} is a spell again: drop its row`)
})

test('a backtick, a curly quote and an apostrophe are one letter; the rank still folds', () => {
  for (const name of ['Tunare`s Request', "Tunare's Request", 'Tunare’s Request III']) {
    assert.equal(spellCanonKey(name), "tunare's request")
  }
  assert.equal(spellCanonKey('Slugs Healing VII'), "slug's healing")
  assert.notEqual(spellCanonKey('Slugs Healing'), spellCanonKey('Snails Healing'))
})
