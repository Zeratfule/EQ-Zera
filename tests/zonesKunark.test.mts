// The Rulers of Kunark zone names (client patch 2026-12-01): Firiona Vie renamed Tomar's
// Terrorfields, Cabilis unified, Veksar and Chardok: The Halls of Betrayal added. Every surface that
// names a zone reads src/shared/zones.ts, so this pins the table rows and the log path into them:
// a `You have entered X.` line, the wiki catalog's spellings, the Travel pickers.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { currentStem, ZONES, zoneEntryFor, zoneSameKeys, zoneShortName, zoneShortNameFromCatalog } from '../src/shared/zones'
import { e2eNowFromEnv, KUNARK_LAUNCH_AT_MS, kunarkIsOut } from '../src/shared/kunarkLaunch'
import { zoneLabel, zoneMatches } from '../src/renderer/src/features/maps/zoneOptions'
import { mobsInZone } from '../src/renderer/src/features/mobs/mobZone'
import { filterZonePicks, zonePicks } from '../src/shared/travel/zonePicks'
import { zoneName } from '../src/shared/travel/graph'

/** The engine's zone-entry pattern (engine/crates/eqlog/src/parse/world.rs), restated. */
const ENTERED_RE = /^You have entered (.+?)\.$/

/** The zone a `You have entered X.` line puts the character in, as the app resolves it. */
function entered(line: string): string | null {
  const m = ENTERED_RE.exec(line)
  return m ? zoneShortName(m[1]) : null
}

test("You have entered Tomar's Terrorfields. and the old Firiona Vie are one zone", () => {
  assert.equal(entered("You have entered Tomar's Terrorfields."), 'firiona')
  assert.equal(entered('You have entered Firiona Vie.'), 'firiona')
  assert.equal(entered("You have entered Tomar's Terrorfields - Solo 2 (Refined)."), 'firiona')
  assert.equal(zoneEntryFor('Firiona Vie')?.name, "Tomar's Terrorfields")
  assert.equal(zoneName('firiona'), "Tomar's Terrorfields")
})

test('Cabilis is one city: the new name and both old halves resolve to it', () => {
  for (const name of ['Cabilis', 'Cabilis East', 'East Cabilis', 'Cabilis West', 'West Cabilis']) {
    assert.equal(entered(`You have entered ${name}.`), 'cabeast', name)
  }
  assert.equal(zoneEntryFor('Cabilis East')?.name, 'Cabilis')
  assert.ok(!ZONES.some((z) => z.short === 'cabwest'), 'the Cabilis West row is folded into Cabilis')
  const keys = zoneSameKeys('Cabilis')
  for (const k of ['cabilis east', 'west cabilis']) assert.ok(keys.has(k), k)
})

test('Veksar and Chardok: The Halls of Betrayal are in the table', () => {
  assert.equal(entered('You have entered Veksar.'), 'veksar')
  assert.equal(entered('You have entered Chardok: The Halls of Betrayal.'), 'chardokb')
  assert.equal(zoneShortName('Halls of Betrayal'), 'chardokb')
  assert.equal(zoneShortName('Chardok'), 'chardok', 'plain Chardok is still Chardok')
})

test("the wiki catalog's old spellings land on the renamed zones (mob and loot labels)", () => {
  assert.equal(zoneShortNameFromCatalog('Firiona Vie'), 'firiona')
  assert.equal(zoneShortNameFromCatalog('West Cabilis'), 'cabeast')
  assert.equal(zoneShortNameFromCatalog('East Cabilis'), 'cabeast')
  const catalog = [
    { name: 'a Firiona guard', page: 'a', zones: ['Firiona Vie'] },
    { name: 'an Iksar west', page: 'b', zones: ['West Cabilis'] },
    { name: 'an Iksar east', page: 'c', zones: ['East Cabilis'] }
  ]
  assert.deepEqual(
    mobsInZone("Tomar's Terrorfields", catalog).map((m) => m.page),
    ['a']
  )
  assert.deepEqual(
    mobsInZone('Cabilis', catalog)
      .map((m) => m.page)
      .sort(),
    ['b', 'c']
  )
})

test('the Travel pickers show the new names and still find the old ones', () => {
  const picks = zonePicks(new Date(2026, 11, 3, 12).getTime())
  const names = (typed: string): string[] => filterZonePicks(picks, typed).map((p) => p.name)
  assert.ok(names('Firiona').includes("Tomar's Terrorfields"))
  assert.ok(names('Cabilis West').includes('Cabilis'))
  assert.ok(names('Veksar').includes('Veksar'))
  assert.ok(names('Halls of Betrayal').includes('Chardok: The Halls of Betrayal'))
})

test('the Maps tab labels the leftover Cabilis West map instead of showing a raw stem', () => {
  assert.equal(zoneLabel('cabwest'), 'Cabilis West (old map, part of Cabilis now)')
  assert.ok(zoneMatches('cabwest', 'Cabilis'))
  assert.equal(currentStem('cabwest'), 'cabeast')
  assert.equal(currentStem('cabeast'), 'cabeast')
  assert.equal(currentStem('constructor'), 'constructor', 'only own keys are merged stems')
})

test('the launch gate: local day by default, one knob for an announced instant, e2e clock only under EQ_E2E', () => {
  assert.equal(KUNARK_LAUNCH_AT_MS, null, 'no launch hour announced yet: the gate is the local day')
  assert.equal(kunarkIsOut(new Date(2026, 11, 7, 23, 59).getTime()), false)
  assert.equal(kunarkIsOut(new Date(2026, 11, 8, 0, 0).getTime()), true)
  assert.equal(e2eNowFromEnv({ EQ_E2E_NOW: '2026-12-09T12:00:00Z' }), null, 'ignored outside the harness')
  assert.equal(e2eNowFromEnv({ EQ_E2E: '1', EQ_E2E_NOW: '2026-12-09T12:00:00Z' }), Date.UTC(2026, 11, 9, 12))
  assert.equal(e2eNowFromEnv({ EQ_E2E: '1', EQ_E2E_NOW: '1796000000000' }), 1796000000000)
  assert.equal(e2eNowFromEnv({ EQ_E2E: '1', EQ_E2E_NOW: 'soon' }), null)
  assert.equal(e2eNowFromEnv({ EQ_E2E: '1' }), null)
})
