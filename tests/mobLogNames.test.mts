// A CATALOG NAME THE LOG NEVER PRINTS (src/shared/mobLogNames.ts).
//
// The report: searching "Hoptor Thaggelum" in the Mobs tab read 0 kills while the Loot tab
// credited his drops. The catalog row (page `The Ghoul Lord`) is named `the ghoul lord (Hoptor
// Thaggelum)`; the log prints the bracketed name alone, so the engine files the kill under
// `hoptor thaggelum` and `killsFor(kills, entry.name)` (MobsView, MobPage) never met it.
//
// Fixture lines are the real shapes from the owner's log (player name made up):
//   [Sat Sep 05 00:16:37 2026] You have slain Hoptor Thaggelum!
//   [Thu Aug 27 00:57:08 2026] Hoptor Thaggelum has been slain by Testplayer!
//
// Run: `npm test`.

import test from 'node:test'
import assert from 'node:assert/strict'
import { TIER_OPEN_WORLD, killIndex, killsFor, type KillMap } from '../src/shared/kills'
import { MOB_LOG_NAMES, logNameFor, logNameForPage } from '../src/shared/mobLogNames'
import { MOB_CATALOG, searchMobs } from '../src/renderer/src/features/mobs/mobSearch'

const SLAIN_TS = Date.parse('2026-09-05T00:16:37')

/** The kills module's map after `You have slain Hoptor Thaggelum!`: keyed by the log's spelling. */
const KILLS: KillMap = {
  'hoptor thaggelum': {
    count: 1,
    bestTier: TIER_OPEN_WORLD,
    firstTs: SLAIN_TS,
    lastTs: SLAIN_TS,
    credited: 1,
    display: 'Hoptor Thaggelum',
    tiers: { [TIER_OPEN_WORLD]: { count: 1, firstTs: SLAIN_TS, lastTs: SLAIN_TS, credited: 1 } }
  }
}

const ghoulLord = MOB_CATALOG.find((m) => m.page === 'The Ghoul Lord')

test('the Ghoul Lord catalog row joins the kill the log filed under Hoptor Thaggelum', () => {
  assert.ok(ghoulLord, 'the catalog carries The Ghoul Lord')
  const index = killIndex(KILLS)
  // Exactly how MobsView's result row and MobPage look it up: the catalog row's own `name`.
  assert.equal(killsFor(index, ghoulLord.name)?.count, 1)
  // The log spelling, as a combat-fed surface hands it, still joins too.
  assert.equal(killsFor(index, 'Hoptor Thaggelum')?.count, 1)
})

test('the catalog display name stays findable by either spelling', () => {
  for (const q of ['Hoptor Thaggelum', 'Hoptor', 'ghoul lord']) {
    assert.ok(
      searchMobs(q).some((h) => h.entry.page === 'The Ghoul Lord'),
      `searching "${q}" finds The Ghoul Lord`
    )
  }
})

test('the override passes every other name through untouched', () => {
  assert.equal(logNameFor('Kaiaren (Mad)'), 'Kaiaren (Mad)')
  assert.equal(logNameFor('a ghoul'), 'a ghoul')
  assert.equal(logNameForPage('A ghoul'), undefined)
})

test('GUARD: every override row still names a real catalog page and its current name', () => {
  // A re-scrape that renames the page or rewrites its `|name` must fail here, not silently
  // re-break the kills join and the respawn floor.
  assert.ok(MOB_LOG_NAMES.length > 0)
  for (const o of MOB_LOG_NAMES) {
    const row = MOB_CATALOG.find((m) => m.page === o.page)
    assert.ok(row, `${o.page} is still a catalog page`)
    assert.equal(row.name, o.name, `${o.page}'s catalog name is still ${o.name}`)
    assert.notEqual(o.logName.trim().toLowerCase(), o.name.trim().toLowerCase(), 'an override must change something')
  }
})
