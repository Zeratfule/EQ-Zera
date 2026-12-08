// EPIC GUIDES (Rulers of Kunark, 2026-12-08): the Quests tab's one-row-per-class list. Every class is
// listed, the character's own first, and a class whose epic has no wiki page says so in place.
//
// Run: `npm test`.

import test from 'node:test'
import assert from 'node:assert/strict'
import type { QuestEntry } from '../src/shared/types'
import { CLASS_NAMES } from '../src/shared/questIndex'
import { epicClassOf, epicGuides } from '../src/renderer/src/features/quests/epicGuides'
import { QUEST_CATALOG } from '../src/renderer/src/features/quests/questSearch'

test('the page title names the class, in any of its spellings', () => {
  assert.equal(epicClassOf('Shadow Knight Epic Quest'), 'Shadow Knight')
  assert.equal(epicClassOf('Shadowknight Epic Quest'), 'Shadow Knight')
  assert.equal(epicClassOf('Berserker Epic Quest'), 'Berserker')
  assert.equal(epicClassOf('Monk Shackle Quests'), null)
  assert.equal(epicClassOf('Epic 1.0 Checklist by Zones'), null)
})

test('all 16 classes, the loadout first, a missing page is a row with no quest', () => {
  const cat: QuestEntry[] = [
    { name: 'Cleric Epic Quest', page: 'Cleric Epic Quest' },
    { name: 'Warrior Epic Quest', page: 'Warrior Epic Quest' }
  ]
  const rows = epicGuides(cat, ['WAR', 'BST'])
  assert.equal(rows.length, 16)
  assert.deepEqual(
    rows.slice(0, 2).map((r) => [r.cls, r.mine, r.quest?.page ?? null]),
    [
      ['Beastlord', true, null],
      ['Warrior', true, 'Warrior Epic Quest']
    ]
  )
  assert.equal(rows.find((r) => r.cls === 'Cleric')?.quest?.page, 'Cleric Epic Quest')
  assert.deepEqual(
    epicGuides(cat, []).map((r) => r.cls),
    [...CLASS_NAMES],
    'no loadout: the class order'
  )
})

test('the committed catalog: 15 epics, the Beastlord one still unwritten on the wiki', () => {
  const rows = epicGuides(QUEST_CATALOG, [])
  assert.deepEqual(
    rows.filter((r) => r.quest === null).map((r) => r.cls),
    ['Beastlord']
  )
  // The shortest is the Paladin epic's 19-line checklist (it builds on the Fiery Avenger quest).
  for (const r of rows) if (r.quest) assert.ok((r.quest.steps?.length ?? 0) >= 15,`${r.cls}: ${String(r.quest.steps?.length ?? 0)} steps`)
  const berserker = rows.find((r) => r.cls === 'Berserker')?.quest
  assert.equal(berserker?.startZone, 'Lake of Ill Omen')
  assert.deepEqual(berserker?.classes, ['Berserker'])
})
