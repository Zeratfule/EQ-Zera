// THE KUNARK CLIENT-FILE SUPPLEMENT (Rulers of Kunark prep, 2026-12-03, owner ruling).
//
// The wiki has no page for any melee or hybrid level 51-60 discipline, so those rows (and the two
// spells new in the 2026-12-01 patch) are read off the PLAYER'S OWN `spells_us.txt` at runtime
// (`src/main/resist/clientSpellEntries.ts`), merged onto the wiki catalog
// (`src/main/data/clientSpellMerge.ts`) and withheld until Kunark's launch. Nothing derived from
// Daybreak's file is committed; these tests run on INVENTED rows (tests/clientSpellRowsFixture.mts).
//
//   1. THE ROWS: what one client row becomes, labelled, with no invented prose.
//   2. THE GUARD: a layout this build does not recognise yields nothing.
//   3. THE MERGE: the wiki wins on presence, overrides state what they replace, renames apply only
//      where the catalog has the old name, and a second merge is a no-op.
//   4. THE GATE: nothing before Kunark's launch day, everything from it.
//   5. THE SURFACES: Leveling rows and the spell card, with and without the supplement.
//   6. THE COMMITTED CATALOG carries none of it.
//
// Run: `npm test`.

import test from 'node:test'
import assert from 'node:assert/strict'
import spellsJson from '../src/main/data/spells.json'
import { clientSupplementFor } from '../src/main/resist/clientSpellEntries.ts'
import {
  clientRowFor,
  gateClientSupplement,
  mergeClientSpells,
  withClientOverrides,
  type ClientSupplement
} from '../src/main/data/clientSpellMerge.ts'
import { loadSpellDb } from '../src/main/data/spellDb.ts'
import { buildSpellDetail } from '../src/main/data/spellDetail.ts'
import { buildLevelUnlocks, resetLevelUnlocksCache } from '../src/main/data/levelUnlocks.ts'
import { unlocksAtLevel, type ComboClasses } from '../src/shared/levelUnlocks.ts'
import { spellSourceLabel, spellStatRows } from '../src/shared/spellDetail.ts'
import { parseSpellClasses } from '../src/shared/spellLevels.ts'
import type { ClassAbbr } from '../src/shared/classCombo.ts'
import type { SpellDbFile, SpellEntry } from '../src/shared/types.ts'
import { syntheticRow191, syntheticSpellsUs } from './clientSpellRowsFixture.mts'
import { searchUnlockSpells } from '../src/shared/unlockSearch.ts'
import { searchBestSpells } from '../src/shared/bestSpellsSearch.ts'
import { defaultSort } from '../src/shared/bestSpells.ts'
import { tokenizeSpellQuery } from '../src/shared/spellSearch.ts'

const SUPPLEMENT: ClientSupplement = clientSupplementFor(syntheticSpellsUs())
const row = (name: string): SpellEntry | undefined => SUPPLEMENT.spells.find((s) => s.name === name)
const combo = (...resolved: ClassAbbr[]): ComboClasses => ({ resolved, candidates: [], ambiguous: false })
const wikiRow = (name: string, extra: Partial<SpellEntry> = {}): SpellEntry => ({ name, durationMs: null, illusion: false, ...extra })
const BEFORE = new Date(2026, 11, 7, 23, 59).getTime()
const LAUNCH_DAY = new Date(2026, 11, 8, 0, 1).getTime()

// ---------------------------------------------------------------------------------------------
// 1 - THE ROWS
// ---------------------------------------------------------------------------------------------

test('only the listed ids become rows, each labelled as the game file', () => {
  assert.deepEqual(
    SUPPLEMENT.spells.map((s) => s.name),
    ['Bellow', 'Bloodbound', 'Evasive Discipline', 'Holyforge Discipline', 'Resistant Discipline', 'Stonestance Discipline', 'Vigor Convert']
  )
  for (const s of SUPPLEMENT.spells) {
    assert.equal(s.source, 'client', s.name)
    assert.equal(typeof s.clientSpellId, 'number', s.name)
    assert.equal(s.msgCastOnYou, undefined, s.name)
    assert.equal(s.msgCastOnOther, undefined, s.name)
    assert.equal(s.msgWearsOff, undefined, s.name)
    assert.equal(s.illusion, false, s.name)
  }
})

test('a discipline row states the file\'s class levels, numbers and decoded effects', () => {
  const evasive = row('Evasive Discipline') ?? wikiRow('missing')
  assert.equal(evasive.kind, 'discipline')
  assert.equal(evasive.classes, '* Warrior - Level 52')
  assert.equal(evasive.recastMs, 600000)
  assert.equal(evasive.castTimeMs, 0)
  assert.equal(evasive.targetType, 'Self')
  assert.equal(evasive.spellType, 'Beneficial')
  assert.equal(evasive.durationText, '2 minutes')
  assert.equal(evasive.durationMs, 120000)
  assert.deepEqual(evasive.effects, ['Increase chance to avoid melee by 40%'])
  assert.equal('endurance' in evasive, false)
})

test('a combat ability states its endurance and polarity; shared disciplines every class', () => {
  const bellow = row('Bellow') ?? wikiRow('missing')
  assert.equal(bellow.endurance, 150)
  assert.equal(bellow.targetType, 'Single')
  assert.equal(bellow.spellType, 'Detrimental')
  assert.equal(bellow.durationText, '30 seconds')
  assert.deepEqual(row('Stonestance Discipline')?.effects, ['Decrease melee damage taken by 70%'])
  assert.deepEqual(row('Holyforge Discipline')?.effects, ['Increase critical hit chance (all skills) by 150%'])
  assert.deepEqual(
    parseSpellClasses(row('Resistant Discipline')?.classes).map((p) => `${p.cls} ${String(p.level)}`),
    ['MNK 30', 'PAL 51', 'WAR 30']
  )
})

test('the two patch spells: no class scribes them, their new effects decode', () => {
  const bloodbound = row('Bloodbound')
  assert.equal(bloodbound?.kind, undefined)
  assert.equal(bloodbound?.classes, undefined)
  assert.equal(bloodbound?.durationText, '10 minutes')
  assert.deepEqual(bloodbound?.effects, ['Lifetaps deal 120% of normal damage; other healing you receive is reduced to 20%'])
  const vigor = row('Vigor Convert')
  assert.equal(vigor?.castTimeMs, 2000)
  assert.deepEqual(vigor?.effects, ['Convert 150 mana into 75 endurance'])
})

test('the overrides read their new values off the player\'s rows, never off this repo', () => {
  assert.deepEqual(SUPPLEMENT.overrides, [
    { spell: 'Manifest Elements', field: 'castTimeMs', from: 0, to: 7000 },
    { spell: 'Drain Touch', field: 'targetType', from: 'Single', to: 'Lifetap' },
    { spell: 'Portal to Firiona Vie', field: 'name', from: 'Portal to Firiona Vie', to: "Portal to Tomar's Terrorfields" }
  ])
  // A file still on the old values moves nothing.
  const old = clientSupplementFor(
    syntheticSpellsUs([
      { id: 1936, name: 'Manifest Elements', castMs: 0, slots: '1|33|1|0|100|0' },
      { id: 2287, name: 'Portal to Firiona Vie', slots: '1|83|1|0|100|0' }
    ])
  )
  assert.deepEqual(old.overrides, [])
})

// ---------------------------------------------------------------------------------------------
// 2 - THE GUARD
// ---------------------------------------------------------------------------------------------

test('a layout this build never measured yields the empty supplement', () => {
  const wide = `${syntheticRow191({ id: 4503, name: 'Evasive Discipline', levels: { WAR: 52 }, slots: '1|172|40|0|100|0' })
    .concat(new Array<string>(9).fill('0'))
    .join('^')}\r\n`
  assert.deepEqual(clientSupplementFor(wide), { spells: [], overrides: [] })
  assert.deepEqual(clientSupplementFor(''), { spells: [], overrides: [] })
})

// ---------------------------------------------------------------------------------------------
// 3 - THE MERGE
// ---------------------------------------------------------------------------------------------


test('the wiki wins on presence, and the merge is idempotent', () => {
  const wiki = [wikiRow('Evasive Discipline', { classes: '* Warrior - Level 52' }), wikiRow('Clarity')]
  const once = mergeClientSpells(wiki, SUPPLEMENT)
  assert.ok(once.report.supersededByWiki.includes('Evasive Discipline'))
  const evasive = once.spells.filter((s) => s.name === 'Evasive Discipline')
  assert.equal(evasive.length, 1)
  assert.equal(evasive[0].source, undefined)
  assert.deepEqual(mergeClientSpells(once.spells, SUPPLEMENT).spells, once.spells)
  // …and the input list is never written to.
  assert.equal(wiki.length, 2)
})

test('the Firiona Vie ports are renamed wherever the catalog carries the old name', () => {
  const overrides = [
    { spell: 'Portal to Firiona Vie', field: 'name' as const, from: 'Portal to Firiona Vie', to: "Portal to Tomar's Terrorfields" },
    { spell: 'Journey: Firiona Vie', field: 'name' as const, from: 'Journey: Firiona Vie', to: "Journey: Tomar's Terrorfields" }
  ]
  const { spells, report } = mergeClientSpells([wikiRow('Portal to Firiona Vie'), wikiRow('Journey: Firiona Vie')], { spells: [], overrides })
  assert.deepEqual(spells.map((s) => s.name), ["Portal to Tomar's Terrorfields", "Journey: Tomar's Terrorfields"])
  assert.equal(report.overridesApplied.length, 2)
  const again = mergeClientSpells(spells, { spells: [], overrides })
  assert.equal(again.report.overridesSatisfied.length, 2)
  // A catalog without them (today's) reports them absent and changes nothing.
  assert.equal(mergeClientSpells([wikiRow('Clarity')], { spells: [], overrides }).report.overridesAbsent.length, 2)
})

test('an override that finds a third value reports stale and writes nothing', () => {
  const wiki = [wikiRow('Manifest Elements', { castTimeMs: 5000 }), wikiRow('Drain Touch', { targetType: 'Single' })]
  const { spells, report } = mergeClientSpells(wiki, SUPPLEMENT)
  assert.deepEqual(report.overridesStale.map((s) => s.spell), ['Manifest Elements'])
  assert.equal(spells[0].castTimeMs, 5000)
  assert.equal(spells[1].targetType, 'Lifetap')
})

test('a discipline states no mana: it is paid in endurance', () => {
  for (const name of ['Evasive Discipline', 'Bellow', 'Stonestance Discipline']) {
    assert.equal('mana' in (row(name) ?? {}), false, name)
  }
})

test('a renamed spell\'s card is found under the NEW name, from the wiki row it renamed', () => {
  const rename: ClientSupplement = {
    spells: [],
    overrides: [{ spell: 'Clarity', field: 'name', from: 'Clarity', to: 'Clarity Renamed' }]
  }
  const card = buildSpellDetail(loadSpellDb(), 'Clarity Renamed', [], { supplement: rename })
  assert.equal(card.found, true)
  assert.equal(card.name, 'Clarity Renamed')
  assert.equal(card.source, undefined)
})

test('search: the Leveling search lists a client discipline AS a discipline; the readout skips it', () => {
  try {
    const data = buildLevelUnlocks(null, SUPPLEMENT)
    const found = searchUnlockSpells(data.spells, tokenizeSpellQuery('evasive'), { classes: ['WAR'], currentLevel: 52 })
    const evasive = found.rows.find((r) => r.name === 'Evasive Discipline')
    assert.equal(evasive?.kind, 'disc')
    assert.equal(evasive?.spell?.source, 'client')
    const readout = searchBestSpells(data, tokenizeSpellQuery('evasive'), {
      classes: ['WAR'],
      level: 52,
      tab: 'dd',
      sort: defaultSort('dd')
    })
    assert.equal(readout.rows.length, 0)
    assert.equal(readout.elsewhere, 0)
  } finally {
    resetLevelUnlocksCache()
  }
})

test('the card helpers: a client row by name, a wiki row with its overrides', () => {
  assert.equal(clientRowFor(SUPPLEMENT, 'evasive discipline')?.source, 'client')
  assert.equal(clientRowFor(SUPPLEMENT, 'Clarity'), undefined)
  assert.equal(withClientOverrides(wikiRow('Manifest Elements', { castTimeMs: 0 }), SUPPLEMENT).castTimeMs, 7000)
})

// ---------------------------------------------------------------------------------------------
// 4 - THE GATE
// ---------------------------------------------------------------------------------------------

test('the supplement is withheld before Kunark\'s launch day and served from it', () => {
  assert.equal(gateClientSupplement(SUPPLEMENT, BEFORE), null)
  assert.equal(gateClientSupplement(SUPPLEMENT, LAUNCH_DAY), SUPPLEMENT)
  assert.equal(gateClientSupplement(null, LAUNCH_DAY), null)
})

// ---------------------------------------------------------------------------------------------
// 5 - THE SURFACES
// ---------------------------------------------------------------------------------------------

test('Leveling: a client discipline is a labelled disc row, never a spell to buy', () => {
  try {
    const data = buildLevelUnlocks(null, SUPPLEMENT)
    const at52 = unlocksAtLevel(data, combo('WAR'), 52)
    assert.equal(at52.spells.length, 0)
    const evasive = at52.skills.find((r) => r.name === 'Evasive Discipline')
    assert.equal(evasive?.kind, 'disc')
    assert.equal(evasive?.spell?.source, 'client')
    assert.equal(evasive?.spell?.kind, 'discipline')
    assert.ok(at52.skills.some((r) => r.name === 'Bellow' && r.spell?.endurance === 150))
    const pal55 = unlocksAtLevel(data, combo('PAL'), 55)
    assert.ok(pal55.skills.some((r) => r.name === 'Holyforge Discipline' && r.spell?.source === 'client'))
    // The class page wins on presence: one monk row, its dispute kept, the card attached.
    const mnk = unlocksAtLevel(data, combo('MNK'), 51).skills.filter((r) => r.name === 'Stonestance Discipline')
    assert.equal(mnk.length, 1)
    assert.ok(mnk[0].dispute)
    assert.equal(mnk[0].spell?.source, 'client')
    // Without the supplement (before launch, or no file), none of it is there.
    const plain = buildLevelUnlocks(null, null)
    assert.equal(plain.spells.some((s) => s.source === 'client'), false)
    assert.equal(unlocksAtLevel(plain, combo('WAR'), 52).skills.some((r) => r.name === 'Evasive Discipline'), false)
  } finally {
    resetLevelUnlocksCache()
  }
})

test('the spell card: labelled with the supplement, not found without it', () => {
  const db = loadSpellDb()
  const evasive = buildSpellDetail(db, 'Evasive Discipline', [], { supplement: SUPPLEMENT })
  assert.equal(evasive.found, true)
  assert.equal(evasive.source, 'client')
  assert.equal(spellSourceLabel(evasive), 'discipline, from game file')
  assert.ok(spellStatRows(buildSpellDetail(db, 'Bellow', [], { supplement: SUPPLEMENT })).some((r) => r.id === 'endurance' && r.value === '150'))
  assert.equal(spellSourceLabel(buildSpellDetail(db, 'Bloodbound', [], { supplement: SUPPLEMENT })), 'from game file')
  assert.equal(buildSpellDetail(db, 'Evasive Discipline').found, false)
  // Manifest Elements: the wiki states a cast time of its own since December 2026, and the wiki wins.
  const me = buildSpellDetail(db, 'Manifest Elements', [], { supplement: SUPPLEMENT })
  assert.equal(me.castTimeMs, 8000)
  assert.equal(me.source, undefined)
  assert.equal(buildSpellDetail(db, 'Manifest Elements').castTimeMs, 8000)
  // A wiki record says nothing about its source.
  const clarity = buildSpellDetail(db, 'Clarity', [], { supplement: SUPPLEMENT })
  assert.equal('source' in clarity, false)
  assert.equal(spellSourceLabel(clarity), null)
})

// ---------------------------------------------------------------------------------------------
// 6 - THE COMMITTED CATALOG
// ---------------------------------------------------------------------------------------------

test('the committed catalog carries nothing read from a client file', () => {
  const spells = (spellsJson as SpellDbFile).spells
  assert.equal(spells.some((s) => s.source !== undefined || s.clientSpellId !== undefined || s.kind !== undefined), false)
  assert.equal(spells.some((s) => s.name === 'Evasive Discipline'), false)
})
