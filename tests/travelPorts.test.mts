// The Travel tab's class ports (shared/travel/eqlEdges.ts WIZARD_PORTS / DRUID_PORTS and their
// Kunark lists): the hand lists agree with the committed spells.json, and the Kunark ports only
// exist once Kunark is out. The switches use the class's whole list for the era, never the
// player's spellbook.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import spellsJson from '../src/main/data/spells.json'
import { ZONES } from '../src/shared/zones'
import { buildEdges, classPorts, isKunarkZone } from '../src/shared/travel/graph'
import { DRUID_KUNARK_PORTS, DRUID_PORTS, OPEN_IN_EQL, WIZARD_KUNARK_PORTS, WIZARD_PORTS } from '../src/shared/travel/eqlEdges'
import { DEFAULT_TRAVEL_OPTIONS, type TravelOptions } from '../src/shared/travel/options'
import { planRoute } from '../src/shared/travel/route'

const opts = (o: Partial<TravelOptions>): TravelOptions => ({ ...DEFAULT_TRAVEL_OPTIONS, ...o })
/** After Rulers of Kunark (the user's report was mid-December). */
const AFTER = Date.parse('2026-12-13')
/** Local noon before Rulers of Kunark (2026-12-08, a local day). */
const PRE_LAUNCH = new Date(2026, 11, 3, 12).getTime()

interface Spell {
  name: string
  classes?: string
  targetType?: string
  effects?: string[]
}

/** Alter Plane needs reagents (eqlEdges.ts), so its planes are not on the lists. */
const REAGENT_PORTS = /^Alter Plane:/
const SHORT_BY_NAME = new Map<string, string>()
for (const z of ZONES) {
  SHORT_BY_NAME.set(z.short.toLowerCase(), z.short)
  for (const n of [z.name, ...(z.aliases ?? []), ...(z.mobCatalogNames ?? [])]) SHORT_BY_NAME.set(n.toLowerCase().replace(/^the /, ''), z.short)
}
/** Landing zones zones.ts has no row for, each from a later era (Grimling Forest is Luclin). */
const NOT_IN_ZONES = new Set(['grimling forest'])

/** Every zone short a class's self or group port spell lands in, with the spells that do it. */
function portsInSpells(cls: 'Wizard' | 'Druid'): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const mine = (s: Spell): boolean =>
    (s.classes ?? '').includes(`${cls} - Level`) && !REAGENT_PORTS.test(s.name) && /^(Self|Group)/.test(s.targetType ?? '')
  for (const s of (spellsJson as { spells: Spell[] }).spells.filter(mine)) {
    for (const short of landings(s)) out.set(short, [...(out.get(short) ?? []), s.name])
  }
  return out
}

/** The zones.ts shorts a spell's teleport effects land in. */
function landings(s: Spell): string[] {
  const out: string[] = []
  for (const e of s.effects ?? []) {
    const m = /^Teleport (?:group )?to .* in ([A-Za-z' ]+?)\.?$/.exec(e)
    const name = m?.[1]?.toLowerCase().replace(/^the /, '')
    if (name === undefined || NOT_IN_ZONES.has(name)) continue
    const short = SHORT_BY_NAME.get(name)
    assert.ok(short !== undefined, `${s.name}: "${name}" is not a zones.ts zone`)
    out.push(short)
  }
  return out
}

function eraOf(short: string): string {
  if (OPEN_IN_EQL.has(short)) return 'classic'
  return ZONES.find((z) => z.short === short)?.era ?? 'unknown'
}

function split(found: Map<string, string[]>): { classic: string[]; kunark: string[] } {
  const zones = [...found.keys()].sort()
  return { classic: zones.filter((z) => eraOf(z) === 'classic'), kunark: zones.filter((z) => eraOf(z) === 'kunark') }
}

test('the wizard port lists match the wizard self and group ports in spells.json (classic and Kunark)', () => {
  const found = portsInSpells('Wizard')
  const { classic, kunark } = split(found)
  assert.deepEqual([...WIZARD_PORTS].sort(), classic)
  assert.deepEqual([...WIZARD_KUNARK_PORTS].sort(), kunark)
  assert.ok(found.get('dreadlands')?.includes('Combine Gate'))
})

test('the druid port lists match the druid self and group ports in spells.json (classic and Kunark)', () => {
  const found = portsInSpells('Druid')
  const { classic, kunark } = split(found)
  assert.deepEqual([...DRUID_PORTS].sort(), classic)
  assert.deepEqual([...DRUID_KUNARK_PORTS].sort(), kunark)
  assert.ok(found.get('dreadlands')?.includes('Ring of the Combines'))
})

test('Skyfire to the Dreadlands with wizard ports on: one Combine Gate, not a run through Cabilis', () => {
  const r = planRoute('skyfire', 'dreadlands', opts({ wizardPorts: true }), AFTER)
  assert.ok(r.ok)
  assert.equal(r.legs.length, 1)
  assert.equal(r.legs[0]?.edge.kind, 'selfport')
  assert.equal(r.legs[0]?.edge.to, 'dreadlands')
})

test('Skyfire to the Dreadlands with wizard ports off still walks', () => {
  const r = planRoute('skyfire', 'dreadlands', opts({ wizardPorts: false }), AFTER)
  assert.ok(r.ok)
  assert.ok(r.legs.every((l) => l.edge.kind !== 'selfport'))
})

test('druid ports reach the Dreadlands by port once Kunark is out', () => {
  const r = planRoute('skyfire', 'dreadlands', opts({ druidPorts: true }), AFTER)
  assert.ok(r.ok)
  assert.equal(r.legs.length, 1)
  assert.equal(r.legs[0]?.edge.kind, 'selfport')
})

test('before Kunark is out there is no class port into any Kunark zone', () => {
  const both = opts({ wizardPorts: true, druidPorts: true })
  assert.deepEqual(classPorts(both, PRE_LAUNCH).filter(isKunarkZone), [])
  const into = buildEdges(both, PRE_LAUNCH).filter((e) => e.kind === 'selfport' && isKunarkZone(e.to))
  assert.deepEqual(
    into.map((e) => e.id),
    []
  )
  assert.ok(buildEdges(both, AFTER).some((e) => e.kind === 'selfport' && e.to === 'dreadlands'))
})
