// THE EPICS TAB (Rulers of Kunark, 2026-12-09): the class table, the default class, the reward split,
// the key pieces and the progress line, plus the two facts about the committed catalog the tab leans
// on (15 classes have a wiki walkthrough, Beastlord does not) and that every guide link would open.
//
// Run: `npm test`.

import test from 'node:test'
import assert from 'node:assert/strict'
import type { QuestEntry } from '../src/shared/types'
import { CLASS_NAMES, questItemKey } from '../src/shared/questIndex'
import {
  EPIC_FACTS,
  EQPROGRESSION_EPICS_INDEX,
  defaultEpicClass,
  epicClassOf,
  epicKeyPieces,
  epicQuestsByClass,
  epicReward,
  epicStepSummary,
  keyPiecesHeld,
  myEpicClasses,
  sanitizeEpicClass
} from '../src/shared/epics'
import { allowedExternalUrl } from '../src/main/security'
import { QUEST_CATALOG } from '../src/renderer/src/features/quests/questSearch'

test('every class has a weapon and an eqprogression.com epic 1.0 link the app will open', () => {
  assert.equal(Object.keys(EPIC_FACTS).length, CLASS_NAMES.length)
  for (const cls of CLASS_NAMES) {
    const f = EPIC_FACTS[cls]
    assert.ok(f.weapons.length > 0, cls)
    assert.match(f.guideUrl, /^https:\/\/www\.eqprogression\.com\/[a-z-]+-1-0[a-z-]*\/$|^https:\/\/www\.eqprogression\.com\/cleric-epic-1-0\/$/, cls)
    assert.equal(allowedExternalUrl(f.guideUrl), f.guideUrl, `${f.guideUrl} would not open`)
  }
  assert.equal(allowedExternalUrl(EQPROGRESSION_EPICS_INDEX), EQPROGRESSION_EPICS_INDEX)
  // Scoped per page: the rest of the site stays shut.
  assert.equal(allowedExternalUrl('https://www.eqprogression.com/'), null)
  assert.equal(allowedExternalUrl('https://www.eqprogression.com/bard-class-guides/'), null)
})

test('the committed catalog: all 16 classes have a walkthrough', () => {
  const byClass = epicQuestsByClass(QUEST_CATALOG)
  assert.equal(byClass.size, 16)
  assert.equal(byClass.get('Beastlord')?.page, 'Beastlord Epic Quest')
  for (const [cls, q] of byClass) assert.equal(epicClassOf(q.page), cls)
})

test("each weapon is one the wiki's page names (as a reward, or Berserker's as the item handed in)", () => {
  for (const [cls, q] of epicQuestsByClass(QUEST_CATALOG)) {
    const named = new Set([...(q.rewards ?? []).map((r) => questItemKey(r.name)), ...(q.requiredItems ?? []).map(questItemKey)])
    for (const w of EPIC_FACTS[cls].weapons) assert.ok(named.has(questItemKey(w)), `${cls}: ${w}`)
  }
})

test('the class pick: stored, else the loadout, else the first class; garbage is no pick', () => {
  assert.equal(sanitizeEpicClass('Shadow Knight'), 'Shadow Knight')
  assert.equal(sanitizeEpicClass('shadow knight'), null)
  assert.equal(sanitizeEpicClass(3), null)
  assert.equal(sanitizeEpicClass(null), null)
  assert.equal(defaultEpicClass('Rogue', ['CLR', 'WAR']), 'Rogue')
  assert.equal(defaultEpicClass(null, ['CLR', 'WAR']), 'Cleric')
  assert.equal(defaultEpicClass(null, ['??', 'SHD']), 'Shadow Knight')
  assert.equal(defaultEpicClass(null, []), CLASS_NAMES[0])
  assert.deepEqual(myEpicClasses(['WAR', 'Warrior', 'CLR', 'nope']), ['Warrior', 'Cleric'])
})

test('the reward split never lists the weapon twice', () => {
  const q: QuestEntry = {
    name: 'Ranger Epic Quest',
    page: 'Ranger Epic Quest',
    rewards: [{ name: 'Swiftwind' }, { name: 'Earthcaller' }, { name: 'Ranger Cloak' }, { name: 'ranger cloak' }]
  }
  assert.deepEqual(epicReward('Ranger', q), { weapons: ['Swiftwind', 'Earthcaller'], alongTheWay: ['Ranger Cloak'] })
  assert.deepEqual(epicReward('Beastlord', null), { weapons: ['Claw of the Savage Spirit'], alongTheWay: [] })
})

test('key pieces: required items once each, held where the loot history has them', () => {
  const q: QuestEntry = { name: 'x', page: 'x', requiredItems: ['Torch of Ro', 'Proof of Speed', 'Torch of Ro', ''] }
  assert.deepEqual(epicKeyPieces(q, new Set([questItemKey('Proof of Speed')])), [
    { name: 'Torch of Ro', held: false },
    { name: 'Proof of Speed', held: true }
  ])
  assert.deepEqual(epicKeyPieces(null, new Set()), [])
  assert.equal(keyPiecesHeld(epicKeyPieces(q, new Set([questItemKey('Proof of Speed')]))), 1)
})

test('the progress line', () => {
  assert.deepEqual(epicStepSummary(12, 39), { text: '12 of 39 steps', percent: 31 })
  assert.deepEqual(epicStepSummary(0, 0), { text: '0 of 0 steps', percent: 0 })
  assert.deepEqual(epicStepSummary(50, 39), { text: '39 of 39 steps', percent: 100 })
})
