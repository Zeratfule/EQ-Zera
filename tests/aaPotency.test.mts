// aaPotency.test.mts — what each AA rank gives, read from the wiki description
// (src/shared/aaPotency.ts). Runs over the WHOLE bundled catalog and pins the coverage, then
// spot-checks every description shape the parser handles and the ones it must refuse.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AaCatalogData, AaCatalogEntry } from '../src/shared/aaCatalog'
import { aaPotency, descriptionAtRank, effectTextAt, effectValueAt, type AaPotency } from '../src/shared/aaPotency'
import { AA_POTENCY_OVERRIDES, type AaPotencyOverride } from '../src/shared/aaPotencyOverrides'

const CATALOG = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'src/renderer/src/data/eqlegends/aaCatalog.json'), 'utf8')) as AaCatalogData

function entry(name: string): AaCatalogEntry {
  const e = CATALOG.entries.find((x) => x.name === name)
  assert.ok(e, `catalog has ${name}`)
  return e
}

const NO_OVERRIDES: Record<string, AaPotencyOverride> = {}

/** What the DESCRIPTION alone gives — the spot-checks below test the parser, not the curated table. */
function potency(name: string): AaPotency {
  const p = aaPotency(entry(name), NO_OVERRIDES)
  assert.ok(p, `${name} has potency`)
  return p
}

const values = (name: string, i = 0): (string | null)[] => potency(name).effects[i].values

function coverage(overrides?: Record<string, AaPotencyOverride>): { kinds: Record<string, number>; none: string[] } {
  const kinds: Record<string, number> = {}
  const none: string[] = []
  for (const e of CATALOG.entries) {
    const p = aaPotency(e, overrides)
    if (p === null) {
      if (e.maxRank > 1) none.push(e.name)
      continue
    }
    assert.ok(e.maxRank > 1, `${e.name} is single-rank but got potency`)
    for (const fx of p.effects) assert.equal(fx.values.length, e.maxRank, `${e.name}: one value per rank`)
    kinds[p.kind] = (kinds[p.kind] ?? 0) + 1
  }
  return { kinds, none: none.sort() }
}

test('COVERAGE (description alone): every multi-rank AA but three, and no single-rank AA', () => {
  assert.equal(CATALOG.entries.length, 178)
  const { kinds, none } = coverage(NO_OVERRIDES)
  assert.deepEqual(kinds, { list: 73, perRank: 3, rankText: 1, granted: 33 })
  assert.deepEqual(none, ['Harm Touch', 'Lay on Hands', 'Quick Evacuation'])
})

test('COVERAGE (as shipped, with the curated table): all 113 multi-rank AAs', () => {
  const { kinds, none } = coverage()
  assert.deepEqual(kinds, { list: 70, perRank: 3, rankText: 1, granted: 33, override: 6 })
  assert.deepEqual(none, [])
})

test('a slash list per rank, two effects, labels from the words after each list', () => {
  const p = potency('Adamant Will')
  assert.equal(p.kind, 'list')
  assert.deepEqual(
    p.effects.map((e) => [e.label, e.values]),
    [
      ['chance to resist charm', ['20%', '40%', '60%', '80%']],
      ['chance to resist mesmerization spells', ['15%', '30%', '45%', '60%']]
    ]
  )
  assert.equal(effectTextAt(p.effects[0], 2), '40% chance to resist charm')
  assert.equal(descriptionAtRank(entry('Adamant Will'), 4), 'This passive ability grants you an additional 80% chance to resist charm, and 60% chance to resist mesmerization spells.')
})

test('"by N" reads the label from before the list, with + for increases and - for reduces', () => {
  const alch = potency('Alchemy Mastery').effects[0]
  assert.equal(effectTextAt(alch, 2), '-25% chance of failing Alchemy recipes')
  const breath = potency('Circular Breathing').effects[0]
  assert.equal(effectTextAt(breath, 3), '+3 endurance regeneration')
  assert.deepEqual(values('Rapid Feign'), ['1 sec', '3 sec', '5 sec'])
})

test('per-rank linear values multiply by the rank', () => {
  assert.deepEqual(values('Mental Clarity'), ['1', '2', '3', '4'])
  assert.deepEqual(values('Persistent Casting'), ['11%', '22%', '33%', '44%', '55%', '66%'])
  assert.equal(potency('Persistent Casting').effects[0].label, 'chance to regain concentration')
  const hunter = values("Hunter's Attack Power")
  assert.equal(hunter.length, 26)
  assert.equal(hunter[25], '104')
  assert.equal(descriptionAtRank(entry('Mental Clarity'), 3), 'This passive ability increases your mana regeneration by 3 points.')
})

test('percent on every token, decimals and spaced slashes', () => {
  assert.deepEqual(values('Double Riposte'), ['5%', '10%', '15%'])
  const slay = potency('Slay Undead')
  assert.deepEqual(slay.effects[0].values, ['2.25%', '2.35%', '2.4%'])
  assert.deepEqual(slay.effects[1].values, ['445%', '850%', '1250%'])
  assert.equal(slay.effects[1].label, 'damage against undead and vampiric targets')
})

test('a "?" is UNKNOWN (null), never 0', () => {
  assert.deepEqual(values('Turn Summoned'), ['400', '800', null])
  assert.deepEqual(values('Unbound Companion'), ['2%', null, null])
  const fx = potency('Unbound Companion').effects[0]
  assert.equal(effectValueAt(fx, 2), 'unknown')
  assert.match(descriptionAtRank(entry('Turn Summoned'), 3), /deals \? damage/)
})

test('word lists count as numbers', () => {
  const p = potency('Symphonic Aura')
  assert.deepEqual(p.effects[0].values, ['1', '2', '3', '4', '5'])
  assert.equal(effectTextAt(p.effects[0], 3), '3 Bard songs to auto pulse')
})

test('"Rank 1: … Rank 2: …" sections give each rank its own text', () => {
  const p = potency("Conjurer's Efficiency")
  assert.equal(p.kind, 'rankText')
  assert.equal(p.effects[0].values.length, 5)
  assert.match(p.effects[0].values[0] ?? '', /^This passive ability prevents components/)
  assert.match(p.effects[0].values[2] ?? '', /by 25%/)
  assert.equal(descriptionAtRank(entry("Conjurer's Efficiency"), 5), p.effects[0].values[4])
})

test('only lists as long as maxRank count: Steadfast Will ignores 8/8, 7/8 and 6/8', () => {
  const p = potency('Steadfast Will')
  assert.equal(p.effects.length, 1)
  assert.deepEqual(p.effects[0].values, ['15%', '30%', '50%', '60%', '70%', '80%', '90%', '100%'])
})

test('a requirement list ("Critical Affliction rank 1/2/3") is not a potency', () => {
  const p = potency('Destructive Cascade')
  assert.equal(p.effects.length, 1)
  assert.deepEqual(p.effects[0].values, ['125%', '150%', '175%'])
})

test('BANESTRIKE: a 4-value list over 3 ranks keeps the FIRST maxRank values (its rank columns agree)', () => {
  const p = potency('Banestrike')
  assert.equal(p.kind, 'list')
  assert.deepEqual(p.effects[0].values, ['2%', '4%', '7%'])
  // the same longer list on an AA without agreeing rank columns is refused
  const bare = { ...entry('Banestrike'), rankValues: undefined, granted: undefined }
  assert.equal(aaPotency(bare, NO_OVERRIDES), null)
})

test('granted AAs use their rank columns, with the unit and label from the description', () => {
  const bard = potency('Class Reincarnation: Bard')
  assert.equal(bard.kind, 'granted')
  assert.deepEqual(bard.effects[0].values, ['3%', '6%', '9%'])
  assert.equal(effectTextAt(bard.effects[0], 2), '+6% movement speed')
  const troll = potency('Race Reincarnation: Troll').effects[0]
  assert.deepEqual(troll.values, ['+3 HP gen', '+6 HP gen', '+9 HP gen'])
  assert.equal(effectTextAt(troll, 1), '+3 HP gen')
})

test('no per-rank info means no potency: never invent numbers', () => {
  assert.equal(aaPotency(entry('Quick Evacuation'), NO_OVERRIDES), null)
  assert.equal(aaPotency(entry('Lay on Hands'), NO_OVERRIDES), null)
  const single = CATALOG.entries.find((e) => e.maxRank === 1)
  assert.ok(single)
  assert.equal(aaPotency(single), null)
  assert.equal(descriptionAtRank(entry('Lay on Hands'), 3), entry('Lay on Hands').description)
})

test('OVERRIDES win over the parse and carry their source; a wrong-length override is ignored', () => {
  const url = 'https://eqlwiki.com/Alternate_Advancement'
  const overrides: Record<string, AaPotencyOverride> = {
    'quick evacuation': { source: 'From a test', url, effects: [{ label: 'faster evacuation casts', values: ['10%', '20%', null] }] },
    'adamant will': { source: 'From a test', url, effects: [{ label: 'wrong length', values: ['1%'] }] }
  }
  const qe = aaPotency(entry('Quick Evacuation'), overrides)
  assert.ok(qe)
  assert.equal(qe.kind, 'override')
  assert.deepEqual(qe.source, { text: 'From a test', url })
  assert.deepEqual(qe.effects[0].values, ['10%', '20%', null])
  assert.equal(aaPotency(entry('Adamant Will'), overrides)?.kind, 'list')
  assert.equal(aaPotency(entry('Adamant Will'))?.source, null)
})

/** The shipped curated table, value for value (research pass 2026-11-28). */
test('THE CURATED TABLE: each override as shipped', () => {
  const shipped = (name: string): AaPotency => {
    const p = aaPotency(entry(name))
    assert.equal(p?.kind, 'override', `${name} is curated`)
    assert.ok(p)
    return p
  }
  const turn = shipped('Turn Summoned')
  assert.deepEqual(turn.effects[0].values, ['400', '800', '1200'])
  assert.equal(turn.source?.text, "From the game's spell files")
  assert.match(turn.note ?? '', /5% chance to trigger Infusion of Elemental Light I/)
  const loh = shipped('Lay on Hands')
  assert.deepEqual(loh.effects[0].values, ['5001', '6251', '7501', '8751', '10001', '11251', '12501', '13751', '15001', '16251'])
  assert.equal(loh.effects[0].label, 'heal at level 50 (scales with level)')
  const ht = shipped('Harm Touch')
  assert.deepEqual(ht.effects[0].values, ['751', '751', '801', '801', '851', '851', '901', '901', '1001', '1001'])
  assert.match(ht.source?.text ?? '', /^Best reading of the game's spell files/)
  assert.match(ht.note ?? '', /Ranks 9 and 10/)
  const qe = shipped('Quick Evacuation')
  assert.deepEqual(qe.effects[0].values, ['10%', '25%', '50%'])
  const uc = shipped('Unbound Companion')
  assert.deepEqual(uc.effects[0].values, ['2%', '4%', '6%'])
  assert.match(uc.source?.text ?? '', /not yet confirmed in game/)
  const bane = shipped('Banestrike')
  assert.deepEqual(bane.effects[0].values, ['2%', '4%', '7%'])
  assert.equal(bane.note, 'The wiki lists a 4th rank at 10%.')
  // the AAs research agreed with stay on the parsed wiki values
  for (const name of ['Unbound Fury', 'Double Riposte', 'Jam Fest', 'Mental Clarity', 'Symphonic Aura']) assert.notEqual(aaPotency(entry(name))?.kind, 'override', name)
})

test('override copy carries no em or en dashes', () => {
  for (const [key, o] of Object.entries(AA_POTENCY_OVERRIDES)) {
    const copy = [o.source, o.note ?? '', ...o.effects.map((e) => e.label)].join(' ')
    assert.doesNotMatch(copy, /[–—]/, key)
  }
})

test('deterministic: two runs over the catalog are identical', () => {
  const a = JSON.stringify(CATALOG.entries.map((e) => aaPotency(e)))
  const b = JSON.stringify(CATALOG.entries.map((e) => aaPotency(e)))
  assert.equal(a, b)
})
