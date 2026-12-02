// JOS-391 — THE SHIPPED SPELL-LINE DATA, and the four artefacts the generator had to repair.
//
// THE CLAIM UNDER TEST: `replaces X (Class)` on a Leveling row is a lookup into committed research
// rather than a guess, and the lookup never names a spell EQ Legends does not have, never says a
// spell replaces ITSELF, and never calls two travel destinations an upgrade.
//
// R1/R2 walk two classes' ladders by hand — the cleric heal line the ticket's own example uses and
// the druid Skin line, which is the one the research flagged most duplicates in. R3 is the
// same-level rule, R4 the non-ladder refusal, R5 the four repairs asserted against the RAW research
// files, so a regenerated file that reintroduces one fails here rather than on screen.
//
// Run: `npm test`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { CLASS_ABBRS, type ClassAbbr } from '../src/shared/classCombo.ts'
import { classAbbrForDisplayName } from '../src/shared/spellLevels.ts'
import {
  linesForClass,
  replacedBy,
  spellLinesGeneratedAt
} from '../src/main/data/spellLineLookup.ts'
import { isPetLadder, isRecourseName, petLadderOutsiders, sideEffectMembers } from '../src/main/data/spellLineRungs.ts'
import type { SpellEntry } from '../src/shared/types.ts'

const RESEARCH = 'docs/research/spell-lines'

test('R1 the cleric heal ladder walks in both directions', () => {
  // Minor Healing -> Light Healing -> Healing -> Greater Healing -> Superior Healing -> …
  const minor = replacedBy('Minor Healing', 'CLR')
  assert.equal(minor.replaces, null, 'the first rung replaces nothing')
  assert.equal(minor.replacedBy, 'Light Healing')
  assert.match(String(minor.line), /heal/i)

  const healing = replacedBy('Healing', 'CLR')
  assert.equal(healing.replaces, 'Light Healing')
  assert.equal(healing.replacedBy, 'Greater Healing')

  // The Heroism/Courage line, the family the ticket names.
  assert.equal(replacedBy('Center', 'CLR').replaces, 'Courage')
  assert.equal(replacedBy('Valor', 'CLR').replaces, 'Bravery')
})

test('R2 a different class is a different ladder, and an unknown spell says so', () => {
  // The two heal ladders share their low rungs and diverge above them, which is exactly why the
  // lookup takes a class: `Greater Healing` is followed by Superior Healing for a cleric and by
  // Spirit Salve for a shaman.
  assert.equal(replacedBy('Greater Healing', 'CLR').replacedBy, 'Superior Healing')
  assert.equal(replacedBy('Greater Healing', 'SHM').replacedBy, 'Spirit Salve')

  // A cleric spell asked about as a wizard is not in a wizard line.
  assert.deepEqual(replacedBy('Minor Healing', 'WIZ'), { replaces: null, replacedBy: null, line: null })
  // Nor is something no line carries.
  assert.deepEqual(replacedBy('Not A Spell At All', 'CLR'), { replaces: null, replacedBy: null, line: null })
  // Case and spacing do not matter.
  assert.equal(replacedBy('  minor   healing ', 'CLR').replacedBy, 'Light Healing')
})

test('R3 two members at the SAME level never replace one another', () => {
  // Heroism@52 and its group twin Heroic Bond@52 both sit at 52; Heroic Bond replaces Resolution
  // (42), the rung below, and NOT the spell beside it.
  const bond = replacedBy('Heroic Bond', 'CLR')
  assert.notEqual(bond.replaces, 'Heroism', 'a group twin is not an upgrade over its single form')
  assert.equal(bond.replaces, 'Resolution')

  // And the rule is structural, not a special case: no answer anywhere may name a member at the
  // same level as the spell asked about.
  for (const cls of CLASS_ABBRS) for (const line of linesForClass(cls)) checkNeighbours(cls, line)
})

/** Every member of one line: whatever it names must sit strictly above or strictly below it. */
function checkNeighbours(cls: ClassAbbr, line: { name: string; members: { name: string; level: number }[] }): void {
  const at = (name: string): number | undefined => line.members.find((x) => x.name === name)?.level
  for (const m of line.members) {
    const place = replacedBy(m.name, cls)
    if (place.line !== line.name) continue
    if (place.replaces !== null) {
      assert.ok((at(place.replaces) ?? -1) < m.level, `${cls} ${m.name} replaces ${place.replaces}`)
    }
    if (place.replacedBy !== null) {
      assert.ok((at(place.replacedBy) ?? 99) > m.level, `${cls} ${m.name} is replaced by ${place.replacedBy}`)
    }
  }
}

test('R4 a destination set names its line and refuses to name a replacement', () => {
  // The druid Ring line is 20 teleport destinations filed as one line.
  const ring = replacedBy('Ring of Butcher', 'DRU')
  assert.notEqual(ring.line, null, 'the spell IS in that line')
  assert.equal(ring.replaces, null, 'but a place does not replace a place')
  assert.equal(ring.replacedBy, null)

  // The thirteen Imbue Gem spells, all at level 29, are the same shape.
  assert.equal(replacedBy('Imbue Emerald', 'CLR').replaces, null)
  // A wizard Gate is a destination; the wizard's nuke ladder is not.
  assert.equal(replacedBy('Tox Gate', 'WIZ').replaces, null)
  assert.notEqual(replacedBy('Shock of Lightning', 'WIZ').replacedBy, null)
})

interface RawLine {
  id: string
  members?: { name: string; level: number; inDb?: boolean }[]
}

/** Repairs 1-3 for ONE research line, against the shipped line of the same id. Returns tallies. */
function checkRepairs(cls: ClassAbbr, raw: RawLine, shipped: Map<string, { members: { name: string; level: number }[] }>): { dropped: number; deduped: number } {
  const members = raw.members ?? []
  const out = shipped.get(raw.id)
  if (!out) {
    // A line whose every member is absent from Legends ships as no line at all — the three rogue
    // combat-venom lines, five members between them.
    for (const m of members) {
      assert.equal(m.inDb, false, `${cls} ${raw.id} was dropped, so every member must be off-Legends`)
    }
    return { dropped: members.length, deduped: 0 }
  }
  const names = new Set(out.members.map((m) => m.name.toLowerCase()))
  const offLegends = members.filter((m) => m.inDb === false)
  // 3. nothing EQ Legends does not have
  for (const m of offLegends) assert.ok(!names.has(m.name.toLowerCase()), `${cls} ${raw.id}: ${m.name}`)
  // 2. no twin survived
  assert.equal(names.size, out.members.length, `${cls} ${raw.id} carries no duplicate name`)
  // 1. ascending by level
  for (let i = 1; i < out.members.length; i++) {
    assert.ok(out.members[i].level >= out.members[i - 1].level, `${cls} ${raw.id} is level-ordered`)
  }
  return { dropped: offLegends.length, deduped: members.length - offLegends.length - out.members.length }
}

test('R5 the four repairs hold against the raw research files', () => {
  const files = readdirSync(RESEARCH).filter((f) => f.startsWith('lines-') && f !== 'lines-merged.json')
  assert.equal(files.length, 13, 'thirteen spell-casting classes')
  let droppedNotInDb = 0
  let dedupedTwins = 0
  for (const name of files) {
    const raw = JSON.parse(readFileSync(join(RESEARCH, name), 'utf8')) as { class?: string; lines?: RawLine[] }
    const cls = classAbbrForDisplayName(String(raw.class)) as ClassAbbr
    assert.ok(cls, `${name} names a class the /who table knows`)
    const shipped = new Map(linesForClass(cls).map((l) => [l.id, l]))
    for (const line of raw.lines ?? []) {
      const tally = checkRepairs(cls, line, shipped)
      droppedNotInDb += tally.dropped
      dedupedTwins += tally.deduped
    }
  }
  assert.equal(droppedNotInDb, 13, 'the eleven rogue poisons and two wizard familiars')
  assert.ok(dedupedTwins >= 20, `${String(dedupedTwins)} duplicate members folded`)
})

/** The raw scraped catalog, first row per name - the same lookup the generator's repair 5 reads. */
function rawCatalog(): (name: string) => SpellEntry | undefined {
  const file = JSON.parse(readFileSync('src/main/data/spells.json', 'utf8')) as { spells: SpellEntry[] }
  const by = new Map<string, SpellEntry>()
  for (const s of file.spells) {
    const k = s.name.trim().toLowerCase()
    if (!by.has(k)) by.set(k, s)
  }
  return (name) => by.get(name.trim().toLowerCase())
}

test('R7 a utility filed in a pet ladder is not a rung (Summon Companion, v1.31.0 report)', () => {
  // The report: the level 40 SHM row said Summon Companion "replaces Vigilant Spirit". It is Call
  // Pet - it teleports the pet you have - so it replaces nothing and nothing replaces it.
  assert.deepEqual(replacedBy('Summon Companion', 'SHM'), { replaces: null, replacedBy: null, line: null })
  // The wolf ladder now steps straight from Vigilant Spirit to Guardian Spirit.
  assert.equal(replacedBy('Vigilant Spirit', 'SHM').replacedBy, 'Guardian Spirit')
  assert.equal(replacedBy('Guardian Spirit', 'SHM').replaces, 'Vigilant Spirit')
  assert.equal(replacedBy('Spirit of the Howler', 'SHM').replaces, 'Frenzied Spirit')
  // No other class files it in a line either.
  for (const cls of CLASS_ABBRS) assert.equal(replacedBy('Summon Companion', cls).line, null, cls)
})

test('R8 every shipped pet ladder holds only pet summons, and genuine ladders are untouched', () => {
  const lookup = rawCatalog()
  let petLadders = 0
  for (const cls of CLASS_ABBRS) {
    for (const line of linesForClass(cls)) {
      const names = line.members.map((m) => m.name)
      if (!isPetLadder(names, lookup)) continue
      petLadders++
      assert.deepEqual(petLadderOutsiders(names, lookup), [], `${cls} ${line.id} carries a non-summon`)
    }
  }
  // The pet classes' summon lines are all still there: a rule that dissolved them would pass above.
  assert.ok(petLadders >= 10, `${String(petLadders)} pet ladders`)
  assert.equal(replacedBy('Frenzied Spirit', 'SHM').replaces, 'Guardian Spirit')
  assert.notEqual(replacedBy('Emissary of Thule', 'NEC').line, null, 'the spectre-pet head still counts')
  // A line that is mostly NOT pets is not a pet ladder: the cleric hammer line keeps its hammer pet.
  assert.equal(replacedBy('Unswerving Hammer', 'CLR').replaces, 'Hammer of Requital')
})

test('R9 the outsider rule in isolation', () => {
  const row = (name: string, effects: string[]): SpellEntry => ({ name, effects }) as unknown as SpellEntry
  const cat = new Map<string, SpellEntry>([
    ['a', row('A', ['Summon Pet: Level 10 Wolf'])],
    ['b', row('B', ['Summon Pet: Level 20 Wolf'])],
    ['call', row('Call', ['Call Pet'])],
    ['item', row('Item', ['Summon Item: Summoned: Thing'])]
  ])
  const lookup = (n: string): SpellEntry | undefined => cat.get(n.toLowerCase())
  assert.deepEqual(petLadderOutsiders(['A', 'Call', 'B'], lookup), ['Call'])
  // An unresolvable member is kept: the rule removes only what it can see is wrong.
  assert.deepEqual(petLadderOutsiders(['A', 'Unknown', 'B'], lookup), [])
  // Not a majority of pets: not a pet ladder, nothing removed.
  assert.equal(isPetLadder(['Item', 'Call', 'A'], lookup), false)
  assert.deepEqual(petLadderOutsiders(['Item', 'Call', 'A'], lookup), [])
})

test('R10 a proc payload or a recourse is never a rung', () => {
  // The ranger Call line filed the proc hits beside the buffs: Call of Fire read "replaces Call of
  // Sky Strike". The buffs are the ladder; the hits are not in it.
  assert.equal(replacedBy('Call of Fire', 'RNG').replaces, 'Call of Sky')
  assert.equal(replacedBy('Call of Sky', 'RNG').replacedBy, 'Call of Fire')
  assert.equal(replacedBy('Call of Sky Strike', 'RNG').line, null)
  assert.equal(replacedBy('Call of Fire Strike', 'RNG').line, null)
  // The shadow knight ATK-debuff line filed a caster-side recourse as its top rung.
  assert.equal(replacedBy('siphon strength recourse', 'SHD').line, null)
  assert.equal(replacedBy('Shroud of Hate', 'SHD').replacedBy, null)
  assert.equal(replacedBy('Shroud of Hate', 'SHD').replaces, 'Scream of Hate')

  // And no shipped line still carries one.
  const lookup = rawCatalog()
  for (const cls of CLASS_ABBRS) {
    for (const line of linesForClass(cls)) {
      const names = line.members.map((m) => m.name)
      assert.deepEqual(sideEffectMembers(names, lookup), [], `${cls} ${line.id} carries a side-effect spell`)
    }
  }
})

test('R11 the side-effect rule in isolation', () => {
  const row = (name: string, effects: string[], castTimeMs?: number): SpellEntry =>
    ({ name, effects, castTimeMs }) as unknown as SpellEntry
  const cat = new Map<string, SpellEntry>([
    ['buff', row('Buff', ['Add Melee Proc:'], 3500)],
    ['buff strike', row('Buff Strike', ['Decrease Hitpoints by 35'])],
    ['named', row('Named', ['Add Proc: Named Hit [x]'], 3500)],
    ['named hit', row('Named Hit', ['Decrease Hitpoints by 65'])],
    ['nuke strike', row('Nuke Strike', ['Decrease Hitpoints by 500'], 3000)],
    ['malaria', row('Malaria', ['Decrease Hitpoints by 24 per tick'])]
  ])
  const lookup = (n: string): SpellEntry | undefined => cat.get(n.toLowerCase())
  // A blank proc target is the buff's own name plus Strike; a named one is read as written.
  assert.deepEqual(sideEffectMembers(['Buff', 'Buff Strike', 'Named', 'Named Hit'], lookup), ['Buff Strike', 'Named Hit'])
  // A real cast spell (it has a cast time) is never a payload, even when the names line up.
  assert.deepEqual(sideEffectMembers(['Nuke', 'Nuke Strike'], lookup), [])
  // A missing cast time alone is a scrape gap, not a proc: nothing in the line adds Malaria.
  assert.deepEqual(sideEffectMembers(['Malaria'], lookup), [])
  // A recourse is a recourse by name, resolvable or not.
  assert.ok(isRecourseName('siphon strength recourse'))
  assert.ok(!isRecourseName('Recourse of Light'))
  assert.deepEqual(sideEffectMembers(['Despair', 'Unknown Recourse'], lookup), ['Unknown Recourse'])
})

test('R6 the shipped file covers the thirteen spell-casting classes and nothing else', () => {
  assert.equal(spellLinesGeneratedAt(), '2026-08-13')
  const withLines = CLASS_ABBRS.filter((c) => linesForClass(c).length > 0)
  assert.equal(withLines.length, 13)
  // BER/MNK/WAR have no spells on Legends, so no lines — the same floor levelUnlocks.ts states.
  for (const c of ['BER', 'MNK', 'WAR'] as const) assert.equal(linesForClass(c).length, 0)
  // Every member is a plain name and a plausible level.
  for (const cls of withLines) {
    for (const line of linesForClass(cls)) {
      assert.ok(line.members.length > 0, `${cls} ${line.id} is not empty`)
      for (const m of line.members) {
        assert.ok(m.name.length > 0 && m.level >= 1 && m.level <= 70, `${cls} ${m.name}@${String(m.level)}`)
      }
    }
  }
})
