// THE MID-DECEMBER 2026 spells_us.txt LAYOUT: 192 FIELDS (EQ Zera, 2026-12-22).
//
// The client patched on 2026-12-15 writes every row one field wider than the 191-field layout: one
// more column (raw 190) in the unread tail just before the effect slots, which stay the last field.
// tests/fixtures/spellsUs192-rows.txt is the SAME twelve spells as spellsUs191-rows.txt, copied from
// the owner's install after the patch (public game data, CRLF as the client writes it). The patch
// moved nothing the app reads, so the new rows must parse to exactly what the 191-field rows did.

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { KNOWN_ROW_LENGTHS, parseSpellsUs, realign } from '../src/main/resist/spellsUsParse'

const read = (name: string): string => readFileSync(join(import.meta.dirname, 'fixtures', name), 'latin1')
const TEXT_191 = read('spellsUs191-rows.txt')
const TEXT_192 = read('spellsUs192-rows.txt')
const LINES = TEXT_192.split('\r\n').filter(Boolean)

test('every fixture row is 192 fields and the width is a measured one', () => {
  assert.equal(LINES.length, 12)
  for (const l of LINES) assert.equal(l.split('^').length, 192)
  assert.equal(KNOWN_ROW_LENGTHS.has(192), true)
})

test('each 192-field row is its 191-field row with one column inserted at raw 190', () => {
  const old = new Map(TEXT_191.split('\r\n').filter(Boolean).map((l) => [l.split('^')[0], l]))
  for (const l of LINES) {
    const f = l.split('^')
    assert.equal([...f.slice(0, 190), ...f.slice(191)].join('^'), old.get(f[0]), f[1])
  }
})

test('the effect slots are still the last field and realign maps them to 172', () => {
  for (const l of LINES) {
    const f = realign(l.split('^'))
    assert.ok(f, l.slice(0, 20))
    assert.equal(f.length, 173)
    assert.equal(f[172], l.split('^')[191])
    assert.match(f[172], /^\d+\|-?\d+\|/)
  }
})

test('the 192-field rows parse to exactly what the 191-field rows parsed to', () => {
  const before = parseSpellsUs(TEXT_191)
  const after = parseSpellsUs(TEXT_192)
  assert.ok(Object.keys(before).length >= 10)
  assert.deepEqual(after, before)
})
