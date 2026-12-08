// levelingGuideRank.test.mts — the Level Guide's class->role table and its ranking
// (src/shared/levelingGuide/roles.ts, rank.ts). Pure, no window.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLASS_ABBRS, type ClassAbbr } from '../src/shared/classCombo'
import {
  CLASS_ROLES,
  FIRE_NUKERS,
  coverageText,
  roleCoverage,
  unknownSlotsText,
  type TrioSlot
} from '../src/shared/levelingGuide/roles'
import { rankSpots, type GuideInput, type RankedSpot } from '../src/shared/levelingGuide/rank'
import { contestedNote } from '../src/shared/levelingGuide/spots'
import { TRIO_ARCHETYPES, trioArchetype } from '../src/shared/levelingGuide/advice'

const input = (level: number, trio: TrioSlot[], over: Partial<GuideInput> = {}): GuideInput => ({
  level,
  trio,
  gear: 'dungeon',
  mode: 'solo',
  ...over
})
const ids = (spots: readonly RankedSpot[]): string[] => spots.map((s) => s.spot.id)
const find = (spots: readonly RankedSpot[], id: string): RankedSpot => {
  const hit = spots.find((s) => s.spot.id === id)
  assert.ok(hit, `${id} should be ranked`)
  return hit
}

// ---- the role table ----------------------------------------------------------------------------

test('the role table has exactly one row per class code', () => {
  assert.deepEqual(Object.keys(CLASS_ROLES).sort(), [...CLASS_ABBRS].sort())
})

test('the role table says what the brief says, class by class', () => {
  const holders = (role: keyof (typeof CLASS_ROLES)['WAR'], strength: 'full' | 'weak'): ClassAbbr[] =>
    CLASS_ABBRS.filter((c) => CLASS_ROLES[c][role] === strength)
  assert.deepEqual(holders('tank', 'full').sort(), ['BST', 'MAG', 'NEC', 'PAL', 'SHD', 'WAR'])
  assert.deepEqual(holders('healer', 'full').sort(), ['CLR', 'DRU', 'SHM'])
  assert.deepEqual(holders('healer', 'weak'), ['PAL'])
  assert.deepEqual(holders('pet', 'full').sort(), ['BST', 'MAG', 'NEC'])
  assert.deepEqual(holders('pet', 'weak').sort(), ['ENC', 'SHD', 'SHM'])
  assert.equal(CLASS_ROLES.DRU.pet, undefined, 'a druid has no pet worth counting')
  assert.deepEqual([...FIRE_NUKERS].sort(), ['DRU', 'MAG', 'WIZ'])
  assert.deepEqual(holders('cc', 'full').sort(), ['BRD', 'ENC'])
  assert.deepEqual(holders('ae', 'full').sort(), ['BRD', 'ENC', 'MAG', 'WIZ'])
})

test('a pet class tanks through its pet, and the coverage says so', () => {
  const mag = roleCoverage(['MAG', 'CLR', 'ENC'])
  assert.equal(mag.roles.tank, 'full')
  assert.equal(mag.petTankOnly, true)
  assert.equal(coverageText(mag), 'pet tank, healer, CC, AE, water breathing')
  const war = roleCoverage(['WAR', 'MAG', 'CLR'])
  assert.equal(war.petTankOnly, false, 'a real tank beside a pet is not a pet-only tank')
})

test('the unknown-slot count reads as English', () => {
  assert.equal(unknownSlotsText(1), '1 class slot unknown')
  assert.equal(unknownSlotsText(2), '2 class slots unknown')
})

test('the pure-melee shape does not point at a group camp, and says which Lower Guk to avoid', () => {
  const melee = TRIO_ARCHETYPES.find((a) => a.id === 'pureMelee')
  assert.ok(melee)
  assert.equal(melee.picks.includes('sola'), false)
  assert.match(melee.note, /avoid the Lower Guk dead side/)
})

test('unknown slots add nothing and are counted', () => {
  const cov = roleCoverage(['WAR', null, null])
  assert.equal(cov.unknownSlots, 2)
  assert.deepEqual(cov.classes, ['WAR'])
  assert.equal(cov.roles.healer, 'none')
  assert.equal(roleCoverage([null, null, null]).unknownSlots, 3)
})

test('the trio archetypes from the research name the common shapes', () => {
  assert.equal(trioArchetype(roleCoverage(['MAG', 'CLR', 'WAR']), 'solo')?.id, 'petHealer')
  assert.equal(trioArchetype(roleCoverage(['ENC', 'DRU', 'WAR']), 'solo')?.id, 'charmCc')
  assert.equal(trioArchetype(roleCoverage(['WAR', 'CLR', 'ROG']), 'solo')?.id, 'tankHealer')
  assert.equal(trioArchetype(roleCoverage(['NEC', 'WIZ', 'ROG']), 'solo')?.id, 'fearKite')
  assert.equal(trioArchetype(roleCoverage(['MNK', 'ROG', 'WAR']), 'solo')?.id, 'pureMelee')
  assert.equal(trioArchetype(roleCoverage(['MNK', 'ROG', 'WAR']), 'group')?.id, 'grouped')
})

// ---- the ranking -------------------------------------------------------------------------------

test('a spot the trio lacks a role for is NOT hidden: it ranks below every fit and says why', () => {
  const r = rankSpots(input(30, ['WAR', 'MNK', 'ROG']))
  const guk = find(r.spots, 'lowerguk')
  assert.equal(guk.fit, 'warn')
  assert.deepEqual(guk.gaps, ['Needs a healer'])
  assert.match(guk.line, /Watch: needs a healer/)
  const firstWarn = r.spots.findIndex((s) => s.fit === 'warn')
  const lastFit = r.spots.map((s) => s.fit).lastIndexOf('fits')
  assert.ok(firstWarn > lastFit, `every fit (${String(lastFit)}) ranks above the first warning (${String(firstWarn)})`)
})

test('within the fits, confidence first, ZEM inside a confidence level, then a pick for the trio', () => {
  const r = rankSpots(input(20, ['MAG', 'CLR', 'ENC']))
  const order = ids(r.spots)
  // Befallen is the one strong-agreement camp at 20, so it leads.
  assert.equal(order[0], 'befallen')
  // Then the moderate 119s, and the pet + healer pick (Najena) leads that tie.
  assert.equal(order[1], 'najena')
  assert.ok(order.indexOf('crushbone') > 1 && order.indexOf('blackburrow') > 1)
  // Unrest (113) and Mistmoore (97) are moderate too, after the moderate 119s.
  assert.ok(order.indexOf('unrest') > order.indexOf('crushbone'))
  assert.ok(order.indexOf('mistmoore') > order.indexOf('unrest'))
  // The Warrens' 128 is on thin evidence: it follows every moderate camp, and leads the thin ones.
  assert.ok(order.indexOf('warrens') > order.indexOf('mistmoore'))
  assert.ok(order.indexOf('warrens') < order.indexOf('upperguk'))
})

test('Befallen leads 10-25 and the Plane of Hate leads 46-50 for a clean trio', () => {
  for (const level of [10, 12, 15, 20, 25]) {
    assert.equal(ids(rankSpots(input(level, ['MAG', 'CLR', 'ENC'])).spots)[0], 'befallen', `level ${String(level)}`)
  }
  for (const level of [46, 48, 50]) {
    assert.equal(ids(rankSpots(input(level, ['MAG', 'CLR', 'ENC'])).spots)[0], 'hate', `level ${String(level)}`)
  }
})

// The cap is 55 since Rulers of Kunark (2026-12-08; it was 50 before).
test('a level outside 1-55 is clamped before ranking', () => {
  // The curated spots stop at 50 (no Kunark camps are researched yet), so the clamp at the top is
  // read through a spot that ends AT the cap: a misread 99 ranks as 55 and finds it, where an
  // unclamped 99 would be far outside its band and find nothing.
  const atCap = [{ ...find(rankSpots(input(48, ['MAG', 'CLR', 'ENC'])).spots, 'hate').spot, id: 'atcap', lo: 51, hi: 55 }]
  assert.deepEqual(ids(rankSpots(input(99, ['MAG', 'CLR', 'ENC']), atCap).spots), ['atcap'])
  assert.deepEqual(ids(rankSpots(input(99, ['MAG', 'CLR', 'ENC'])).spots), ids(rankSpots(input(55, ['MAG', 'CLR', 'ENC'])).spots))
  assert.deepEqual(ids(rankSpots(input(0, ['MAG', 'CLR', 'ENC'])).spots), ids(rankSpots(input(1, ['MAG', 'CLR', 'ENC'])).spots))
  // Today's corpus, stated so the gap is visible: 51-53 still see the 46-50 camps as "near" rows,
  // and 54-55 has no curated spot (the view says "No community spot covers level 55 yet").
  assert.ok(rankSpots(input(53, ['MAG', 'CLR', 'ENC'])).spots.length > 0)
  assert.deepEqual(ids(rankSpots(input(55, ['MAG', 'CLR', 'ENC'])).spots), [])
})

test('grouped, a missing tank or healer is a "bring one" note, not a gap', () => {
  const r = rankSpots(input(30, ['WAR', 'MNK', 'ROG'], { mode: 'group' }))
  const guk = find(r.spots, 'lowerguk')
  assert.equal(guk.fit, 'fits')
  assert.deepEqual(guk.gaps, [])
  assert.ok(guk.cautions.includes('Bring a healer in the group'))
})

test('water breathing is a gap solo, a bring-one note grouped, and a breathing class clears it', () => {
  const solo = find(rankSpots(input(40, ['WAR', 'CLR', 'WIZ'])).spots, 'kedge')
  assert.equal(solo.fit, 'warn')
  assert.deepEqual(solo.gaps, ['Needs water breathing: bring an item'])
  const group = find(rankSpots(input(40, ['WAR', 'CLR', 'WIZ'], { mode: 'group' })).spots, 'kedge')
  assert.equal(group.fit, 'fits')
  assert.deepEqual(group.gaps, [])
  assert.ok(group.cautions.includes('Bring water breathing (an item, or a SHM/ENC/BRD in the group)'))
  const wet = find(rankSpots(input(40, ['WAR', 'SHM', 'WIZ'])).spots, 'kedge')
  assert.equal(wet.fit, 'fits')
  assert.ok(wet.reasons.includes('you can breathe underwater'))
})

test('an unknown slot hedges the warning rather than pretending to know', () => {
  const guk = find(rankSpots(input(30, ['WAR', null, null])).spots, 'lowerguk')
  assert.deepEqual(guk.gaps, ['Needs a healer, unless your unknown class is one'])
  const kedge = find(rankSpots(input(40, ['WAR', null, null])).spots, 'kedge')
  assert.deepEqual(kedge.gaps, ['Needs water breathing: bring an item, unless one of your unknown classes can cast it'])
})

test('the train warning is hedged for unknown slots, and grouped it asks for CC', () => {
  const solo = find(rankSpots(input(12, ['WAR', null, null])).spots, 'blackburrow')
  assert.ok(solo.cautions.includes('trains happen and you have no CC, unless your unknown class is one'), solo.cautions.join(' | '))
  const known = find(rankSpots(input(12, ['WAR', 'MNK', 'ROG'])).spots, 'blackburrow')
  assert.ok(known.cautions.includes('trains happen and you have no CC'))
  const group = find(rankSpots(input(12, ['WAR', 'MNK', 'ROG'], { mode: 'group' })).spots, 'blackburrow')
  assert.ok(group.cautions.includes('bring CC in the group for the trains'))
  const cc = find(rankSpots(input(12, ['ENC', 'MNK', 'ROG'])).spots, 'blackburrow')
  assert.equal(cc.cautions.some((c) => /trains/.test(c)), false)
})

test('a solo player sees a group camp behind the clean fits, with a note', () => {
  const r = rankSpots(input(30, ['WAR', 'CLR', 'WIZ']))
  const guk = find(r.spots, 'lowerguk')
  assert.equal(guk.fit, 'fits')
  assert.ok(guk.cautions.includes('mostly a group camp'))
  // Lower Guk's 86 is below Splitpaw's 128 anyway; Sol A (group, no ZEM) sits after the clean fits.
  const order = ids(r.spots)
  assert.ok(order.indexOf('sola') > order.indexOf('unrest'))
})

test('fresh gear at the very bottom of a band is flagged and demoted; planar gear is not', () => {
  const fresh = rankSpots(input(25, ['MAG', 'CLR', 'ENC'], { gear: 'fresh' }))
  const split = find(fresh.spots, 'splitpaw')
  assert.ok(split.cautions.includes('fresh gear at the bottom of the band, so start at D0'))
  assert.ok(ids(fresh.spots).indexOf('splitpaw') > ids(fresh.spots).indexOf('befallen'))
  const planar = find(rankSpots(input(25, ['MAG', 'CLR', 'ENC'], { gear: 'planar' })).spots, 'splitpaw')
  assert.equal(planar.cautions.length, 0)
  const planarOrder = ids(rankSpots(input(25, ['MAG', 'CLR', 'ENC'], { gear: 'planar' })).spots)
  assert.ok(planarOrder.indexOf('splitpaw') < ids(fresh.spots).indexOf('splitpaw'), 'fresh gear pushes it down')
})

test('a band just out of reach shows as a "near" row after every in-band row', () => {
  const r = rankSpots(input(26, ['WAR', 'CLR', 'WIZ']))
  const bef = find(r.spots, 'befallen')
  assert.equal(bef.fit, 'near')
  assert.match(bef.cautions[0], /band ends at 25/)
  const firstNear = r.spots.findIndex((s) => s.fit === 'near')
  assert.ok(r.spots.slice(firstNear).every((s) => s.fit === 'near'))
  // Far outside the band is not a candidate at all.
  assert.equal(r.spots.some((s) => s.spot.id === 'newsebilis'), false)
})

test('at 48 both planes are ranked, and the Hate vs Fear disagreement is stated', () => {
  const r = rankSpots(input(48, ['PAL', 'MNK', 'ENC']))
  const order = ids(r.spots)
  assert.ok(order.includes('hate') && order.includes('fear'))
  const note = contestedNote(order)
  assert.ok(note !== null && /Hate vs Fear/.test(note))
  assert.equal(contestedNote(['hate']), null, 'the note needs both spots on screen')
  // PAL is the only healer here: Fear's healer need is met, with a light-healer caution.
  const fear = find(r.spots, 'fear')
  assert.equal(fear.fit, 'fits')
  assert.ok(fear.cautions.includes('your only healer is a light one'))
})

test('every line is plain copy: no em dash, and never an XP-per-hour figure', () => {
  for (const level of [3, 12, 20, 30, 40, 48]) {
    for (const trio of [['WAR', 'MNK', 'ROG'], ['MAG', 'CLR', 'ENC'], [null, null, null]] as TrioSlot[][]) {
      for (const s of rankSpots(input(level, trio)).spots) {
        assert.ok(!/[–—]/.test(s.line), s.line)
        assert.ok(!/\/hr|per hour/i.test(s.line), s.line)
      }
    }
  }
})
