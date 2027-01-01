// QUEST GUIDE (quest guide wave, 2026-12-09): src/shared/questGuide.ts — the next step, what each
// step needs, what is still needed by zone, and the zones "Show on map" opens — driven against the
// REAL committed catalog, the questLocations.test.mts rule (a toy catalog would pass while the real
// one regressed). Plus the stale-loc rule on the map's quest pin layer (shared/questMapPins.ts).
//
// Run: `npm test`.

import test from 'node:test'
import assert from 'node:assert/strict'
import questsJson from '../src/renderer/src/data/eqlegends/quests.json'
import mobsJson from '../src/renderer/src/data/eqlegends/mobs.json'
import type { MobData, QuestData, QuestEntry } from '../src/shared/types'
import { buildMobIndex, questLocations, type QuestLocations } from '../src/shared/questLocations'
import { questPinsInZone } from '../src/shared/questMapPins'
import {
  beyondChips,
  itemNeed,
  namesItem,
  nextStepIndex,
  questMapZones,
  stepItemNames,
  stepNeeds,
  stepZone,
  stepZoneOrTrail,
  stillNeeded,
  UNKNOWN_SOURCE,
  type GuideCtx
} from '../src/shared/questGuide'
import { isStaleLoc } from '../src/shared/questStaleLocs'
import { receivesItem } from '../src/shared/questStepSources'
import { questItemKey } from '../src/shared/questIndex'

const quests = (questsJson as unknown as QuestData).quests
const mobs = (mobsJson as unknown as MobData).mobs
const index = buildMobIndex(mobs, quests.map((q) => q.page))
const byName = (name: string): QuestEntry => {
  const q = quests.find((x) => x.name === name)
  assert.ok(q, name)
  return q
}
const HBT = byName('Hate, Betrayal, and Trust')
const hbtLocs = questLocations(HBT, index)
const ctx = (quest: QuestEntry, locs: QuestLocations, held: (i: string) => boolean = () => false): GuideCtx => ({ quest, locs, lookup: index, held })

test('nextStepIndex: the first step not done, null when all are or there are none', () => {
  assert.equal(nextStepIndex(0, () => false), null)
  assert.equal(nextStepIndex(4, () => false), 0)
  assert.equal(nextStepIndex(4, (i) => i < 2), 2)
  assert.equal(nextStepIndex(4, (i) => i !== 3), 3)
  assert.equal(nextStepIndex(4, () => true), null)
})

test('namesItem: the full name as whole words, case aside; a fragment is not a name', () => {
  assert.ok(namesItem('Loot the Ancient Signet Ring of House Everling from him.', 'Ancient Signet Ring of House Everling'))
  assert.ok(namesItem('loot the peerless sapphire.', 'Peerless Sapphire'))
  assert.ok(!namesItem('Give the sapphire to Ozval.', 'Peerless Sapphire'))
  assert.ok(!namesItem('Bone Chipsets', 'Bone Chips'))
  assert.ok(!namesItem('anything', 'ab'))
})

test('"Hate, Betrayal, and Trust": each step names the items its words carry, in order', () => {
  assert.deepEqual(stepItemNames(HBT, 1), ['Ancient Signet Ring of House Everling'])
  assert.deepEqual(stepItemNames(HBT, 2), ['Peerless Sapphire'])
  assert.deepEqual(stepItemNames(HBT, 3), ['Exquisite Gem Setter'])
  assert.deepEqual(stepItemNames(HBT, 4), [], 'the sapphire is a pronoun, not the name')
  assert.deepEqual(stepItemNames(HBT, 5), ['Blessing of the Betrayer'])
})

test('step needs: the dropper of a named item, and the NPCs a step links with their zone', () => {
  const step1 = stepNeeds(ctx(HBT, hbtLocs), 1)
  const ring = step1.items[0]
  assert.equal(ring.item, 'Ancient Signet Ring of House Everling')
  assert.equal(ring.held, false)
  assert.ok(ring.rows.some((r) => r.mob === 'Corrupted Kedgespawn'), 'the ring drops from Kedgespawn')
  assert.deepEqual(step1.npcs.map((n) => n.name), ['Corrupted Kedgespawn'])
  assert.ok(step1.npcs[0].chips.length >= 1, 'Kedgespawn carries his step chips')

  const step3 = stepNeeds(ctx(HBT, hbtLocs), 3)
  const rylin = step3.npcs.find((n) => n.name === 'Rylin Coil')
  assert.ok(rylin)
  assert.equal(rylin.zone, 'akanon')
  // Zone pages ("Ak'Anon") are links too, but not NPCs.
  assert.ok(!step3.npcs.some((n) => n.name === "Ak'Anon"))
})

test('beyondChips: an NPC the step chips already show is not repeated; items always stay', () => {
  const n = stepNeeds(ctx(HBT, hbtLocs), 1)
  const b = beyondChips(n, hbtLocs.steps[1])
  assert.deepEqual(b.npcs, [])
  assert.equal(b.items.length, n.items.length)
  assert.equal(beyondChips(n, []).npcs.length, n.npcs.length)
})

test('step needs: a held item says so', () => {
  const held = (i: string): boolean => questItemKey(i) === questItemKey('Peerless Sapphire')
  assert.equal(stepNeeds(ctx(HBT, hbtLocs, held), 2).items[0].held, true)
})

test('stepZone: the step chip zone first, then the NPC, then the last zone the step links', () => {
  const at = (i: number): string | undefined => stepZone(HBT, i, hbtLocs, stepNeeds(ctx(HBT, hbtLocs), i))?.zone
  assert.equal(at(0), 'lakenerius')
  assert.equal(at(3), 'akanon')
  // Step 7 places nothing and links Retainer Ozval and Nektropos Castle: a zone, whichever says it.
  assert.ok(at(6) !== undefined)
})

test('stepZoneOrTrail: a step that names no place inherits the last one an earlier step named', () => {
  const needs = (HBT.steps ?? []).map((_, i) => stepNeeds(ctx(HBT, hbtLocs), i))
  assert.equal(stepZoneOrTrail(HBT, 0, hbtLocs, needs)?.zone, 'lakenerius')
  // With no needs for the later steps, step 4 falls back to step 3's Ak'Anon.
  const thin = needs.map((n, i) => (i === 4 ? { items: [], npcs: [] } : n))
  const z = stepZoneOrTrail({ ...HBT, stepLinks: HBT.stepLinks?.map((l, i) => (i === 4 ? [] : l)) }, 4, { ...hbtLocs, steps: hbtLocs.steps.map((c, i) => (i === 4 ? [] : c)) }, thin)
  assert.equal(z?.zone, 'akanon')
  // Nothing anywhere: the start zone.
  const bare: QuestEntry = { name: 'x', page: 'x', startZone: 'Lake Nerius', steps: ['Do it.'] }
  const bareLocs: QuestLocations = { steps: [[]], npcs: [], items: [], groundSpawns: [] }
  assert.equal(stepZoneOrTrail(bare, 0, bareLocs, [{ items: [], npcs: [] }])?.zone, 'lakenerius')
})

test('stillNeeded: held items split out, the rest grouped by where they are best fetched', () => {
  const none = stillNeeded(ctx(HBT, hbtLocs))
  const all = none.groups.flatMap((g) => g.items.map((i) => i.item))
  assert.deepEqual([...all].sort(), [...(HBT.requiredItems ?? [])].sort())
  assert.deepEqual(none.held, [])
  const ringGroup = none.groups.find((g) => g.items.some((i) => i.item === 'Ancient Signet Ring of House Everling'))
  assert.ok(ringGroup?.zone !== undefined, 'the ring is grouped under its dropper zone')
  // The unplaced group, when present, comes last.
  const unknownAt = none.groups.findIndex((g) => g.name === UNKNOWN_SOURCE)
  assert.ok(unknownAt === -1 || unknownAt === none.groups.length - 1)

  const some = stillNeeded(ctx(HBT, hbtLocs, (i) => i === "Peerless Sapphire"))
  assert.deepEqual(some.held, ['Peerless Sapphire'])
  assert.ok(!some.groups.some((g) => g.items.some((i) => i.item === 'Peerless Sapphire')))
})

test('receivesItem: received after a cue is a source; handed over is not', () => {
  assert.ok(receivesItem('Tell Merchant Tyslin "Ozval sent me" to receive the Peerless Sapphire.', 'Peerless Sapphire'))
  assert.ok(!receivesItem('Give the Peerless Sapphire to Retainer Ozval.', 'Peerless Sapphire'))
  const swap = 'Give Telin Darkforest in Burning Wood the Dark Metal Coin to receive Worn Dark Metal Coin.'
  assert.ok(receivesItem(swap, 'Worn Dark Metal Coin'))
  assert.ok(!receivesItem(swap, 'Dark Metal Coin'), 'the coin handed in is not received')
  assert.ok(!receivesItem('Obtain the pouch, then hand the Scribbled Parchment to Anson.', 'Scribbled Parchment'))
  assert.ok(!receivesItem('He gives a sword in exchange for the Rusty Dagger.', 'Rusty Dagger'))
  assert.ok(receivesItem('He hands over the Rusty Dagger in exchange.', 'Rusty Dagger'))
  assert.ok(receivesItem('Do not hide; put the Blessing of the Betrayer in your bags.', 'Blessing of the Betrayer'))
  assert.ok(receivesItem('Loot the Very Large Pelt and take it back to Tynkale.', 'Very Large Pelt'))
})

test('step sources: "Hate, Betrayal, and Trust" gets the items no mob drops from the steps that hand them over', () => {
  const from = (item: string): ReturnType<typeof itemNeed>['from'] => itemNeed(item, ctx(HBT, hbtLocs), false).from
  assert.equal(itemNeed('Ancient Signet Ring of House Everling', ctx(HBT, hbtLocs), false).from, undefined, 'a dropped item keeps its dropper')
  const sapphire = from('Peerless Sapphire')
  assert.equal(sapphire?.step, 2)
  assert.equal(sapphire?.npc, 'Merchant Tyslin')
  assert.ok(sapphire?.chips.some((c) => c.loc?.ns === 107 && c.loc.ew === -438))
  const setter = from('Exquisite Gem Setter')
  assert.equal(setter?.step, 3)
  assert.equal(setter?.npc, 'Rylin Coil')
  assert.equal(setter?.zone?.zone, 'akanon')
  assert.equal(from('Blessing of the Betrayer')?.step, 5)
  // Grouped by those zones; nothing left as "Source not known".
  const still = stillNeeded(ctx(HBT, hbtLocs))
  assert.ok(!still.groups.some((g) => g.name === UNKNOWN_SOURCE), JSON.stringify(still.groups.map((g) => g.name)))
  assert.ok(still.groups.some((g) => g.zone === 'akanon' && g.items.some((i) => i.item === 'Exquisite Gem Setter')))
})

test('step sources: a heading step gives way to the step that says who; a hand-in never sources', () => {
  const rogue = byName('Rogue Epic Quest')
  const locs = questLocations(rogue, index)
  const pouch = itemNeed("Stanos' Pouch", ctx(rogue, locs), false).from
  assert.equal(pouch?.step, 5, 'step 4 is the bare heading "Stage 1: Stanos\' Pouch"')
  assert.equal(pouch?.npc, 'Malka Rale')
  const parchment = itemNeed('Combined Parchment', ctx(rogue, locs), false).from
  assert.equal(parchment?.npc, 'Stanos Herkanor')
  // Across the catalog: a source step never has the item only after a hand-over verb.
  for (const q of quests.slice(0, 300)) {
    const l = questLocations(q, index)
    for (const it of q.requiredItems ?? []) {
      const f = itemNeed(it, ctx(q, l), false).from
      if (f) assert.ok((q.steps ?? [])[f.step].toLowerCase().includes(it.toLowerCase()), `${q.name}: ${it}`)
    }
  }
})

test('questMapZones: every zone with a reliable point, most points first', () => {
  const zones = questMapZones(HBT, hbtLocs)
  const stems = zones.map((z) => z.zone)
  for (const z of ['lakenerius', 'akanon']) assert.ok(stems.includes(z as never), z)
  for (let i = 1; i < zones.length; i++) assert.ok(zones[i - 1].points >= zones[i].points)
  assert.ok(zones.every((z) => z.points >= 1))
})

test('rebuilt zones: no map-zone count and no quest pin for a point from before the rebuild', () => {
  let checked = 0
  for (const q of quests) {
    const locs = questLocations(q, index)
    const stale = [...locs.steps.flat(), ...locs.npcs.flatMap((n) => n.chips)].filter((c) => c.zone !== undefined && c.loc !== undefined && isStaleLoc(c, q.startZone))
    if (stale.length === 0) continue
    checked++
    for (const zone of new Set(stale.map((c) => c.zone))) {
      const pins = questPinsInZone([{ page: q.page, name: q.name, locs, startZone: q.startZone }], zone)
      for (const c of stale.filter((s) => s.zone === zone)) {
        assert.ok(!pins.some((p) => Math.round(p.loc.ns) === Math.round(c.loc?.ns ?? NaN) && Math.round(p.loc.ew) === Math.round(c.loc?.ew ?? NaN)), `${q.name}: stale pin at ${JSON.stringify(c.loc)}`)
      }
      assert.ok(!questMapZones(q, locs).some((z) => z.zone === zone), `${q.name}: ${String(zone)} counted`)
    }
    if (checked >= 10) break
  }
  assert.ok(checked > 0, 'the catalog has quests with points in a rebuilt zone')
})

test('every quest: the guide never throws and every step has a needs entry', () => {
  for (const q of quests) {
    const locs = questLocations(q, index)
    const c = ctx(q, locs)
    for (let i = 0; i < (q.steps ?? []).length; i++) {
      const n = stepNeeds(c, i)
      stepZone(q, i, locs, n)
    }
    stillNeeded(c)
    questMapZones(q, locs)
  }
})
