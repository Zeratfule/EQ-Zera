// ITEM UPGRADE ENGINE TEST — src/shared/itemUpgrade.ts, the port of the EQLWiki shared item scaling
// engine (github.com/Maergoth/EQLWiki, extensions/ItemLevelSlider/item-scaling-core.js +
// item-scaling-rules.json, rules revision 4, commit 8b682a464eeeb234e60a9222218f7fee2809b5ad, MIT).
//
// The engine's OWN test vectors and the in-game observation table live in
// tests/itemScalingEngine.test.mts. This file pins the state arithmetic and two more layers:
//
//   3. REAL COMMITTED ITEMS — the stat blocks below are pasted VERBATIM from
//      `src/main/data/items.json` (`statsBlock`) and re-parsed by the shipped parser, so a scrape
//      that changed the base data fails here rather than silently moving the planner.
//
//        Thelvorn, Blade of Light — DMG 20, Atk Delay 26, WIS +15, WT 3.0. The owner screenshot at
//             tier 2 + 3/4 reads DMG 25, ratio 0.96, WIS +19, WT 2.3. ONE qualifying field, so no
//             SV VOID; a weapon, so it gains Accuracy.
//        Crown of King Tranix     — AC 13, CHA +15, SV MAGIC +20, WT 1.0: the generated SV VOID case.
//        Axe of Lost Souls        — the NEGATIVE branches beside the `base <= 10` branch.
//        A Ghoul's Heart          — a lone negative attribute and WT 0.1, the weight ENTRY GUARD.
//
//   4. THE BLOCK ADAPTER — what this app adds around the engine (key spellings, text fields, the
//      generated rows, flags that already state Void/Accuracy).
//
// Run: `npm test`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { damageRatio, parseStatsBlock, type ItemStat, type ItemStatBlock } from '../src/shared/itemStats'
import itemsJson from '../src/main/data/items.json'
import { knowledgeFromDb, type ItemDbFile } from '../src/main/itemsDb'
import {
  effectiveLevel,
  excelRound,
  generatedAccuracy,
  ITEM_UPGRADE_STATE_COUNT,
  normalizeStatKey,
  normalizeUpgradeState,
  percentLabel,
  scalePrimary,
  scaleStatBlock,
  scaleWeight,
  synthesizesVoidSave,
  totalProgression,
  upgradePercent,
  upgradeStatClass,
  WEAPON_ACCURACY_KEY,
  type ItemUpgradeState
} from '../src/shared/itemUpgrade'

// ---- fixtures (verbatim `items.json` stat blocks) --------------------------------

const THELVORN = parseStatsBlock(
  'MAGIC ITEM LORE ITEM NO DROP\n\nSlot: PRIMARY\n\nSkill: 1H Slashing Atk Delay: 26\n\n' +
    'DMG: 20 \n\nWIS: +15\n\nEffect: [[Dismiss Summoned]] (Combat, Casting Time: Instant) at Level 45\n\n' +
    'WT: 3.0 Size: MEDIUM\n\nClass: PAL\n\nRace: ALL'
)

const CROWN = parseStatsBlock(
  'MAGIC ITEM LORE ITEM\n\nSlot: HEAD\n\nAC: 13\n\nCHA: +15\n\nSV MAGIC: +20\n\n' +
    'Effect: [[Serpent Sight]] (Worn)\n\nWT: 1.0 Size: SMALL\n\nClass: ALL\n\nRace: ALL'
)

const AXE = parseStatsBlock(
  'MAGIC ITEM LORE ITEM \n\nSlot: PRIMARY\n\nSkill: 2H Slashing Atk Delay: 40\n\nDMG: 30 AC: -5\n\n' +
    'STR: +10 STA: +10 WIS: -5 INT: -5\n\n' +
    'SV FIRE: +5 SV DISEASE: +5 SV COLD: +5 SV MAGIC: +5 SV POISON: +5\n\n' +
    'WT: 12.0 Size: LARGE\n\nClass: WAR PAL RNG SHD\n\nRace: ALL'
)

const GHOUL_HEART = parseStatsBlock(
  'LORE ITEM NODROP\n\nSlot: NECK \n\nCHA: -10 \n\nWT: 0.1 Size: TINY \n\nClass: ALL \n\nRace: ALL'
)

const at = (full: number, fraction = 0): ItemUpgradeState => ({ full, fraction })
const CHECKPOINT = at(2, 3) // "Tier 2   3 / 4" — the owner screenshot
const WHOLE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

const statOf = (b: ItemStatBlock, key: string): string | undefined =>
  [...b.stats, ...b.saves].find((s) => s.key.toUpperCase() === key)?.value

const EMPTY: ItemStatBlock = { flags: [], stats: [], saves: [], effects: [], exaltationSlots: [], extras: [] }

// =================================================================================
// STATE ARITHMETIC
// =================================================================================

test('the state is full + fraction/2^full, and the label is ten times it', () => {
  assert.equal(effectiveLevel(CHECKPOINT), 2.75)
  assert.equal(upgradePercent(CHECKPOINT), 27.5)
  assert.equal(percentLabel(CHECKPOINT), '+27.5%')
  assert.equal(totalProgression(CHECKPOINT), 7) // 2^2 + 3

  for (const full of WHOLE) {
    assert.equal(effectiveLevel(at(full)), full)
    assert.equal(totalProgression(at(full)), 2 ** full)
    assert.equal(percentLabel(at(full)), `+${full * 10}%`)
  }
})

test('a state normalizes: integer tier 0..10, fraction inside 2^full, zero at both ends', () => {
  // Engine vectors (normalizeRank).
  assert.deepEqual(normalizeUpgradeState(at(0, 40)), at(0))
  assert.deepEqual(normalizeUpgradeState(at(10, 1000)), at(10))
  assert.deepEqual(normalizeUpgradeState(at(4, 900)), at(4, 15))
  assert.deepEqual(normalizeUpgradeState(at(-2, -5)), at(0))
  // App vectors.
  assert.deepEqual(normalizeUpgradeState(at(99, 5)), at(10))
  assert.deepEqual(normalizeUpgradeState(at(3, 8)), at(3, 7)) // 2^3 - 1
  assert.deepEqual(normalizeUpgradeState(at(3, -2)), at(3, 0))
  assert.deepEqual(normalizeUpgradeState({ full: 2.7, fraction: 1.9 }), at(2, 1))

  // 1024 reachable states: Σ 2^full for full 0..9, plus the single capped tier 10.
  const seen = new Set<string>()
  for (let full = 0; full <= 10; full++) {
    for (let fraction = 0; fraction < 2 ** full; fraction++) {
      const n = normalizeUpgradeState(at(full, fraction))
      seen.add(`${n.full}/${n.fraction}`)
    }
  }
  assert.equal(seen.size, ITEM_UPGRADE_STATE_COUNT)
})

test('excelRound is round-half-AWAY-from-zero, not Math.round', () => {
  assert.equal(excelRound(5.5), 6)
  assert.equal(excelRound(4.125), 4)
  assert.equal(excelRound(-5.5), -6) // Math.round(-5.5) is -5; away from zero is the rule
  assert.equal(excelRound(-4.4), -4)
})

// =================================================================================
// 3. REAL COMMITTED ITEMS
// =================================================================================

test('Thelvorn at tier 2 + 3/4 reproduces all four screenshot numbers', () => {
  const s = scaleStatBlock(THELVORN, CHECKPOINT)
  assert.equal(s.dmg, 25) // 20 + floor(20 * 2.75 / 10)
  assert.equal(statOf(s, 'WIS'), '+19') // floor(15 + 4.125)
  assert.equal(s.weight, '2.3') // ceil-to-one-decimal of 2.2420…
  assert.equal(s.atkDelay, 26) // delay never scales
  assert.equal(damageRatio(s.dmg, s.atkDelay)?.toFixed(2), '0.96')
  assert.equal(statOf(s, WEAPON_ACCURACY_KEY), '+7%') // floor(25 * log2(7)) / 10
})

test('Thelvorn: the whole-level DMG / WIS / WT / ratio / Accuracy tables', () => {
  const dmg = ['20', '22', '24', '26', '28', '30', '32', '34', '36', '38', '40']
  const wis = ['15', '16', '18', '19', '21', '22', '24', '25', '27', '28', '30']
  const wt = ['3.0', '2.8', '2.5', '2.2', '2.0', '1.7', '1.4', '1.2', '0.9', '0.6', '0.3']
  const ratio = ['0.77', '0.85', '0.92', '1.00', '1.08', '1.15', '1.23', '1.31', '1.38', '1.46', '1.54']
  const acc = [undefined, '+2.5%', '+5%', '+7.5%', '+10%', '+12.5%', '+15%', '+17.5%', '+20%', '+22.5%', '+25%']

  for (const full of WHOLE) {
    const s = scaleStatBlock(THELVORN, at(full))
    assert.equal(String(s.dmg), dmg[full], `DMG at +${full}`)
    assert.equal(statOf(s, 'WIS'), `+${wis[full]}`, `WIS at +${full}`)
    assert.equal(s.weight, wt[full], `WT at +${full}`)
    assert.equal(s.atkDelay, 26, `delay at +${full}`)
    assert.equal(damageRatio(s.dmg, s.atkDelay)?.toFixed(2), ratio[full], `ratio at +${full}`)
    assert.equal(statOf(s, WEAPON_ACCURACY_KEY), acc[full], `Accuracy at +${full}`)
  }
})

test('Thelvorn states ONE qualifying field, so it never grows an SV VOID line', () => {
  for (const full of WHOLE) {
    assert.equal(synthesizesVoidSave(THELVORN, at(full)), false)
    assert.deepEqual(scaleStatBlock(THELVORN, at(full)).saves, [])
  }
})

test('Crown of King Tranix at tier 2 + 3/4, generated SV VOID included', () => {
  const s = scaleStatBlock(CROWN, CHECKPOINT)
  assert.equal(s.ac, 16) // floor(13 + 3.575)
  assert.equal(statOf(s, 'CHA'), '+19')
  assert.equal(statOf(s, 'SV MAGIC'), '+25') // floor(20 + 5.5): revision 2 no longer rounds first
  assert.equal(s.weight, '0.8')
  assert.deepEqual(
    s.saves.map((v) => `${v.key} ${v.value}`),
    ['SV MAGIC +25', 'SV VOID +2']
  )
  assert.equal(generatedAccuracy(CROWN, CHECKPOINT), undefined, 'not a weapon')
})

test('Crown: the whole-level AC / CHA / SV MAGIC / WT tables and the SV VOID line', () => {
  const ac = ['13', '14', '15', '16', '18', '19', '20', '22', '23', '24', '26']
  const cha = ['15', '16', '18', '19', '21', '22', '24', '25', '27', '28', '30']
  const svm = ['20', '22', '24', '26', '28', '30', '32', '34', '36', '38', '40']
  const wt = ['1.0', '1.0', '0.9', '0.8', '0.7', '0.6', '0.5', '0.4', '0.3', '0.2', '0.1']

  for (const full of WHOLE) {
    const s = scaleStatBlock(CROWN, at(full))
    assert.equal(String(s.ac), ac[full], `AC at +${full}`)
    assert.equal(statOf(s, 'CHA'), `+${cha[full]}`, `CHA at +${full}`)
    assert.equal(statOf(s, 'SV MAGIC'), `+${svm[full]}`, `SV MAGIC at +${full}`)
    assert.equal(s.weight, wt[full], `WT at +${full}`)
    assert.equal(statOf(s, 'SV VOID'), full === 0 ? undefined : `+${full}`, `SV VOID at +${full}`)
  }
})

test('whole-tier weight is exact decimal arithmetic: no IEEE754 overshoot at tier 10', () => {
  // In doubles, 3.0 * (1 - 0.09 * 10) is 0.30000000000000027 and would ceil to 0.4. Rules
  // revision 3 evaluates whole tiers in exact integers, so the answer is the decimal 0.3.
  assert.equal(3.0 * (1 - 0.09 * 10) > 0.3, true)
  assert.equal(scaleWeight(3.0, at(10)), 0.3)
  assert.equal(scaleStatBlock(THELVORN, at(10)).weight, '0.3')
  assert.equal(scaleWeight(1.0, at(10)), 0.1)
  assert.equal(scaleStatBlock(CROWN, at(10)).weight, '0.1')
})

test('a negative stat SHRINKS toward zero and stops there', () => {
  assert.equal(scalePrimary(-5, at(0)), -5)
  assert.equal(scalePrimary(-5, at(2, 3)), -3) // |base| <= 10: by the tier, fraction ignored
  assert.equal(scalePrimary(-5, at(5)), 0)
  assert.equal(scalePrimary(-5, at(9)), 0) // never crosses into a bonus
  assert.equal(scalePrimary(-30, at(5)), -15) // |base| > 10: by round(|base| * effective / 10)
  assert.equal(scalePrimary(-100, at(5)), -50)
  assert.equal(scalePrimary(-100, at(10)), 0)

  const s = scaleStatBlock(AXE, CHECKPOINT)
  assert.equal(s.ac, -3)
  assert.equal(statOf(s, 'WIS'), '-3')
  assert.equal(statOf(s, 'INT'), '-3')
  assert.equal(scaleStatBlock(AXE, at(5)).ac, 0)
  assert.equal(statOf(scaleStatBlock(AXE, at(6)), 'WIS'), '0')
  assert.equal(statOf(scaleStatBlock(GHOUL_HEART, at(3)), 'CHA'), '-7')
})

test('base 0 stays 0, and base 1..10 is a flat +tier that ignores the fraction', () => {
  for (const full of WHOLE) assert.equal(scalePrimary(0, at(full, 1)), 0)
  const zeroed = scaleStatBlock(parseStatsBlock('AC: 0\n\nSTR: +0'), CHECKPOINT)
  assert.equal(zeroed.ac, 0)
  assert.equal(statOf(zeroed, 'STR'), '+0') // unchanged, so the SOURCE's own spelling survives

  const s = scaleStatBlock(AXE, CHECKPOINT)
  assert.equal(statOf(s, 'STR'), '+12')
  assert.equal(statOf(s, 'STA'), '+12')
  assert.equal(statOf(s, 'SV FIRE'), '+7')
  assert.equal(statOf(scaleStatBlock(AXE, at(2)), 'STR'), '+12')
  assert.equal(scalePrimary(10, at(2, 3)), 12)
  assert.equal(scalePrimary(11, at(2, 3)), 14) // …one point of base later, the fraction counts
})

test('the weight ENTRY GUARD leaves a 0.1 item alone at every tier, output clamps at 0', () => {
  for (const full of WHOLE) {
    assert.equal(scaleStatBlock(GHOUL_HEART, at(full)).weight, '0.1')
    assert.equal(scaleWeight(0.1, at(full)), 0.1)
    assert.equal(scaleWeight(0, at(full)), 0)
  }
  assert.equal(scaleWeight(3.0, at(0, 0)), 3.0) // tier 0 is the other half of the guard
  assert.equal(scaleWeight(12.0, CHECKPOINT), 9.0)
  assert.equal(scaleStatBlock(AXE, CHECKPOINT).weight, '9.0')
})

test('DELAY never scales, so the whole ratio gain is the DMG numerator', () => {
  for (const full of WHOLE) {
    assert.equal(scaleStatBlock(AXE, at(full)).atkDelay, 40)
    assert.equal(scaleStatBlock(THELVORN, at(full)).atkDelay, 26)
  }
  const s = scaleStatBlock(AXE, CHECKPOINT)
  assert.equal(s.dmg, 38) // 30 + floor(30 * 2.75 / 10)
  assert.equal(damageRatio(s.dmg, s.atkDelay)?.toFixed(2), '0.95')
  assert.equal(damageRatio(AXE.dmg, AXE.atkDelay)?.toFixed(2), '0.75')
})

// =================================================================================
// 4. THE BLOCK ADAPTER
// =================================================================================

test('stat keys normalize to one spelling, and heroics are not attributes', () => {
  assert.equal(normalizeStatKey('sv magic'), 'SV_MAGIC')
  assert.equal(normalizeStatKey('MAGIC'), 'SV_MAGIC')
  assert.equal(normalizeStatKey('Mana'), 'MP')
  assert.equal(normalizeStatKey('Mana Regen'), 'MANA_REGEN') // never folded into MANA → MP
  assert.equal(normalizeStatKey('Endurance Regen'), 'END_REGEN')
  assert.equal(normalizeStatKey('Regen'), 'REGEN') // unknown to the engine, exactly as upstream
  assert.equal(normalizeStatKey('ENDUR'), 'END')
  assert.equal(normalizeStatKey('Damage'), 'DMG')
  assert.equal(normalizeStatKey('Backstab DMG'), 'BACKSTAB')
  assert.equal(normalizeStatKey('WT'), 'WEIGHT')
  assert.equal(normalizeStatKey('SV. Void:'), 'SV_VOID')
  assert.equal(normalizeStatKey('ResistCorruption'), 'SV_CORRUPTION')
  assert.equal(normalizeStatKey('HEROIC STR'), 'HEROIC_STR')

  assert.equal(upgradeStatClass('WIS'), 'primary')
  assert.equal(upgradeStatClass('SV POISON'), 'primary')
  assert.equal(upgradeStatClass('Haste'), 'flat')
  assert.equal(upgradeStatClass('DMG'), 'damage')
  assert.equal(upgradeStatClass('Backstab'), 'backstab')
  assert.equal(upgradeStatClass('Range'), 'range')
  assert.equal(upgradeStatClass('Accuracy'), 'accuracy')
  assert.equal(upgradeStatClass('Atk Delay'), 'delay')
  assert.equal(upgradeStatClass('WT'), 'weight')
  for (const k of ['Attack', 'Dmg Bon', 'Size', 'Rec Level', 'HEROIC STR', 'Charges', 'SV CHROMATIC', 'SV ALL']) {
    assert.equal(upgradeStatClass(k), 'unchanged', k)
  }
})

test('flat stats, Backstab and Range move; unmodeled fields are copied', () => {
  const b = parseStatsBlock('Haste: 36% HP Regen: +2 Regen: +2\n\nAttack: +10 Backstab: 25 Dmg Bon: 24\n\nRec Level: 45\n\nRange: 150')
  const s = scaleStatBlock(b, at(3, 5))
  assert.equal(statOf(s, 'HASTE'), '39%') // +full, fraction ignored, unit preserved
  assert.equal(statOf(s, 'HP REGEN'), '+5')
  assert.equal(statOf(s, 'REGEN'), '+2', 'a bare Regen is not a key the engine knows, so it is copied')
  assert.equal(statOf(s, 'ATTACK'), '+10')
  assert.equal(statOf(s, 'REC LEVEL'), '45')
  assert.equal(s.backstab, 29) // 25 + floor(25 * 3.625 / 20)
  assert.equal(s.range, '180') // 150 + 10 * 3
  assert.equal(s.dmgBonus, 24)
  // A range the wiki states as a triple is not one number, so it is left alone.
  assert.equal(scaleStatBlock({ ...EMPTY, range: '100/200/300' }, at(5)).range, '100/200/300')
})

test('`SV. Void:` and `Accuracy: +x%` are rows that scale, from the parser AND the stored corpus', () => {
  // The three committed pages, read the way the app reads them (`knowledgeFromDb` repairs the
  // scrape-time parse, which filed these lines as flags) and re-parsed from their own statsBlock.
  const db = itemsJson as unknown as ItemDbFile
  const cases: [string, string, string][] = [
    ['clawed knuckle-ring', 'SV VOID', '+6'], // 1 + 5
    ['rotting faydark mask', 'SV VOID', '6'], // 1 + 5, no sign written so none drawn
    ['man-o-war', 'ACCURACY', '+15%'] // 2.5 + floor(25 * log2(32)) / 10
  ]
  for (const [key, row, at5] of cases) {
    const entry = db.items[key]
    assert.ok(entry?.stats && entry.statsBlock, key)
    for (const block of [knowledgeFromDb(entry).stats, parseStatsBlock(entry.statsBlock)]) {
      assert.ok(block)
      assert.ok(!block.flags.some((f) => /Void|Accuracy/i.test(f)), `${key}: no longer a flag`)
      const scaled = scaleStatBlock(block, at(5))
      assert.equal(statOf(scaled, row), at5, `${key} ${row} at +5`)
      // The stated line suppresses the generated duplicate.
      assert.equal(scaled.saves.filter((s) => s.key === 'SV VOID').length, row === 'SV VOID' ? 1 : 0, key)
      assert.equal(generatedAccuracy(block, at(5)), undefined, key)
    }
  }
})

test('a scaled decimal reads like the wiki slider: three decimals at most, zeros trimmed', () => {
  const authored: ItemStatBlock = { ...EMPTY, slot: 'PRIMARY', dmg: 10, stats: [{ key: 'ACCURACY', value: '+0.3%' }] }
  assert.equal(0.3 + 11.4, 11.700000000000001)
  assert.equal(statOf(scaleStatBlock(authored, at(4, 8)), 'ACCURACY'), '+11.7%')
})

test('the generated rows are APPENDED, so a caller pairing rows by index sees them as additions', () => {
  const s = scaleStatBlock(AXE, at(4))
  const statKeys = (rows: ItemStat[]): string[] => rows.map((r) => r.key)
  assert.deepEqual(statKeys(s.stats), [...statKeys(AXE.stats), WEAPON_ACCURACY_KEY])
  assert.deepEqual(statKeys(s.saves), [...statKeys(AXE.saves), 'SV VOID'])
})

test('scaling is pure: the source block is never mutated and the rest is carried across', () => {
  const before = JSON.stringify(THELVORN)
  const s = scaleStatBlock(THELVORN, CHECKPOINT)
  assert.equal(JSON.stringify(THELVORN), before)
  assert.deepEqual(s.flags, THELVORN.flags)
  assert.equal(s.slot, 'PRIMARY')
  assert.equal(s.skill, '1H Slashing')
  assert.equal(s.size, 'MEDIUM')
  assert.deepEqual(s.classes, ['PAL'])
  assert.deepEqual(s.effects, THELVORN.effects)
  assert.deepEqual(s.extras, THELVORN.extras)
})
