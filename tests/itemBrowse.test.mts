// itemBrowse.test.mts — the Items tab's index, search and filters, over the REAL committed corpus
// (src/main/data/items.json). Floors and invariants only: the corpus is rescraped, so no total is
// frozen (AGENTS.md, frozen numbers rot). The named items are long-standing classic pages.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import itemsJson from '../src/main/data/items.json'
import type { ItemDbFile } from '../src/main/itemsDb'
import { buildItemBrowseIndex, eraGroupKey, foldItemText, raceAllows, readRaces } from '../src/main/itemBrowseIndex'
import { REINCARNATION_RACES } from '../src/shared/reincarnation'
import { MAX_BROWSE_ROWS, itemBrowseFacets, nameQuery, nameScore, queryItemBrowse } from '../src/main/itemBrowseQuery'
import {
  EMPTY_ITEM_QUERY,
  ITEM_CATEGORIES,
  NO_ERA,
  RACE_LABEL,
  isEmptyItemQuery,
  pruneItemFilters,
  sanitizeItemFilters,
  sanitizeItemQuery,
  type ItemBrowseQuery
} from '../src/shared/itemBrowse'
import { WEAPON_CATEGORY_MEMBERS } from '../src/shared/planner/weaponType'
import { itemSourceText, itemStatsText, itemTypeText } from '../src/renderer/src/features/items/itemRowText'

const t0 = performance.now()
const INDEX = buildItemBrowseIndex(itemsJson as unknown as ItemDbFile)
const BUILD_MS = performance.now() - t0
const FACETS = itemBrowseFacets(INDEX)

const q = (over: Partial<ItemBrowseQuery>): ItemBrowseQuery => ({ ...EMPTY_ITEM_QUERY, ...over })

test('the index covers the whole corpus, one entry per item key, alphabetical', () => {
  console.log(`    ${String(INDEX.entries.length)} items · built in ${BUILD_MS.toFixed(0)} ms`)
  assert.ok(INDEX.entries.length >= 11_000, `only ${String(INDEX.entries.length)} items`)
  const keys = new Set(INDEX.entries.map((e) => e.row.key))
  assert.equal(keys.size, INDEX.entries.length, 'two entries share an item key')
  for (let i = 1; i < INDEX.entries.length; i++) {
    assert.ok(INDEX.entries[i - 1].fold.localeCompare(INDEX.entries[i].fold) <= 0, `out of order at ${String(i)}`)
  }
})

test('it is wider than the Gear tab: non-equippable items are in it', () => {
  const loose = INDEX.entries.filter((e) => e.row.slots.length === 0).length
  assert.ok(loose >= 3_000, `only ${String(loose)} slotless items`)
})

test('every category the vocabulary names except none is populated, and counts add up to the index', () => {
  const total = FACETS.categories.reduce((n, o) => n + o.count, 0)
  assert.equal(total, INDEX.entries.length, 'every item has exactly one category')
  const present = new Set(FACETS.categories.map((o) => o.value))
  for (const c of ['weapon', 'armor', 'jewelry', 'shield', 'container', 'food', 'quest', 'tradeskill'] as const) {
    assert.ok(present.has(c), `no ${c} items`)
  }
  for (const o of FACETS.categories) assert.ok((ITEM_CATEGORIES as readonly string[]).includes(o.value))
})

test('every facet option is non-empty and its count is what the query returns', () => {
  const checks: [keyof typeof FACETS, keyof ItemBrowseQuery][] = [
    ['categories', 'category'],
    ['slots', 'slot'],
    ['weapons', 'weapon'],
    ['classes', 'cls'],
    ['races', 'race'],
    ['eras', 'era']
  ]
  for (const [facet, field] of checks) {
    const options = FACETS[facet] as { value: string; count: number }[]
    assert.ok(options.length > 0, `${facet} offers nothing`)
    for (const o of options) {
      assert.ok(o.count > 0, `${facet}:${o.value} is empty`)
      const r = queryItemBrowse(INDEX, q({ [field]: o.value }))
      assert.equal(r.total, o.count, `${facet}:${o.value} says ${String(o.count)}, the query finds ${String(r.total)}`)
    }
  }
})

test('the vocabularies have the floors the corpus has always met', () => {
  assert.ok(FACETS.slots.length >= 18, 'all eighteen equip slots appear')
  assert.ok(FACETS.classes.length >= 16, 'all sixteen classes appear')
  assert.ok(FACETS.weapons.length >= 10, 'categories plus at least seven weapon types')
  assert.ok(FACETS.eras.some((o) => o.value === 'classic'), 'a Classic era option')
  assert.ok(FACETS.eras.some((o) => o.value === NO_ERA), 'a no-era option for unbannered pages')
  // EVERY playable race has an option: ALL-race items count for races no page spells out.
  const races = new Set(FACETS.races.map((o) => o.value))
  for (const code of Object.keys(RACE_LABEL)) assert.ok(races.has(code), `no ${RACE_LABEL[code]} option`)
  for (const name of REINCARNATION_RACES) {
    assert.ok(FACETS.races.some((o) => o.label === name), `the race dropdown lacks ${name}`)
  }
  for (const o of FACETS.races) assert.ok(o.count >= 10_000, `${o.label} counts only ${String(o.count)}`)
})

test('the era dropdown merges banner spellings that mean one era, and keeps the ones that differ', () => {
  const eras = new Map(FACETS.eras.map((o) => [o.value, o]))
  // No page carries a Chardok banner since the 2027-01-01 rescrape: the wiki files them all under Kunark.
  assert.ok(!eras.has('chardok'), 'Chardok files under Chardok Revamp')
  assert.ok(!eras.has('epicquests') && eras.has('epics'), 'EpicQuests files under Epics')
  assert.ok(!eras.has('unknown'), 'Unknown files under No era stated')
  assert.equal(eras.get('fearhaterevamp')?.label, 'Fear/Hate Revamp')
  assert.ok(eras.has('fear') || eras.has('hate'), 'Fear/Hate in-era banners stay their own options')
  assert.equal(eraGroupKey('Chardok'), 'chardok revamp')
  assert.equal(eraGroupKey('EpicQuests'), 'epics')
  assert.equal(eraGroupKey('Unknown'), NO_ERA)
  assert.equal(eraGroupKey('kunark'), eraGroupKey('Kunark'))
  assert.equal(eraGroupKey(undefined), NO_ERA)
  // the row keeps the banner verbatim; only the option groups it
  const chardok = INDEX.entries.find((e) => e.row.eraTag === 'Chardok')
  if (chardok !== undefined) assert.equal(chardok.eraKey, 'chardok revamp')
})

test('fixed named items land in the category their page describes', () => {
  const byName = new Map(INDEX.entries.map((e) => [e.row.name, e.row]))
  const expect: [string, string][] = [
    ['Bark Shield', 'shield'],
    ['Buckler', 'shield'],
    ['Backpack', 'container'],
    ['Small Bag', 'container'],
    ['Ration', 'food'],
    ['Rusty Dagger', 'weapon'],
    ['Cloth Cap', 'armor'],
    ['Arrow', 'ammo']
  ]
  for (const [name, category] of expect) assert.equal(byName.get(name)?.category, category, name)
})

test('a stale remembered pick is dropped against the live options, field by field', () => {
  const kept = sanitizeItemFilters({ category: 'weapon', race: 'HUM' })
  assert.equal(pruneItemFilters(kept, FACETS), kept, 'nothing stale ⇒ the same object')
  const stale = { ...kept, era: 'no such era', race: 'ZZZ' }
  assert.deepEqual(pruneItemFilters(stale, FACETS), { ...kept, era: '', race: '' })
})

test('search is case-insensitive, partial-word, and folds apostrophes and backticks', () => {
  const variants = ["innoruuk's", 'INNORUUKS', 'innoruuk`s', 'innoruuk’s']
  const answers = variants.map((text) => queryItemBrowse(INDEX, q({ text })).rows.map((r) => r.name))
  for (const a of answers) {
    assert.ok(a.length > 0, 'no Innoruuk items')
    assert.deepEqual(a, answers[0], 'apostrophe spellings disagree')
  }
  assert.equal(foldItemText("Innoruuk`s  Word!"), 'innoruuks word')
  const partial = queryItemBrowse(INDEX, q({ text: 'rust dag' })).rows.map((r) => r.name)
  assert.ok(partial.includes('Rusty Dagger'), 'partial words find Rusty Dagger')
})

test('an exact name ranks first, then names that start with the query', () => {
  const r = queryItemBrowse(INDEX, q({ text: 'long sword' }))
  assert.equal(r.rows[0].name, 'Long Sword')
  const scores = r.rows.map((row) => {
    const e = INDEX.entries.find((x) => x.row.key === row.key)
    const nq = nameQuery('long sword')
    assert.ok(e !== undefined && nq !== null)
    return nameScore(e, nq) ?? 99
  })
  for (let i = 1; i < scores.length; i++) assert.ok(scores[i - 1] <= scores[i], 'rank order broken')
})

test('a whole-word hit outranks a name that merely starts with, or contains, the text', () => {
  const rows = queryItemBrowse(INDEX, q({ text: 'sword' })).rows.map((r) => r.name)
  const longSword = rows.indexOf('Long Sword')
  assert.ok(longSword >= 0, 'Long Sword found')
  const wholeWord = (n: string): boolean => ` ${foldItemText(n)} `.includes(' sword ')
  const firstPartial = rows.findIndex((n) => !wholeWord(n))
  assert.ok(firstPartial === -1 || longSword < firstPartial, `Long Sword at ${String(longSword)}, first partial at ${String(firstPartial)}`)
  // every whole-word hit precedes every partial one
  const lastWhole = rows.map(wholeWord).lastIndexOf(true)
  assert.ok(firstPartial === -1 || lastWhole < firstPartial, 'tiers interleave')
})

test('the spaceless fallback finds a name typed as one word', () => {
  const r = queryItemBrowse(INDEX, q({ text: 'longsword' }))
  assert.ok(r.rows.some((row) => row.name === 'Long Sword'), '"longsword" finds Long Sword')
})

test('filters combine: a weapon-type filter narrows a name search, and every row obeys both', () => {
  const all = queryItemBrowse(INDEX, q({ text: 'rusty' }))
  const twoHand = queryItemBrowse(INDEX, q({ text: 'rusty', weapon: 'TWO_HAND' }))
  assert.ok(twoHand.total > 0 && twoHand.total < all.total, `${String(twoHand.total)} of ${String(all.total)}`)
  for (const row of twoHand.rows) {
    assert.ok(row.weapon !== undefined && WEAPON_CATEGORY_MEMBERS.TWO_HAND.includes(row.weapon), row.name)
    assert.match(row.name.toLowerCase(), /rusty/)
  }
  const twoHs = queryItemBrowse(INDEX, q({ text: 'rusty', weapon: '2HS', cls: 'WAR' }))
  assert.ok(twoHs.total > 0 && twoHs.total <= twoHand.total)
  for (const row of twoHs.rows) assert.equal(row.weapon, '2HS')
})

test('a slot filter keeps only items worn there; a class filter only items that class can use', () => {
  const head = queryItemBrowse(INDEX, q({ slot: 'HEAD' }))
  assert.ok(head.total > 100)
  for (const row of head.rows) assert.ok(row.slots.includes('HEAD'), row.name)
  const byKey = new Map(INDEX.entries.map((e) => [e.row.key, e]))
  const wiz = queryItemBrowse(INDEX, q({ cls: 'WIZ', category: 'weapon' }))
  for (const row of wiz.rows) assert.ok(byKey.get(row.key)?.classes.has('WIZ'), row.name)
})

test('a weapon row is a weapon, a shield row wears AC in the off hand, a container states capacity', () => {
  for (const row of queryItemBrowse(INDEX, q({ category: 'weapon' })).rows) {
    assert.ok(row.weapon !== undefined || (row.dmg !== undefined && row.delay !== undefined), row.name)
  }
  for (const row of queryItemBrowse(INDEX, q({ category: 'container' })).rows) {
    assert.ok(row.note !== undefined && /capacity|container/i.test(row.note), row.name)
    assert.equal(row.slots.length, 0)
  }
  for (const row of queryItemBrowse(INDEX, q({ category: 'shield' })).rows) {
    assert.ok(row.slots.includes('SECONDARY'), row.name)
  }
})

test('the race reading mirrors the class rule: ALL, a list, an exception list, and NONE', () => {
  assert.ok(raceAllows(readRaces(['ALL']), 'HUM'))
  assert.ok(!raceAllows(readRaces(['NONE']), 'HUM'))
  assert.ok(raceAllows(readRaces(['HUM', 'ELF']), 'ELF'))
  assert.ok(!raceAllows(readRaces(['HUM', 'ELF']), 'DWF'))
  assert.ok(!raceAllows(readRaces(['ALL', 'except', 'IKS']), 'IKS'))
  assert.ok(raceAllows(readRaces(['ALL', 'except', 'IKS']), 'HUM'))
  // `ALL except` with the list missing states nothing usable — never "everyone".
  assert.ok(!raceAllows(readRaces(['ALL', 'except']), 'HUM'))
})

test('the answer is capped but the total is exact, and a blank query lists alphabetically', () => {
  assert.ok(isEmptyItemQuery(EMPTY_ITEM_QUERY))
  const blank = queryItemBrowse(INDEX, EMPTY_ITEM_QUERY)
  assert.equal(blank.total, INDEX.entries.length)
  assert.equal(blank.rows.length, Math.min(MAX_BROWSE_ROWS, INDEX.entries.length))
  assert.equal(blank.rows[0].key, INDEX.entries[0].row.key)
  assert.equal(queryItemBrowse(INDEX, q({ text: 'zzqqxx no such item' })).total, 0)
})

test('a query over the whole corpus is fast enough to run per keystroke', () => {
  const texts = ['a', 'sword', 'rusty dagger', "innoruuk's", 'zzqq']
  const start = performance.now()
  for (const text of texts) queryItemBrowse(INDEX, q({ text, category: 'weapon' }))
  for (const text of texts) queryItemBrowse(INDEX, q({ text }))
  const per = (performance.now() - start) / (texts.length * 2)
  console.log(`    ${per.toFixed(1)} ms per query`)
  assert.ok(per < 50, `${per.toFixed(1)} ms per query`)
})

test('untrusted input degrades to "any", field by field, and never throws', () => {
  for (const bad of [undefined, null, 0, 'x', [], {}, { category: 'nope', slot: 'TAIL', weapon: 7, cls: 'XYZ', race: 'a b', text: 5 }]) {
    assert.deepEqual(sanitizeItemQuery(bad), EMPTY_ITEM_QUERY)
  }
  const good = sanitizeItemQuery({ text: 'rusty', category: 'weapon', slot: 'PRIMARY', weapon: '2HS', cls: 'WAR', race: 'hum', era: 'Classic' })
  assert.deepEqual(good, { text: 'rusty', category: 'weapon', slot: 'PRIMARY', weapon: '2HS', cls: 'WAR', race: 'HUM', era: 'classic' })
  assert.equal('text' in sanitizeItemFilters(good), false)
  assert.equal(sanitizeItemQuery({ text: 'x'.repeat(500) }).text.length, 120)
})

test('a row reads in plain words: kind, key numbers, where it drops', () => {
  const dagger = queryItemBrowse(INDEX, q({ text: 'rusty dagger' })).rows.find((r) => r.name === 'Rusty Dagger')
  assert.ok(dagger !== undefined, 'Rusty Dagger is in the corpus')
  assert.match(itemTypeText(dagger), /^Weapon · 1H Piercing/)
  assert.match(itemStatsText(dagger), /dmg/)
  const dropped = queryItemBrowse(INDEX, q({ category: 'armor' })).rows.find((r) => r.sourceCount > 0)
  assert.ok(dropped !== undefined)
  assert.match(itemSourceText(dropped), /^Drops from /)
})
