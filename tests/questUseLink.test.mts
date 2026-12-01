// CLICKABLE "USED IN QUEST" CHIPS (owner, 2026-12-01). `src/shared/questUseLink.ts` decides which
// page of the app a quest use opens - the Quests catalog or the Sky tracker - or that it opens
// nothing. Pinned over named uses and measured over every use the item corpus can produce.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import itemsJson from '../src/main/data/items.json'
import questsJson from '../src/renderer/src/data/eqlegends/quests.json'
import poskyJson from '../src/renderer/src/data/eqlegends/posky.json'
import { buildQuestItemIndex } from '../src/main/questItemIndex'
import { buildQuestLinkIndex, foldQuestTitle, questUseTarget } from '../src/shared/questUseLink'
import type { ItemQuestUse, PoskyData, QuestData } from '../src/shared/types'

const QUESTS = questsJson as unknown as QuestData
const POSKY = poskyJson as unknown as PoskyData
const IDX = buildQuestLinkIndex(QUESTS, POSKY)

test('titles fold case, underscores and whitespace', () => {
  assert.equal(foldQuestTitle('  The_Torrid   Corruptor '), 'the torrid corruptor')
})

test('a wiki use naming a catalog page opens that page (Torrid Corruptor)', () => {
  const u: ItemQuestUse = { quest: 'The Torrid Corruptor', page: 'The Torrid Corruptor', source: 'wiki' }
  assert.deepEqual(questUseTarget(u, IDX), { kind: 'quests', page: 'The Torrid Corruptor' })
})

test('a catalog use always opens its own page', () => {
  const q = QUESTS.quests[0]
  const u: ItemQuestUse = { quest: q.name, page: q.page, source: 'quests', role: 'required' }
  assert.deepEqual(questUseTarget(u, IDX), { kind: 'quests', page: q.page })
})

test('a " Quests" suffix the catalog does not carry is dropped (Trooper Scale Armor)', () => {
  const u: ItemQuestUse = { quest: 'Trooper Scale Pauldron', page: 'Trooper Scale Armor Quests', source: 'wiki' }
  assert.deepEqual(questUseTarget(u, IDX), { kind: 'quests', page: 'Trooper Scale Armor' })
})

test('Sky uses open the tracker on the quest, from both the dataset and the wiki', () => {
  const sky: ItemQuestUse = { quest: 'Bard · Bard Test of Brass', page: 'Plane of Sky', source: 'posky' }
  assert.deepEqual(questUseTarget(sky, IDX), { kind: 'posky', key: 'Bard::Bard Test of Brass' })
  const wiki: ItemQuestUse = { quest: 'Bard Test of Brass', page: 'Plane of Sky#Bard Tests', source: 'wiki' }
  assert.deepEqual(questUseTarget(wiki, IDX), { kind: 'posky', key: 'Bard::Bard Test of Brass' })
})

test('a use naming an NPC, a zone or a guide section opens nothing', () => {
  for (const [quest, page] of [
    ['Casalen', 'Casalen'],
    ['Rathe Mountains', 'Rathe Mountains'],
    ['HOT Named)', 'HOT Mobs Guide#Named Mobs']
  ]) {
    assert.equal(questUseTarget({ quest, page, source: 'wiki' }, IDX), null, quest)
  }
})

/** Every Sky use exactly as main builds it (`itemLookup.ts poskyByItem`). */
function poskyUses(): ItemQuestUse[] {
  return POSKY.quests.map((q) => ({ quest: `${q.className} · ${q.name}`, page: q.source, source: 'posky', giver: q.giver }))
}

test('corpus: how many quest uses open a page', () => {
  const items = (itemsJson as unknown as { items: Record<string, { questUses?: ItemQuestUse[] }> }).items
  const wiki = Object.values(items).flatMap((i) => i.questUses ?? [])
  const catalog = [...buildQuestItemIndex(QUESTS).values()].flat()
  const sky = poskyUses()
  const rate = (uses: ItemQuestUse[]): number => uses.filter((u) => questUseTarget(u, IDX) !== null).length
  const [w, c, s] = [rate(wiki), rate(catalog), rate(sky)]
  console.log(`quest uses that link: wiki ${w}/${wiki.length}; catalog ${c}/${catalog.length}; sky ${s}/${sky.length}`)
  assert.equal(c, catalog.length, 'every catalog-built use must link')
  assert.equal(s, sky.length, 'every Sky use must link')
  assert.ok(w / wiki.length >= 0.8, `wiki ${w}/${wiki.length}`)
})
