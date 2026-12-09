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
import { allStatuses } from '../src/renderer/src/features/bosses/bossStatus'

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
    'Druushk',
    'Faydedar',
    'Gorenaire',
    'Hoshkar',
    'Nexona',
    'Overking Bathezid',
    'Phara Dar',
    'Prince Selrach Di`zok',
    'Queen Velazul Di`zok',
    'Severilous',
    'Silverwing',
    'Talendor',
    'Trakanon',
    'Venril Sathir',
    'Xygoz'
  ])
  for (const t of kunark) {
    assert.ok(t.zone, `${t.name} has no zone`)
    assert.equal(zoneEra(t.zone), 'kunark', `${t.name}: zone "${t.zone}" is not a Kunark zone in zones.ts`)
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
