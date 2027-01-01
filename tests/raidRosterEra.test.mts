// THE RAID ROSTER AFTER RULERS OF KUNARK (2026-12-09).
//
// Pins three things: the shipped bosses.json carries the Kunark raid targets eqlwiki documents
// (scripts/scrape-bosses.ts), every row's era is released (shared/raidRoster.ts, so Velious and
// later still read as "not a target yet"), and the default view sections them as Classic then
// Kunark, in progression order (features/bosses/rosterSections.ts).
//
// Run: `npm test`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { releasedRoster, targetEra, type RawRaidTarget } from '../src/shared/raidRoster'
import { CURRENT_ERA, eraRank, zoneEra } from '../src/shared/planner/era'
import { sectionByEra } from '../src/renderer/src/features/bosses/rosterSections'
import { allStatuses, bossKills } from '../src/renderer/src/features/bosses/bossStatus'
import { resolveMobIdentity } from '../src/main/mobAliases'
import type { KillMap } from '../src/shared/types'

const raw = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'src', 'renderer', 'src', 'data', 'eqlegends', 'bosses.json'), 'utf8')
) as { scrapedAt: string; targets: RawRaidTarget[] }

const row = (name: string, era?: string): RawRaidTarget => ({ name, category: 'X', match: [name], era })

test('every shipped target names a known era that EQ Legends has released', () => {
  for (const t of raw.targets) {
    const era = targetEra(t)
    assert.ok(t.era !== undefined, `${t.name} has no era (the scraper writes one for every row)`)
    assert.ok(era !== null, `${t.name}: unknown era "${String(t.era)}"`)
    assert.ok(eraRank(era) <= eraRank(CURRENT_ERA), `${t.name} is ${era}, later than ${CURRENT_ERA}`)
  }
  // ...so the data boundary keeps every row today.
  assert.equal(releasedRoster(raw).targets.length, raw.targets.length)
})

test('the Kunark raid targets eqlwiki documents are on the roster, each in a Kunark zone', () => {
  const kunark = raw.targets.filter((t) => t.era === 'kunark')
  assert.deepEqual(kunark.map((t) => t.name).sort(), [
    'Commander Grimsnarl',
    'Drolvarg Scoundrel',
    'Drusella Sathir',
    'Enraged Pawbuster',
    'Faydedar',
    'Gorenaire',
    'Grand Advisor Zum`uul',
    'Grand Lorekeeper Kino Shai`din',
    'Hoshkar',
    'Loremaster Piza`tak',
    'Nexona',
    'Overking Bathezid',
    'Phara Dar',
    'Plague Caller of Sathir',
    'Prince Selrach Di`Zok',
    'Queen Velazul Di`Zok',
    'Sebilite Protector',
    'Severilous',
    'Talendor',
    'The Protectors',
    'Tolapumj',
    'Trakanon',
    'Venril Sathir',
    'Venril`s Left Hand',
    'Watch Captain Troveg'
  ])
  for (const t of kunark) {
    assert.ok(t.zone, `${t.name} has no zone`)
    assert.equal(zoneEra(t.zone), 'kunark', `${t.name}: zone "${t.zone}" is not a Kunark zone in zones.ts`)
    // An encounter is named for the fight, and matches the mobs in it.
    if (t.encounter) continue
    assert.ok(t.match.includes(t.name), `${t.name}: its own name is not among its match names`)
  }
  // Every classic target is still there and still classic (32 before Kunark).
  assert.equal(raw.targets.filter((t) => t.era === 'classic').length, 32)
})

test('a later era never reaches the roster, and an unknown era is held back with it', () => {
  const out = releasedRoster(
    {
      scrapedAt: '',
      targets: [row('Lord Nagafen', 'classic'), row('Trakanon', 'kunark'), row('Lord Yelinak', 'velious'), row('Old row'), row('Odd', 'planes')]
    },
    'kunark'
  )
  assert.deepEqual(
    out.targets.map((t) => [t.name, t.era]),
    [
      ['Lord Nagafen', 'classic'],
      ['Trakanon', 'kunark'],
      ['Old row', 'classic']
    ]
  )
  // The same rule one era back: on a classic server, Kunark is not a target yet.
  assert.deepEqual(
    releasedRoster({ scrapedAt: '', targets: [row('Lord Nagafen', 'classic'), row('Trakanon', 'kunark')] }, 'classic').targets.map((t) => t.name),
    ['Lord Nagafen']
  )
})

test('the default view sections Classic then Kunark, each in progression order', () => {
  const groups = sectionByEra(allStatuses(releasedRoster(raw).targets, {}))
  assert.deepEqual(
    groups.map((g) => [g.era, g.label]),
    [
      ['classic', 'Classic'],
      ['kunark', 'Kunark']
    ]
  )
  assert.deepEqual(
    groups.map((g) => g.categories.map((c) => c.category)),
    [
      ['Open World', 'Plane of Fear', 'Plane of Hate', 'Plane of Sky'],
      ['Kunark Open World', "Karnor's Castle", 'Chardok', 'Sebilis', "Veeshan's Peak"]
    ]
  )
  // Nothing dropped or doubled by the sectioning.
  const drawn = groups.flatMap((g) => g.categories.flatMap((c) => c.list.map((s) => s.target.name)))
  assert.deepEqual(drawn.slice().sort(), raw.targets.map((t) => t.name).sort())
})

test('EQ Legends\' own boss lists: Venril Sathir is in the Peak, not Karnor\'s', () => {
  const at = (category: string): string[] => raw.targets.filter((t) => t.category === category).map((t) => t.name)
  assert.ok(at("Veeshan's Peak").includes('Venril Sathir'))
  assert.ok(!at("Karnor's Castle").includes('Venril Sathir'))
  assert.equal(at("Veeshan's Peak").length, 7)
  assert.equal(at("Karnor's Castle").length, 5)
  assert.equal(at('Chardok').length, 6)
  assert.equal(at('Sebilis').length, 3)
})

test('The Protectors are one fight: down once, and cheered once, when the last of the three is', () => {
  const targets = releasedRoster(raw).targets.filter((t) => t.name === 'The Protectors')
  const kills = (...rows: [string, number, number][]): KillMap =>
    Object.fromEntries(
      rows.map(([name, count, ts]) => {
        const run = { count, firstTs: ts, lastTs: ts, credited: count, lastCreditedTs: ts }
        return [name.toLowerCase(), { count, bestTier: 1, firstTs: ts, lastTs: ts, credited: count, tiers: { 1: run } }]
      })
    ) as unknown as KillMap
  const two = allStatuses(targets, kills(['Mortiferous Protector', 1, 10], ['Atrox Protector', 1, 20]))
  assert.equal(two[0].killed, false)
  const all = allStatuses(targets, kills(['Mortiferous Protector', 1, 10], ['Atrox Protector', 1, 20], ['Praesidium Protector', 1, 30]))
  assert.equal(all[0].killed, true)
  assert.equal(all[0].count, 1)
  assert.equal(all[0].firstTs, 30)
  assert.equal(bossKills(new Map(two.map((s) => [s.target.name, s])), all).length, 1)
  // A second run that has only killed one of them so far is still one clear, and cheers nothing.
  const again = allStatuses(targets, kills(['Mortiferous Protector', 2, 99], ['Atrox Protector', 1, 20], ['Praesidium Protector', 1, 30]))
  assert.equal(again[0].count, 1)
  assert.equal(bossKills(new Map(all.map((s) => [s.target.name, s])), again).length, 0)
})

test('the three Protectors stay three creatures to the mob lookups', () => {
  for (const name of ['Mortiferous Protector', 'Praesidium Protector', 'Atrox Protector']) {
    assert.equal(resolveMobIdentity(name).aliased, false)
    assert.equal(resolveMobIdentity(name).canonical, name)
  }
})
