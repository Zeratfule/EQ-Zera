// The wiki's daily data file, cut down (src/main/wikiDataExtract.ts). Rows are shaped like the real
// file's of 2026-12-31. The download, checksum and worker are tests/e2e/wiki-data.e2e.mts.
//
// Run: `npm test`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractWikiData, pickWikiMob, type RawWikiData } from '../src/main/wikiDataExtract'

const raid = { raidInstance: true, zone: "Karnor's Castle" }
const RAW: RawWikiData = {
  items: [
    {
      name: 'Drolvarg Warbow',
      wikiTitle: 'Drolvarg Warbow',
      era: 'Kunark',
      displayLines: ['Lore Equipped, No Trade, Quest', 'Slot: RANGE', 'STR: +7 STA: +5'],
      dropSources: [{ zone: "Karnor's Castle", name: 'Watch Captain Troveg' }, { zone: '', name: 'Venril Sathir' }],
      iconId: 597
    },
    { name: 'Curio of Rage', displayLines: ['No Trade'], dropSources: [{ name: 'Mortiferous Protector (Raid)' }, { name: 'Atrox Protector' }] },
    { name: 'Bone Chips', displayLines: ['Quest'], dropSources: [{ name: 'a skeleton' }] }
  ],
  npcs: [
    { name: 'Watch Captain Troveg', wikiTitle: 'Watch Captain Troveg', levelMin: 0, levelMax: 0, ...raid },
    { name: 'Venril Sathir', wikiTitle: 'Venril Sathir', levelMin: 65, levelMax: 65, raidInstance: true, zone: "Veeshan's Peak", spellLoot: ['Spell: Dictate'] },
    { name: 'Mortiferous Protector (Raid)', wikiTitle: 'Mortiferous Protector (Raid)', ...raid },
    { name: 'Mortiferous Protector', wikiTitle: 'Mortiferous Protector', levelMin: 55, levelMax: 55, zone: 'Howling Stones' },
    { name: 'Atrox Protector', wikiTitle: 'Atrox Protector', ...raid },
    { name: 'a skeleton', wikiTitle: 'A skeleton', levelMin: 1, levelMax: 3, zone: 'Najena' }
  ]
}
const data = extractWikiData(RAW, {
  items: new Set(['bone chips']),
  mobs: new Set(['venril sathir', 'mortiferous protector', 'a skeleton'])
})

test('kept: what the shipped corpus lacks, and every raid mob even when it has one', () => {
  assert.deepEqual(Object.keys(data.items), ['drolvarg warbow', 'curio of rage'])
  assert.deepEqual(Object.keys(data.mobs).sort(), [
    'atrox protector',
    'mortiferous protector (raid)',
    'venril sathir',
    'watch captain troveg'
  ])
})

test('an item reads like one of the shipped pages', () => {
  const bow = data.items['drolvarg warbow']
  assert.equal(bow.lore, true)
  assert.equal(bow.quest, true)
  assert.equal(bow.eraTag, 'Kunark')
  assert.equal(bow.stats?.slot, 'RANGE')
  assert.deepEqual(bow.dropsFrom, [{ mob: 'Watch Captain Troveg', zone: "Karnor's Castle" }, { mob: 'Venril Sathir' }])
  assert.equal(data.items['curio of rage'].lore, false)
})

test("a mob's drops are its items' sources plus its spells, and an unstated level stays unstated", () => {
  const vs = pickWikiMob(data, ['Venril Sathir'], true)
  assert.equal(vs?.zone, "Veeshan's Peak")
  assert.equal(vs?.levelText, '65')
  assert.deepEqual(vs?.dropsWiki?.map((d) => d.item), ['Drolvarg Warbow', 'Spell: Dictate'])
  assert.equal(pickWikiMob(data, ['Watch Captain Troveg'], true)?.levelText, undefined)
  assert.equal(pickWikiMob(data, ['a skeleton'], false), null)
})

test('a raid fight of several mobs is one page, and finds the "(Raid)" twin of a normal mob', () => {
  const fight = pickWikiMob(data, ['Mortiferous Protector', 'Praesidium Protector', 'Atrox Protector'], true)
  assert.equal(fight?.raid, true)
  assert.deepEqual(fight?.dropsWiki, [{ item: 'Curio of Rage' }])
  // Conned in Howling Stones, that name is the ordinary golem: the shipped catalog answers for it.
  assert.equal(pickWikiMob(data, ['Mortiferous Protector'], false), null)
})
