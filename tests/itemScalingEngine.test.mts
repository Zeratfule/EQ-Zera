// ITEM SCALING ENGINE TEST - the EQLWiki engine's OWN test vectors and the in-game observation
// table, run against src/shared/itemUpgrade.ts (the port of github.com/Maergoth/EQLWiki
// extensions/ItemLevelSlider/item-scaling-core.js + item-scaling-rules.json, rules revision 4,
// commit 8b682a464eeeb234e60a9222218f7fee2809b5ad, MIT).
//
//   1. THE ENGINE'S OWN VECTORS - ported from ops/test-item-scaling-core.cjs at the same commit.
//      Every expected number there is the engine author's, not this test's arithmetic. The parts
//      that test the engine's JSON-rules VALIDATOR and custom-rate engines are not ported: this
//      port compiles rules revision 4 in as constants and has no rules loader to validate.
//   2. THE OBSERVATION TABLE - tests/fixtures/itemScalingObservations.json: in-game readings with
//      the URL each was published at. The engine must reproduce every one except the rows marked
//      `knownBaseDataError`, which are asserted to MISS (so a fix to the wiki's base data, or a
//      formula change, turns this test red and gets a human to look).
//
// The real committed items and this app's block adapter are pinned in tests/itemUpgrade.test.mts.
//
// Run: `npm test`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ItemStatBlock } from '../src/shared/itemStats'
import {
  accuracyBonus,
  isScalingWeapon,
  ITEM_SCALING_SOURCE,
  normalizeStatKey,
  scaleBackstab,
  scaleDamage,
  scaleFlat,
  scalePrimary,
  scaleRange,
  scaleStatBlock,
  scaleWeight,
  synthesizesVoidSave,
  upgradeStatClass,
  WEAPON_ACCURACY_KEY,
  type ItemUpgradeState
} from '../src/shared/itemUpgrade'

const at = (full: number, fraction = 0): ItemUpgradeState => ({ full, fraction })

const statOf = (b: ItemStatBlock, key: string): string | undefined =>
  [...b.stats, ...b.saves].find((s) => s.key.toUpperCase() === key)?.value

const EMPTY: ItemStatBlock = { flags: [], stats: [], saves: [], effects: [], exaltationSlots: [], extras: [] }

/** The engine's `scaleStat(key, base, full, {fraction})`, dispatched the way this port does it. */
function scaleByKey(key: string, base: number, full: number, fraction = 0): number {
  const state = at(full, fraction)
  switch (upgradeStatClass(key)) {
    case 'primary':
      return scalePrimary(base, state)
    case 'flat':
      return scaleFlat(base, state)
    case 'damage':
      return scaleDamage(base, state)
    case 'backstab':
      return scaleBackstab(base, state)
    case 'range':
      return scaleRange(base, state)
    case 'weight':
      return scaleWeight(base, state)
    default:
      return base
  }
}

// =================================================================================
// PROVENANCE
// =================================================================================

test('the port names its source: repo, commit, rules revision, licence', () => {
  assert.equal(ITEM_SCALING_SOURCE.repo, 'Maergoth/EQLWiki')
  assert.equal(ITEM_SCALING_SOURCE.commit, '8b682a464eeeb234e60a9222218f7fee2809b5ad')
  assert.equal(ITEM_SCALING_SOURCE.rulesRevision, 4)
  assert.equal(ITEM_SCALING_SOURCE.licence, 'MIT')
  assert.match(readFileSync(new URL('../NOTICE', import.meta.url), 'utf8'), /Copyright \(c\) 2026 Maergoth/)
})

// =================================================================================
// 1. THE ENGINE'S OWN VECTORS (ops/test-item-scaling-core.cjs @ 8b682a46)
// =================================================================================

test('engine vectors: stat families', () => {
  assert.equal(upgradeStatClass('Backstab DMG'), 'backstab')
  assert.equal(upgradeStatClass('Mana'), 'primary')
  assert.equal(upgradeStatClass('Endurance Regen'), 'flat')
  assert.equal(upgradeStatClass('SV Void'), 'primary')
  assert.equal(upgradeStatClass('Cold DMG'), 'unchanged')
})

test('engine vectors: [key, base, full, fraction, expected]', () => {
  const cases: [string, number, number, number, number][] = [
    ['STR', 0, 5, 0, 0], ['STR', 10, 5, 16, 15], ['HP', 11, 5, 0, 16],
    // Independent screenshot observations, using the current wiki stats as bases.
    ['HP', 50, 5, 4, 75], ['AC', 14, 6, 5, 22], ['HP', 50, 4, 4, 71],
    ['HP', 100, 4, 8, 145], ['STR', -4, 3, 0, -1], ['STR', -4, 5, 0, 0],
    // No screenshot establishes negative rounding; the engine retains its existing behavior.
    ['HP', -50, 5, 4, -24],
    ['HP', -30, 5, 0, -15], ['HP', -11, 9, 511, 0], ['HP', 100, 10, 900, 200],
    ['DMG', 20, 4, 8, 29], ['DMG', -4, 5, 0, -4], ['DMG', 0, 5, 0, 0],
    ['BACKSTAB_DMG', 12, 5, 0, 15], ['BACKSTAB', 9, 4, 8, 11],
    ['BACKSTAB', -4, 10, 0, -4], ['BACKSTAB', 0, 10, 0, 0],
    ['RANGE', 100, 4, 15, 140], ['RANGE', -10, 4, 0, -10], ['RANGE', 0, 2, 0, 20],
    ['HP_REGEN', 4, 4, 15, 8], ['HASTE', 0, 4, 0, 0], ['MANA_REGEN', -2, 4, 0, -2],
    // Intrinsic Void uses the same primary curve as the other saves.
    ['SV_CORRUPTION', 3, 5, 4, 8], ['SV_VOID', 20, 5, 31, 31],
    ['SV_CORRUPTION', 25, 5, 16, 38], ['SV_CORRUPTION', -25, 5, 16, -11],
    ['SV_CORRUPTION', 3, 10, 900, 13], ['SV_CORRUPTION', 0, 5, 0, 0],
    ['SV_CORRUPTION', -3, 5, 0, 0],
    // Decimal display ceiling must not add a tenth at an exact boundary.
    ['WT', 10, 1, 0, 9.1], ['WT', 10, 10, 0, 1], ['WT', 0.1, 10, 0, 0.1],
    ['WT', 2.5, 8, 0, 0.7], ['WT', 2.5, 10, 0, 0.3], ['WT', 1, 10, 0, 0.1],
    ['WT', 5, 2, 0, 4.1], ['WT', 2.55, 8, 0, 0.8],
    ['WT', 2.5000000001, 8, 0, 0.8], ['WT', 2.4999999999, 8, 0, 0.7],
    ['WT', 2.500000000000001, 8, 0, 0.8],
    ['COLD_DMG', 4, 10, 0, 4], ['DELAY', 19, 10, 0, 19], ['DMG_BONUS', 9, 10, 0, 9]
  ]
  for (const [key, base, full, fraction, expected] of cases) {
    assert.equal(scaleByKey(key, base, full, fraction), expected, `${key} ${base} at ${full}+${fraction}`)
  }
})

test('engine vectors: whole-tier weight is an exact decimal ceiling for every tenth to 100', () => {
  // The engine's independent integer oracle for every displayed base tenth through weight 100.
  for (let tenths = 0; tenths <= 1000; tenths++) {
    for (let rank = 0; rank <= 10; rank++) {
      const expected = Math.floor((tenths * (100 - 9 * rank) + 99) / 100) / 10
      assert.equal(scaleWeight(tenths / 10, at(rank)), expected, `decimal ceiling for ${tenths}/10 at rank ${rank}`)
    }
  }
})

test('engine vectors: fractional ranks keep the logarithmic weight curve', () => {
  for (let rank = 1; rank < 10; rank++) {
    for (let fraction = 1; fraction < 2 ** rank; fraction++) {
      for (const base of [0.2, 0.3, 1, 2.5, 5, 100]) {
        const expected = Math.max(0, Math.ceil(base * (1 - 0.09 * (Math.log(2 ** rank + fraction) / Math.LN2)) * 10) / 10)
        assert.equal(scaleWeight(base, at(rank, fraction)), expected)
      }
    }
  }
})

test('engine vectors: weapon Accuracy bonus', () => {
  for (const [full, fraction, expected] of [
    [0, 0, 0], [1, 0, 2.5], [4, 1, 10.2], [4, 8, 11.4], [5, 4, 12.9], [8, 1, 20], [10, 0, 25]
  ] as const) {
    assert.equal(accuracyBonus(at(full, fraction)), expected, `${full}+${fraction}`)
  }
  // An authored percentage Accuracy on a weapon adds the bonus to its own base: 1.5 at 5 + 4/32.
  const authored: ItemStatBlock = { ...EMPTY, slot: 'PRIMARY', dmg: 10, stats: [{ key: 'ACCURACY', value: '+1.5%' }] }
  assert.equal(statOf(scaleStatBlock(authored, at(5, 4)), 'ACCURACY'), '+14.4%')
  // Untyped (unitless) Accuracy stays unchanged, and is still "already stated": no second row.
  const unitless: ItemStatBlock = { ...authored, stats: [{ key: 'ACCURACY', value: '4' }] }
  assert.deepEqual(scaleStatBlock(unitless, at(5)).stats, [{ key: 'ACCURACY', value: '4' }])
})

/** A block stating exactly these fields (the engine's `scaleItemStats` input, as this app holds it). */
function blockOf(fields: Record<string, number>, slot?: string): ItemStatBlock {
  const block: ItemStatBlock = { ...EMPTY, stats: [], saves: [], ...(slot ? { slot } : {}) }
  for (const [key, value] of Object.entries(fields)) {
    const text = value > 0 ? `+${String(value)}` : String(value)
    if (key === 'AC') block.ac = value
    else if (key === 'DMG') block.dmg = value
    else if (key === 'BACKSTAB') block.backstab = value
    else if (key === 'DELAY') block.atkDelay = value
    else if (key === 'RANGE') block.range = String(value)
    else if (key === 'WT') block.weight = value.toFixed(1)
    else if (key.startsWith('SV_')) block.saves.push({ key: key.replace('_', ' '), value: text })
    else block.stats.push({ key: key.replace(/_/g, ' '), value: text })
  }
  return block
}

test('engine vectors: generated SV VOID eligibility', () => {
  const voidAt = (fields: Record<string, number>, full: number): number => {
    const scaled = scaleStatBlock(blockOf(fields), at(full))
    const line = scaled.saves.find((s) => s.key === 'SV VOID')
    return line === undefined ? 0 : Number(line.value)
  }
  assert.equal(synthesizesVoidSave(blockOf({ STR: 0, DEX: 0 }), at(5)), true, 'known zero fields qualify')
  assert.equal(synthesizesVoidSave(blockOf({ STR: 4 }), at(5)), false)
  assert.equal(synthesizesVoidSave(blockOf({ HP: 0, AC: 0 }), at(5)), true, 'known zero primary fields qualify')
  // { STR: 4, DEX: null }: an unknown value does not qualify (this app holds it as unreadable text).
  const unknownDex: ItemStatBlock = { ...EMPTY, stats: [{ key: 'STR', value: '+4' }, { key: 'DEX', value: 'unknown' }] }
  assert.equal(synthesizesVoidSave(unknownDex, at(5)), false, 'unknown fields do not qualify')
  // [ 'STR', 'Strength' ]: aliases count once.
  const twice: ItemStatBlock = { ...EMPTY, stats: [{ key: 'STR', value: '+4' }, { key: 'Strength', value: '+4' }] }
  assert.equal(synthesizesVoidSave(twice, at(5)), false, 'aliases count once')
  assert.equal(voidAt({ STR: 5, DEX: 5 }, 5), 5)
  assert.equal(voidAt({ HP: 1, AC: 1 }, 5), 5)
  for (const [name, fields, rank, expected] of [
    ['Diamondine Earring', { AC: 2, HP: 12, STR: 3 }, 5, 5],
    ['Talisman of Kejaar Kerrath', { HP_REGEN: 2, MANA_REGEN: 2, END_REGEN: 2 }, 5, 5],
    ['Serpent Tooth', { STR: 3, DMG: 13, BACKSTAB: 13 }, 8, 0],
    ['Glowing Iron Pike', { DMG: 9, DELAY: 36 }, 4, 0],
    ['Single armor field', { AC: 15 }, 3, 0]
  ] as const) {
    assert.equal(voidAt(fields, rank), expected, `${name}: observed Void eligibility`)
  }
  for (const excluded of ['HASTE', 'ATK', 'DMG', 'BACKSTAB', 'DELAY', 'WT']) {
    assert.equal(synthesizesVoidSave(blockOf({ AC: 2, [excluded]: 5 }), at(5)), false, `${excluded} cannot qualify`)
  }
  // An absent Void still uses qualified whole-tier generation, whatever the fraction.
  const zeroes = scaleStatBlock(blockOf({ AC: 0, HP: 0 }), at(5, 31))
  assert.deepEqual(zeroes.saves, [{ key: 'SV VOID', value: '+5' }])
})

test('engine vectors: an authored Void scales like any save and is never a qualifier', () => {
  // All twelve upstream spellings. Upstream also runs base `null` (unknown): this app has no null
  // stat value, an unreadable one is text, which `scaleStatBlock` copies, so that leg is not ported.
  const voidKeys = [
    'SV_CORRUPTION', 'SV Corruption', 'SV.Corruption', 'SVCorruption',
    'SV_VOID', 'SV Void', 'SV.Void', 'SVVoid', 'Void', 'Corruption', 'ResistVoid', 'ResistCorruption'
  ]
  for (const key of voidKeys) {
    assert.equal(upgradeStatClass(key), 'primary', key)
    assert.match(normalizeStatKey(key), /^SV_(?:VOID|CORRUPTION)$/, `${key}: canonical identity`)
    for (const base of [0, -3, 3, 20]) {
      // [full, fraction, rank]: out-of-range states included, exactly as upstream.
      for (const [full, fraction, rank] of [[-2, 10, 0], [0, 5, 0], [5, 31, 5], [11, 1, 10]] as const) {
        const block: ItemStatBlock = {
          ...EMPTY,
          stats: [{ key: 'STR', value: '+5' }, { key: 'DEX', value: '+5' }],
          saves: [{ key, value: String(base) }]
        }
        const scaled = scaleStatBlock(block, at(full, fraction))
        const label = `${key}/${base} at ${full}+${fraction}`
        // { STR: rank ? 5 + rank : 5, DEX: same, [alias]: scaleStat('SV_FIRE', base, full, {fraction}) }
        assert.deepEqual(scaled.stats, [
          { key: 'STR', value: `+${String(5 + rank)}` },
          { key: 'DEX', value: `+${String(5 + rank)}` }
        ], label)
        // The explicit field suppresses a generated duplicate, at every state.
        assert.equal(scaled.saves.length, 1, `${label}: no generated duplicate`)
        assert.equal(scaled.saves[0].key, key)
        assert.equal(Number(scaled.saves[0].value), scaleByKey('SV_FIRE', base, full, fraction), label)
      }
    }
    // Intrinsic scaling needs no qualifiers…
    const alone = scaleStatBlock({ ...EMPTY, saves: [{ key, value: '+3' }] }, at(5))
    assert.deepEqual(alone.saves, [{ key, value: '+8' }])
    // …and is not itself a second qualifier.
    assert.equal(synthesizesVoidSave({ ...EMPTY, ac: 2, saves: [{ key, value: '+3' }] }, at(5)), false)
  }
  // Intrinsic Void / ordinary save parity over every state.
  for (let full = 0; full <= 10; full++) {
    for (let fraction = 0; fraction < (full > 0 && full < 10 ? 2 ** full : 1); fraction++) {
      for (const base of [0, 1, 3, 10, 11, 25, 100, -3, -10, -11, -25, -100]) {
        assert.equal(scaleByKey('SV_VOID', base, full, fraction), scaleByKey('SV_FIRE', base, full, fraction))
        assert.equal(scaleByKey('SV_CORRUPTION', base, full, fraction), scaleByKey('SV_FIRE', base, full, fraction))
      }
    }
  }
})

test('engine vectors: weapon eligibility and a whole item', () => {
  assert.equal(isScalingWeapon({ ...EMPTY, dmg: 18, slot: 'AMMO' }), false)
  assert.equal(isScalingWeapon({ ...EMPTY, dmg: 18, slot: 'RANGE AMMO' }), true)
  assert.equal(isScalingWeapon({ ...EMPTY, slot: 'PRIMARY', stats: [{ key: 'COLD DMG', value: '18' }] }), false)
  // An ammo-only item gains neither Accuracy nor an assumed-zero field.
  assert.deepEqual(scaleStatBlock({ ...EMPTY, dmg: 3, slot: 'AMMO' }, at(5)), { ...EMPTY, dmg: 4, slot: 'AMMO', weight: undefined })

  // { BACKSTAB_DMG: 12, DMG: 20, STR: 0, DEX: 5 } at 5, PRIMARY →
  // { BACKSTAB_DMG: 15, DMG: 30, STR: 0, DEX: 10, ACCURACY: 12.5, SV_CORRUPTION: 5 }
  const piercer = blockOf({ BACKSTAB: 12, DMG: 20, STR: 0, DEX: 5 }, 'PRIMARY')
  const s = scaleStatBlock(piercer, at(5))
  assert.equal(s.backstab, 15)
  assert.equal(s.dmg, 30)
  assert.equal(statOf(s, 'STR'), '0')
  assert.equal(statOf(s, 'DEX'), '+10')
  assert.equal(statOf(s, WEAPON_ACCURACY_KEY), '+12.5%')
  assert.equal(statOf(s, 'SV VOID'), '+5')
  // Tier zero generates nothing.
  assert.deepEqual(scaleStatBlock(piercer, at(0)), { ...piercer, weight: undefined })
})

// =================================================================================
// 2. THE OBSERVATION TABLE
// =================================================================================

interface Observation {
  item: string
  base: Record<string, number>
  tier: number
  fraction?: number
  slot?: string
  stat: string
  observed: number | null
  confidence: string
  source: string
  note?: string
  knownBaseDataError?: string
}

const OBSERVATIONS = (
  JSON.parse(readFileSync(new URL('./fixtures/itemScalingObservations.json', import.meta.url), 'utf8')) as {
    rows: Observation[]
  }
).rows

/** What this port draws for `o.stat` at the observed state (null = no such line). */
function predict(o: Observation): number | null {
  const s = scaleStatBlock(blockOf(o.base, o.slot), at(o.tier, o.fraction ?? 0))
  const line = (key: string): number | null => {
    const v = statOf(s, key)
    return v === undefined ? null : Number.parseFloat(v)
  }
  switch (o.stat) {
    case 'AC':
      return s.ac ?? null
    case 'DMG':
      return s.dmg ?? null
    case 'BACKSTAB':
      return s.backstab ?? null
    case 'WT':
      return s.weight === undefined ? null : Number(s.weight)
    case 'ACCURACY':
      return line(WEAPON_ACCURACY_KEY)
    case 'SV_VOID':
      return line('SV VOID')
    default:
      return line(o.stat.replace(/_/g, ' '))
  }
}

test('the engine reproduces every in-game observation except the known base-data errors', () => {
  assert.equal(OBSERVATIONS.length, 33)
  let matched = 0
  const misses: string[] = []
  for (const o of OBSERVATIONS) {
    assert.ok(o.source.length > 0, `${o.item}: every observation cites where it was published`)
    const got = predict(o)
    const label = `${o.item} ${o.stat} at ${String(o.tier)}+${String(o.fraction ?? 0)}: drew ${String(got)}, game shows ${String(o.observed)}`
    if (o.knownBaseDataError !== undefined) {
      // Kept, not hidden: the engine is EXPECTED to miss this row (see the fixture's note).
      assert.notEqual(got, o.observed, `${label} now matches; re-check the base data and drop the marker`)
      misses.push(label)
      continue
    }
    assert.equal(got, o.observed, label)
    matched++
  }
  assert.equal(matched, 32)
  // Lustrous Russet Vambraces: wiki base AC 15 predicts 19 at tier 3, the game shows 16.
  assert.deepEqual(misses, ['Lustrous Russet Vambraces AC at 3+0: drew 19, game shows 16'])
})
