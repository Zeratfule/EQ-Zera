// THE DECEMBER 2026 spells_us.txt LAYOUT: 191 FIELDS (EQ Zera, 2026-12-02).
//
// The client patched on 2026-12-01 writes every row one field wider than the 190-field layout: one
// more column (raw 189) in the unread tail just before the effect slots, which stay the last field.
// tests/fixtures/spellsUs191-rows.txt is twelve REAL rows copied from the owner's patched install
// (public game data, CRLF as the client writes it). The values pinned below are what the 190-field
// file parsed to before the patch (the owner's cached table, 2026-11-25): the patch moved nothing
// the app reads, so the new rows must parse to exactly the old answers.

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { KNOWN_ROW_LENGTHS, parseSpellsUs, realign } from '../src/main/resist/spellsUsParse'
import { clientRowsFor } from '../src/main/resist/spellsUsRows'
import { describeClientSpell } from '../src/shared/clientSpellEffects'

const TEXT = readFileSync(join(import.meta.dirname, 'fixtures', 'spellsUs191-rows.txt'), 'latin1')
const LINES = TEXT.split('\r\n').filter(Boolean)
const TABLE = parseSpellsUs(TEXT)

/** A real row as the 190-field client wrote it: the new tail column (raw 189) taken out. */
function as190(line: string): string {
  const f = line.split('^')
  return [...f.slice(0, 189), ...f.slice(190)].join('^')
}

test('every fixture row is 191 fields and the width is a measured one', () => {
  assert.equal(LINES.length, 12)
  for (const l of LINES) assert.equal(l.split('^').length, 191)
  assert.equal(KNOWN_ROW_LENGTHS.has(191), true)
  assert.equal(KNOWN_ROW_LENGTHS.has(193), false, 'a wider tail is a new layout until measured')
})

test('the effect slots are still the last field and realign maps them to 172', () => {
  for (const l of LINES) {
    const f = realign(l.split('^'))
    assert.ok(f, l.slice(0, 20))
    assert.equal(f.length, 173)
    assert.equal(f[172], l.split('^')[190])
    assert.match(f[172], /^\d+\|-?\d+\|/)
  }
})

test('the 191-field rows parse to exactly what the 190-field file parsed to', () => {
  // Pre-patch values (the owner's 190-field cached table, version 6, 2026-11-25).
  assert.deepEqual(TABLE["oathbreaker's curse"], {
    axis: 'magic',
    resistAdj: -200,
    castMs: 0,
    aeMaxTargets: 2,
    targetType: 4,
    hpSlot: { base: -80, max: 80, calc: 100 },
    hp: [{ base: -80, max: 80, calc: 100, perTick: true }],
    hpDuration: { formula: 2, value: 9 }
  })
  assert.deepEqual(TABLE.odium, {
    axis: 'magic',
    resistAdj: 0,
    castMs: 3000,
    recastMs: 6000,
    mana: 409,
    targetType: 5,
    hpSlot: { base: -217, max: 325, calc: 103 },
    hp: [{ base: -217, max: 325, calc: 103, perTick: true }],
    hpDuration: { formula: 7, value: 5 }
  })
  assert.deepEqual(TABLE['smiting strike'], { axis: 'magic', resistAdj: -250, castMs: 0, targetType: 5 })
  assert.deepEqual(TABLE.tashani?.debuffSlots, [{ axis: 'magic', base: -10, calc: 101, max: 23 }])
  assert.equal(TABLE['frost bolt']?.axis, 'cold')
  assert.equal(TABLE['frost bolt']?.recastMs, 13000)
  assert.equal(TABLE['rain of fire']?.axis, 'fire')
  assert.equal(TABLE['rain of fire']?.aeMaxTargets, 4)
  assert.deepEqual(TABLE['ethereal cleansing']?.hp, [{ base: 10, max: 100, calc: 103, perTick: true }])
  assert.equal(TABLE['lightning bolt']?.mana, 53)
  assert.equal(TABLE['complete heal']?.mana, 350)
})

test('the new column is not read: each row parses the same with it taken out', () => {
  const old = parseSpellsUs(LINES.map(as190).join('\r\n'))
  for (const l of LINES) assert.equal(as190(l).split('^').length, 190)
  assert.deepEqual(TABLE, old)
  // Table Flip is the one row with a value in the new column (20); nothing it says moves.
  const flip = LINES.find((l) => l.startsWith('74125^'))
  assert.equal(flip?.split('^')[189], '20')
  assert.deepEqual(TABLE['table flip'], { axis: null, resistAdj: 0, castMs: 10000, targetType: 44, hpSlot: { base: -3500, max: 0, calc: 100 }, hp: [{ base: -3500, max: 0, calc: 100, perTick: false }] })
})

test("Oathbreaker's Curse decodes from the real 191-field row, recourse included", () => {
  const found = clientRowsFor(TEXT, new Set(["oathbreaker's curse", 'unrighteous bash']))
  assert.equal(found.rows["oathbreaker's curse"].recourseId, 74044)
  assert.equal(found.names[74044], "Oathbreaker's Curse Recourse")
  assert.deepEqual(describeClientSpell(found.rows["oathbreaker's curse"], found.names), [
    'Decrease Hitpoints by 80 per tick',
    "Return 100% of this spell's damage as hitpoints (up to 80 per hit)",
    'Decrease AC by 10 (grows 1 per level, up to 40)',
    'Increase Curse Counter by 9',
    'Duration: 54s at level 50',
    "Recourse: Oathbreaker's Curse Recourse"
  ])
  assert.deepEqual(describeClientSpell(found.rows['unrighteous bash'], found.names), [
    'Reduce Bash timer by 1s',
    'Increase Bash damage by 15',
    'Allows bashing with a two-handed weapon',
    'Duration: permanent'
  ])
})

test('two more tail columns (193, a width nobody measured) is skipped, not read at a guessed offset', () => {
  const wider = LINES.map((l) => {
    const f = l.split('^')
    return [...f.slice(0, 190), '0', '0', f[190]].join('^')
  })
  assert.deepEqual(parseSpellsUs(wider.join('\r\n')), {})
})
