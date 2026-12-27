// aaPotency.test.mts — what each AA rank gives, read from the wiki description
// (src/shared/aaPotency.ts). Runs over the WHOLE bundled catalog and pins the coverage, then
// spot-checks every description shape the parser handles and the ones it must refuse.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AaCatalogData, AaCatalogEntry } from '../src/shared/aaCatalog'
import { aaPotency, effectTextAt, effectValueAt, type AaPotency } from '../src/shared/aaPotency'
import { plannedRank, potencyLineText } from '../src/shared/aaPotencyText'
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
    // one value per rank; only a curated row may list ranks past the catalog's (Banestrike IV)
    for (const fx of p.effects) assert.equal(fx.values.length, p.ranks, `${e.name}: one value per rank`)
    if (p.kind === 'override') assert.ok(p.ranks >= e.maxRank, e.name)
    else assert.equal(p.ranks, e.maxRank, e.name)
    kinds[p.kind] = (kinds[p.kind] ?? 0) + 1
  }
  return { kinds, none: none.sort() }
}

/** Multi-rank AAs whose text gives one rank's figure, or none (new in the 2026-12 revisions, mostly). */
const NOT_STATED = [
  'Ambidexterity',
  'Area Taunt',
  'Bestow Divine Aura',
  'Blur of Axes',
  'Dead Mesmerization',
  'Deadly Aim',
  'Divine Arbitration',
  'Divine Aura',
  'Divine Stun',
  'Eldritch Rune',
  'Energetic Attunement',
  'Enhanced Root',
  'Escape',
  'Fleet of Foot',
  'Guardian of the Forest',
  'Hand of Piety',
  'Hastened Stealth',
  'Improved Divine Intervention',
  'Improved Familiar',
  'Improved War Cry',
  'Innate Enlightenment',
  'Living Shield',
  'Mana Burn',
  'Mend Companion',
  'Nimble Evasion',
  'Poison Injection',
  'Purge Poison',
  'Purify Body',
  'Purify Soul',
  'Rabid Bear',
  'Radiant Cure',
  'Rampage',
  'Spirit of the Wood',
  'Strong Root',
  'Technique of Master Wu',
  'Total Domination',
  'Turn Undead',
  'Virulent Paralysis',
  'Wrath of the Wild'
]

test('COVERAGE (description alone): the multi-rank AAs whose text says what each rank gives, and no single-rank AA', () => {
  assert.equal(CATALOG.entries.length, 213)
  const { kinds, none } = coverage(NO_OVERRIDES)
  assert.deepEqual(kinds, { list: 76, perRank: 3, rankText: 1, granted: 34 })
  assert.deepEqual(none, [...NOT_STATED, 'Harm Touch', 'Lay on Hands', 'Quick Evacuation'].sort())
})

test('COVERAGE (as shipped, with the curated table): the curated table covers what the text does not', () => {
  const { kinds, none } = coverage()
  assert.deepEqual(kinds, { list: 73, perRank: 3, rankText: 1, granted: 34, override: 6 })
  assert.deepEqual(none, NOT_STATED)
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
})

test('"by N" reads the label from before the list, with + for increases and - for reduces', () => {
  const alch = potency('Alchemy Mastery').effects[0]
  assert.equal(effectTextAt(alch, 2), '-25% chance of failing Alchemy recipes')
  const breath = potency('Circular Breathing').effects[0]
  assert.equal(effectTextAt(breath, 3), '+3 endurance regeneration')
  assert.deepEqual(values('Rapid Feign'), ['1 sec', '3 sec', '5 sec'])
})

test('per-rank linear values multiply by the rank', () => {
  assert.deepEqual(values('Mental Clarity'), ['1', '2', '3', '4', '5', '6', '7', '8'])
  assert.deepEqual(values('Persistent Casting'), ['11%', '22%', '33%', '44%', '55%', '66%'])
  assert.equal(potency('Persistent Casting').effects[0].label, 'chance to regain your concentration')
  const hunter = values("Hunter's Attack Power")
  assert.equal(hunter.length, 26)
  assert.equal(hunter[25], '104')
})

test('percent on every token, decimals and spaced slashes', () => {
  assert.deepEqual(values('Double Riposte'), ['5%', '10%', '15%', null, null, '30%'])
  const slay = potency('Slay Undead')
  assert.deepEqual(slay.effects[0].values, ['2.25%', '2.35%', '2.4%'])
  assert.deepEqual(slay.effects[1].values, ['445%', '850%', '1250%'])
  assert.equal(slay.effects[1].label, 'damage against undead and vampiric targets')
})

test('a "?" is UNKNOWN (null), never 0', () => {
  assert.deepEqual(values('Turn Summoned'), ['400', '800', null])
  assert.deepEqual(values('Unbound Companion'), ['2%', '4%', null, '8%'])
  const fx = potency('Unbound Companion').effects[0]
  assert.equal(effectValueAt(fx, 3), 'unknown')
})

test('word lists count as numbers', () => {
  const p = potency('Symphonic Aura')
  assert.deepEqual(p.effects[0].values, ['1', '2', '3', '4', '5', '6'])
  assert.equal(effectTextAt(p.effects[0], 3), '3 Bard songs to auto pulse')
})

test('"Rank 1: … Rank 2: …" sections give each rank its own text', () => {
  const p = potency("Conjurer's Efficiency")
  assert.equal(p.kind, 'rankText')
  assert.equal(p.effects[0].values.length, 5)
  assert.match(p.effects[0].values[0] ?? '', /^This passive ability prevents components/)
  assert.match(p.effects[0].values[2] ?? '', /by 25%/)
})

test('only lists as long as maxRank count: Steadfast Will ignores 8/8, 7/8 and 6/8', () => {
  const p = potency('Steadfast Will')
  assert.equal(p.effects.length, 1)
  assert.deepEqual(p.effects[0].values, ['15%', '30%', '50%', '60%', '70%', '80%', '90%', '100%'])
})

test('text scoped to some ranks: the list at its own ranks, a lone rank where it names the same thing, the rest unknown', () => {
  assert.deepEqual(values('Combat Agility'), ['2%', '5%', '10%', null, null, null, null, '25%'])
  // "Rank 7: Requires level 51 and increases … by 14 points": the 51 is a level, not a value
  assert.deepEqual(values('Innate Eminence'), ['2', '4', '6', '8', '10', null, '14', null, null, null, null, null, null, null, '30'])
  const blow = potency('Finishing Blow')
  assert.deepEqual(blow.effects.map((e) => e.values[5]), ['600%', '60', '15%'], 'three figures, each matched by its own label')
  // no scope, and three values on a 4-rank AA: the pre-patch ranks, the new one unknown
  assert.deepEqual(values('Blood Rune'), ['5%', '10%', '15%', null])
  // nothing alike in the lone rank's text: unknown, never the nearest number
  const odd = { ...entry('Combat Agility'), description: 'Ranks 1–3: Improves dodge by 1/2/3%. Rank 8: Hits 4 targets for 9 points.' }
  assert.deepEqual(aaPotency(odd, NO_OVERRIDES)?.effects[0].values, ['1%', '2%', '3%', null, null, null, null, null])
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
})

test('REVIEW FIXES: labels that read wrong are read right', () => {
  // "reduces the damage … by increasing the effectiveness of your safe fall skill by 10/20/30%"
  assert.equal(effectTextAt(potency('Acrobatics').effects[0], 1), '+10% effectiveness of your safe fall skill')
  // a reduction past 100% is not shown as "-110%"
  assert.equal(effectTextAt(potency('Innate Metabolism').effects[0], 1), '110% food and drink consumption reduction, as the wiki lists it')
  assert.equal(potency('Unbound Nature').effects[0].label, 'chance that you will land a critical hit with a spell')
  assert.equal(potency('Class Reincarnation: Shaman').effects[0].label, 'mana cost of all beneficial spells that do not contain a heal component')
  assert.equal(effectTextAt(potency('Race Reincarnation: Wood Elf').effects[0], 2), '+20 units range of your spells and ranged attacks')
  assert.equal(potency('Combat Stability').effects[0].label, 'armor class soft cap of your class')
  assert.equal(potency('Slay Undead').effects[0].label, 'chance per melee hit to deal bonus damage')
})

test('plannedRank: only a plan above held, capped at the class cap', () => {
  assert.equal(plannedRank(true, 4, 2, 8), 4)
  assert.equal(plannedRank(true, 2, 2, 8), null)
  assert.equal(plannedRank(true, 1, 2, 8), null)
  assert.equal(plannedRank(true, 8, 2, 7), 7)
  assert.equal(plannedRank(false, 4, 2, 8), null)
})

test('potencyLineText: the words on the row', () => {
  const will = entry('Adamant Will')
  const p = potency('Adamant Will')
  assert.deepEqual(potencyLineText(will, p, 0, null), { held: 'None held. Rank 1: 20% chance to resist charm, 15% chance to resist mesmerization spells', plan: null })
  assert.deepEqual(potencyLineText(will, p, 0, 2), { held: 'None held', plan: 'Rank 2: 40% chance to resist charm, 30% chance to resist mesmerization spells' })
  assert.deepEqual(potencyLineText(will, p, 2, 4), { held: 'Rank 2: 40% chance to resist charm, 30% chance to resist mesmerization spells', plan: 'Rank 4: 80%, 60%' })
  assert.deepEqual(potencyLineText(will, p, 4, null), { held: 'Rank 4: 80% chance to resist charm, 60% chance to resist mesmerization spells', plan: null })
  // a free, auto-granted rank 1 is never "None held"
  const aura = entry('Symphonic Aura')
  const ap = potency('Symphonic Aura')
  assert.deepEqual(potencyLineText(aura, ap, 0, null), { held: 'Rank 1 (free, auto-granted): 1 Bard songs to auto pulse', plan: null })
  assert.deepEqual(potencyLineText(aura, ap, 0, 3), { held: 'Rank 1 (free, auto-granted): 1 Bard songs to auto pulse', plan: 'Rank 3: 3' })
  // free but level-gated (cost 0, no "auto-granted" in the text): not claimed until the log sees it
  const loh = entry('Lay on Hands')
  const lp = aaPotency(loh)
  assert.ok(lp)
  assert.equal(potencyLineText(loh, lp, 0, null).held, 'None held. Rank 1: 5001 heal at level 50 (scales with level)')
})

test('BEYOND THE LISTED RANKS: a held rank past the catalog never reads "unknown"', () => {
  const bane = entry('Banestrike')
  const p = aaPotency(bane)
  assert.ok(p)
  assert.equal(p.ranks, 4)
  assert.equal(potencyLineText(bane, p, 4, null).held, 'Rank 4 (beyond the listed ranks): 10% melee damage and ability power')
  // past every known value: the highest known rank, said as such
  assert.equal(potencyLineText(bane, p, 5, null).held, 'Rank 5 (beyond the listed ranks); rank 4, the highest known: 10% melee damage and ability power')
  const will = entry('Adamant Will')
  const wp = potency('Adamant Will')
  assert.equal(potencyLineText(will, wp, 5, null).held, 'Rank 5 (beyond the listed ranks); rank 4, the highest known: 80% chance to resist charm, 60% chance to resist mesmerization spells')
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
  // name, values per rank, what the hover source says, what the note under the table says
  const rows: [string, (string | null)[], RegExp, RegExp][] = [
    ['Turn Summoned', ['400', '800', '1200'], /^From the game's spell files$/, /leaves rank 3 unknown.*5% chance to trigger Infusion of Elemental Light I/],
    ['Lay on Hands', ['5001', '6251', '7501', '8751', '10001', '11251', '12501', '13751', '15001', '16251', null, null], /^From the game's spell files$/, /6251 is rank 2/],
    ['Harm Touch', ['751', '751', '801', '801', '851', '851', '901', '901', '1001', '1001', null, null], /^Best reading of the game's spell files/, /Ranks 9 and 10/],
    ['Quick Evacuation', ['10%', '25%', '50%'], /eqlwiki\.com/, /10% is rank 1 only/],
    ['Unbound Companion', ['2%', '4%', '6%', '8%'], /not yet confirmed in game/, /rank 3 unknown/],
    ['Banestrike', ['2%', '4%', '7%', '10%'], /eqlwiki\.com/, /Rank 4 \(10%\)/]
  ]
  for (const [name, vals, source, note] of rows) {
    const p = aaPotency(entry(name))
    assert.ok(p, name)
    assert.equal(p.kind, 'override', `${name} is curated`)
    assert.deepEqual(p.effects[0].values, vals, name)
    assert.match(String(p.source?.text), source, name)
    assert.match(String(p.note), note, name)
  }
  assert.equal(aaPotency(entry('Lay on Hands'))?.effects[0].label, 'heal at level 50 (scales with level)')
  // the AAs research agreed with stay on the parsed wiki values
  for (const name of ['Unbound Fury', 'Double Riposte', 'Jam Fest', 'Mental Clarity', 'Symphonic Aura']) assert.notEqual(aaPotency(entry(name))?.kind, 'override', name)
})

test('override copy carries no em or en dashes', () => {
  for (const [key, o] of Object.entries(AA_POTENCY_OVERRIDES)) {
    const copy = [o.source, o.note ?? '', ...o.effects.map((e) => e.label)].join(' ')
    assert.doesNotMatch(copy, /[–—]/, key)
  }
})

/**
 * THE WORDING SNAPSHOT: every AA's labels and per-rank values as the planner shows them, committed
 * as tests/fixtures/aaPotency.snapshot.json, so a parser or catalog change that rewords a label
 * shows up as a diff to read rather than slipping through. Regenerate after a deliberate change
 * with `EQZ_WRITE_AA_POTENCY=1 npx tsx --test tests/aaPotency.test.mts`, then read the diff.
 */
test('SNAPSHOT: every label and value as shown matches the committed fixture', () => {
  const snap: Record<string, string[]> = {}
  for (const e of CATALOG.entries) {
    const p = aaPotency(e)
    if (p === null) continue
    snap[e.name] = [`${p.kind}${p.source ? ` | ${p.source.text}` : ''}`, ...p.effects.map((fx) => `${fx.lead}{} ${fx.label} :: ${fx.values.map((v) => v ?? '?').join(' / ')}`)]
  }
  const file = join(import.meta.dirname, 'fixtures', 'aaPotency.snapshot.json')
  if (process.env.EQZ_WRITE_AA_POTENCY === '1') writeFileSync(file, `${JSON.stringify(snap, null, 2)}\n`)
  assert.deepEqual(snap, JSON.parse(readFileSync(file, 'utf8')) as unknown)
})

test('deterministic: two runs over the catalog are identical', () => {
  const a = JSON.stringify(CATALOG.entries.map((e) => aaPotency(e)))
  const b = JSON.stringify(CATALOG.entries.map((e) => aaPotency(e)))
  assert.equal(a, b)
})
