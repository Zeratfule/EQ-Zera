// ITEM EFFECT TOOLTIPS (owner, 2026-12-01): every effect line on an item explains what it does.
// `src/shared/itemEffectInfo.ts` decides which spell page stands behind the line and which facts
// the line itself states; this file pins both over named rows and over the whole committed corpus.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import itemsJson from '../src/main/data/items.json'
import spellsJson from '../src/main/data/spells.json'
import {
  effectNameLevel,
  effectSpellCandidates,
  effectSpellName,
  itemEffectFacts,
  knownSpellEffectLines,
  resolveEffectSpell
} from '../src/shared/itemEffectInfo'
import type { ItemEffect } from '../src/shared/itemStats'

interface SpellRow {
  name: string
  effects?: string[]
}
const SPELLS = (spellsJson as unknown as { spells: SpellRow[] }).spells
const BY_NAME = new Map(SPELLS.map((s) => [s.name.trim().toLowerCase(), s]))
const has = (c: string): boolean => BY_NAME.has(c.toLowerCase())

test('the cast-level tail and stray marks come off the spell name', () => {
  assert.equal(effectSpellName('Healing  as Level 30'), 'Healing')
  assert.equal(effectSpellName('Frost Strike  at lvl 5'), 'Frost Strike')
  assert.equal(effectSpellName('Frost Strike  Level 51'), 'Frost Strike')
  assert.equal(effectSpellName('Allure of Death  req. level 20'), 'Allure of Death')
  assert.equal(effectSpellName('Deadly Lifetap  at Level ?'), 'Deadly Lifetap')
  assert.equal(effectSpellName('Whirl Bolt  -'), 'Whirl Bolt')
  assert.equal(effectSpellName('Lightning_Call'), 'Lightning Call')
  assert.equal(effectSpellName("Oathbreaker's Curse"), "Oathbreaker's Curse")
})

test('a level the name states is read as cast level or requirement, never both', () => {
  assert.deepEqual(effectNameLevel('Healing  as Level 30'), { level: 30, kind: 'cast' })
  assert.deepEqual(effectNameLevel('Allure of Death  req. level 20'), { level: 20, kind: 'req' })
  assert.equal(effectNameLevel('Deadly Lifetap  at Level ?'), undefined)
  assert.equal(effectNameLevel('Brass Resonance 9'), undefined)
})

test('candidates are literal first and try both Illusion spellings', () => {
  assert.deepEqual(effectSpellCandidates('Healing  as Level 30'), ['Healing  as Level 30', 'Healing'])
  assert.deepEqual(effectSpellCandidates('Illusion Troll'), ['Illusion Troll', 'Illusion: Troll'])
  assert.deepEqual(effectSpellCandidates('Haste'), ['Haste'])
})

test("Torrid Corruptor's combat effect resolves to its spell page", () => {
  assert.equal(resolveEffectSpell("Oathbreaker's Curse", has), "Oathbreaker's Curse")
  // The page exists but its effect list is the wiki's placeholder: no description is known.
  assert.deepEqual(knownSpellEffectLines(BY_NAME.get("oathbreaker's curse")?.effects), [])
  // Its worn effect has had a page since 2026-12, with no effect list on it yet.
  assert.equal(resolveEffectSpell('Unrighteous Bash', has), 'Unrighteous Bash')
  assert.deepEqual(knownSpellEffectLines(BY_NAME.get('unrighteous bash')?.effects), [])
  // A worn effect no spell page carries resolves to nothing - the UI says so instead of guessing.
  assert.equal(resolveEffectSpell('Unwritten Bash', has), undefined)
})

test('the line states its socket, level, timing and proc rate - each only when written', () => {
  const combat: ItemEffect = { kind: 'combat', name: "Oathbreaker's Curse", detail: 'Combat Req Level 45', reqLevel: 45 }
  assert.deepEqual(itemEffectFacts(combat), ['Can fire on its own when you hit with this weapon.', 'Requires level 45'])
  const click: ItemEffect = { kind: 'click', name: 'Gate  as Level 10', detail: 'Must Equip, Casting Time: 1.5, Cooldown: 120 seconds' }
  assert.deepEqual(itemEffectFacts(click), [
    'Cast it by right-clicking the item.',
    'Must be equipped to click.',
    'Casts at level 10',
    'Casting time: 1.5s',
    'Cooldown: 120s'
  ])
  const rate: ItemEffect = { kind: 'combat', name: "Winter's Roar", detail: 'Combat, Rate +64%' }
  assert.deepEqual(itemEffectFacts(rate), ['Can fire on its own when you hit with this weapon.', 'Proc rate +64%'])
  const worn: ItemEffect = { kind: 'effect', name: 'Unrighteous Bash', detail: 'Worn' }
  assert.deepEqual(itemEffectFacts(worn), ['Always active while the item is equipped.'])
  const bare: ItemEffect = { kind: 'effect', name: 'Brass Resonance 9' }
  assert.deepEqual(itemEffectFacts(bare), [])
})

test('no fact string carries an em dash (copy rule)', () => {
  const items = (itemsJson as unknown as { items: Record<string, { stats?: { effects?: ItemEffect[] } }> }).items
  for (const it of Object.values(items)) {
    for (const e of it.stats?.effects ?? []) for (const f of itemEffectFacts(e)) assert.ok(!/[–—]/.test(f), f)
  }
})

// Measured 2026-12-01: 1,762 lines, 1,659 exact, 1,690 after the clean-ups (95.9%). Main's own
// lookup adds its rank-key fallback on top, so the live rate is at least this.
test('corpus: the resolver finds a spell page for at least 95% of item effect lines', () => {
  const items = (itemsJson as unknown as { items: Record<string, { stats?: { effects?: ItemEffect[] } }> }).items
  let total = 0
  let exact = 0
  let resolved = 0
  let described = 0
  for (const it of Object.values(items)) {
    for (const e of it.stats?.effects ?? []) {
      total++
      if (has(e.name)) exact++
      const hit = resolveEffectSpell(e.name, has)
      if (hit === undefined) continue
      resolved++
      if (knownSpellEffectLines(BY_NAME.get(hit.toLowerCase())?.effects).length > 0) described++
    }
  }
  console.log(`item effect lines: ${total}; exact ${exact}; resolved ${resolved}; with effect text ${described}`)
  assert.ok(resolved > exact, 'the clean-ups must add matches over the exact join')
  assert.ok(resolved / total >= 0.95, `resolved ${resolved}/${total}`)
})
