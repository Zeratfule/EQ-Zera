// THE CLIENT-FILE FALLBACK FOR ITEM EFFECTS (owner, 2026-12-01). Torrid Corruptor's two effects have
// no wiki description; the game's own spells_us.txt states both. These rows are hand-copied
// fixtures of the owner's install (190-field layout, 2026-11), never the real file.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clientRowsFor } from '../src/main/resist/spellsUsRows'
import { describeClientSpell, parseClientSlots } from '../src/shared/clientSpellEffects'

/** One 190-field row: zeros except the fields given (raw, pre-realign indexes). */
function row(fields: Record<number, string>): string {
  const f = Array.from({ length: 190 }, () => '0')
  for (const [i, v] of Object.entries(fields)) f[Number(i)] = v
  return f.join('^')
}

const OATHBREAKER = row({
  0: '74043',
  1: "Oathbreaker's Curse",
  11: '2',
  12: '9',
  82: '74044',
  189: '1|10|0|0|100|0$2|10|0|0|100|0$3|0|-80|0|100|80$4|457|1000|0|100|80$5|10|0|0|100|0$6|10|0|0|100|0$7|1|-10|0|102|40$8|116|9|0|100|9'
})
const RECOURSE = row({ 0: '74044', 1: "Oathbreaker's Curse Recourse", 11: '2', 12: '9', 189: '7|1|-10|0|102|40' })
const UNRIGHTEOUS = row({ 0: '74047', 1: 'Unrighteous Bash', 11: '50', 189: '1|227|1|10|100|0$2|220|15|10|100|0$3|226|1|0|100|0' })
const UNKNOWN = row({ 0: '74045', 1: 'Lingering Promise', 189: '5|475|100|74045|100|0' })
/** Haste's own row shape (`11|101|0|102|150`): attack speed written as an offset from 100. */
const HASTE = row({ 0: '1', 1: 'Haste', 11: '1', 12: '3', 189: '1|11|101|0|102|150' })
const FILE = [OATHBREAKER, RECOURSE, UNRIGHTEOUS, UNKNOWN, HASTE].join('\r\n')

const WANTED = new Set(["oathbreaker's curse", 'unrighteous bash', 'lingering promise', 'haste'])

test('slots parse as slot|SPA|base|limit|calc|max and skip malformed chunks', () => {
  assert.deepEqual(parseClientSlots('3|0|-80|0|100|80$junk$4|457'), [{ slot: 3, spa: 0, base: -80, limit: 0, calc: 100, max: 80 }])
})

test('rows are picked by name with their recourse resolved to a name', () => {
  const found = clientRowsFor(FILE, WANTED)
  assert.deepEqual(Object.keys(found.rows).sort(), ['haste', 'lingering promise', "oathbreaker's curse", 'unrighteous bash'])
  assert.equal(found.rows["oathbreaker's curse"].recourseId, 74044)
  assert.equal(found.names[74044], "Oathbreaker's Curse Recourse")
})

test("Oathbreaker's Curse decodes to plain lines, blank slots skipped", () => {
  const found = clientRowsFor(FILE, WANTED)
  assert.deepEqual(describeClientSpell(found.rows["oathbreaker's curse"], found.names), [
    'Decrease Hitpoints by 80 per tick',
    'Return 100% of damage dealt as hitpoints',
    'Decrease AC by 10 (+1 per level, up to 40)',
    'Increase Curse Counter by 9',
    'Duration: 54s at level 50',
    "Recourse: Oathbreaker's Curse Recourse"
  ])
})

test('Unrighteous Bash decodes its skill effects by skill name', () => {
  const found = clientRowsFor(FILE, WANTED)
  assert.deepEqual(describeClientSpell(found.rows['unrighteous bash'], found.names), [
    'Reduce Bash timer by 1s',
    'Increase Bash damage by 15',
    'Allows bashing with a two-handed weapon',
    'Duration: permanent'
  ])
})

test('haste reads as a percent over 100 that grows with level to its cap', () => {
  const found = clientRowsFor(FILE, WANTED)
  assert.deepEqual(describeClientSpell(found.rows.haste, found.names), [
    'Increase Attack Speed by 1% (+1 per level, up to 50%)',
    'Duration: 18s at level 50'
  ])
})

test('an SPA without a confident meaning prints its numbers, never a guess', () => {
  const found = clientRowsFor(FILE, WANTED)
  assert.deepEqual(describeClientSpell(found.rows['lingering promise'], found.names), [
    'Effect 475 (unknown): 100, 74045, 100, 0'
  ])
})

test('a row of an unmeasured width is skipped, like the resist parser does', () => {
  const short = OATHBREAKER.split('^').slice(0, 172).join('^')
  assert.deepEqual(clientRowsFor(short, WANTED).rows, {})
})

test('no decoded line carries an em dash (copy rule)', () => {
  const found = clientRowsFor(FILE, WANTED)
  for (const r of Object.values(found.rows)) for (const l of describeClientSpell(r, found.names)) assert.ok(!/[–—]/.test(l), l)
})
