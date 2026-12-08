// PLANNER FARM-ROLLUP TESTS — which zone a donor is filed under, and why (JOS-42, refinement 4).
//
// THE TRUST BUG THIS FILE EXISTS FOR. A farm plan filed Batfang Headband under DRAGON NECROPOLIS
// — a Velious zone this server has not opened — while Western Plains of Karana, where five
// classic-era ogres drop the same headband, sat in the row's muted "also:" tail. The rollup was
// not wrong about the facts; it was wrong about which of them to lead with. Its tiebreak was
// alphabetical (header: "a stable, statable rule beats whichever the scrape listed first"), and
// `Dragon Necropolis` < `Timorous Deep` < `Western Plains of Karana`. So the one heading the whole
// feature exists to produce — "go here next" — named a place the player cannot go.
//
// SO THE ANCHOR IS THE REAL CATALOG, not a hand-built fixture. `src/renderer/src/data/eqlegends/
// mobs.json` is committed data, and every zone below was read out of it: a carrion bat and a
// Chetari guard in Dragon Necropolis (velious), four ogres in Western Plains of Karana (classic),
// The Great Oowomp in Timorous Deep (kunark). If a rescrape ever moves those, this test is
// supposed to notice — that is what makes it an anchor rather than a mock.
//
// RULERS OF KUNARK (2026-12-08) OPENED TIMOROUS DEEP. The headband now has TWO reachable zones and
// one closed one, so the anchor reads one out of era and the trust-bug law is asked as it was
// written: the heading is a zone you can reach (the alphabetical tiebreak now runs between
// Timorous Deep and Western Plains of Karana), and the closed one survives in the tail.
//
// The rest is the arithmetic the header states, pinned as identities: every need appears exactly
// once, the weights still choose the zone that feeds the most of the list, and the alphabetical
// tiebreak survives inside whichever candidate set the era rule leaves standing.
//
// WHAT JOS-326 CHANGED HERE, AND WHAT IT DELIBERATELY DID NOT. The rollup used to be fed by
// `collectNeeds(plan, …)`, which walked an exaltation set's cells; the plan board is gone and the
// wish list feeds it now (`features/wishlist/wishFarm.ts`, pinned by tests/wishFarm.test.mts). So
// this file builds its needs DIRECTLY — which is what it should always have done, because the
// thing under test is the GROUPING and a collector standing between it and the assertion was only
// ever a way for a change in one to look like a failure in the other. Not one zone claim, weight
// or tiebreak below moved.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { farmZone, groupNeeds, type FarmNeed } from '../src/renderer/src/features/planner/plannerFarm'
import { sourcesFor } from '../src/renderer/src/features/planner/sourceIndex'
import type { DonorProgress } from '../src/renderer/src/features/planner/plannerProgress'

const HEADBAND = 'batfang headband'

/** The three zones the committed catalog names for the headband, in catalog order. */
const DN = 'Dragon Necropolis'
const WPK = 'Western Plains of Karana'
const TD = 'Timorous Deep'

/** Progress is DECORATION here (design D6) — the rollup groups the same way whatever it says. */
const PLANNED: DonorProgress = {
  state: 'planned',
  label: 'planned',
  tierRequired: 4,
  held: 0,
  looted: 0
}

/**
 * One need, resolved against the MOB CATALOG alone.
 *
 * No corpus row on purpose, which is also the harder case: a wanted item the item DB no longer
 * carries must still be routed from `sourcesFor` — the renderer's own inversion of the committed
 * `|known_loot` — and that is precisely the evidence every zone claim below rests on.
 */
function needOf(itemKey: string, effect: string): FarmNeed {
  const sources = sourcesFor(itemKey)
  return {
    id: `${itemKey}:${effect}`,
    itemKey,
    name: itemKey,
    effect,
    socket: 'proc',
    tierRequired: 4,
    subject: { key: itemKey },
    classes: [],
    slots: [],
    quest: false,
    playerCrafted: false,
    sources,
    zones: [...new Set(sources.flatMap((s) => s.zones))],
    progress: PLANNED
  }
}

function needsOf(picks: readonly { effect: string; donorKey: string }[]): FarmNeed[] {
  return picks.map((p) => needOf(p.donorKey, p.effect))
}

test('ANCHOR — the committed catalog puts Batfang Headband in three zones, one of them out of era', () => {
  const [need] = needsOf([{ effect: 'Bat Fang', donorKey: HEADBAND }])
  assert.ok(need, 'the plan produced no need')
  assert.deepEqual([...need.zones].sort(), [DN, TD, WPK].sort())
  assert.equal(farmZone(DN).era, 'velious')
  assert.equal(farmZone(DN).outOfEra, true)
  assert.equal(farmZone(TD).era, 'kunark')
  assert.equal(farmZone(TD).outOfEra, false, 'Kunark is open since 2026-12-08')
  assert.equal(farmZone(WPK).era, 'classic')
  assert.equal(farmZone(WPK).outOfEra, false)
})

test('THE TRUST BUG — with the era filter on, the headband is filed under the zone you can reach', () => {
  const needs = needsOf([{ effect: 'Bat Fang', donorKey: HEADBAND }])
  const groups = groupNeeds(needs, { eraOnly: true })

  assert.equal(groups.length, 1)
  // Two reachable zones tie on weight, so the stated alphabetical tiebreak picks between THEM;
  // Dragon Necropolis (alphabetically first, and closed) is never a candidate.
  assert.equal(groups[0].title, TD, `filed under ${groups[0].title}`)
  assert.equal(farmZone(groups[0].title).outOfEra, false, `filed under ${groups[0].title}, which is not in era`)
  assert.equal(groups[0].kind, 'zone')

  // …and the other zones survive, in the tail; the out-of-era one names its own expansion.
  const also = groups[0].rows[0].also
  assert.deepEqual(
    also.map((z) => z.name).sort(),
    [DN, WPK].sort()
  )
  const closed = also.filter((z) => z.outOfEra)
  assert.deepEqual(closed.map((z) => z.name), [DN], 'only the Velious zone is out of era')
  // The chip's word comes from ERA_LABEL, never spelled here twice.
  assert.deepEqual(closed.map((z) => z.eraLabel), ['Velious'])
})

test('with the era filter OFF the rollup keeps its old answer — the filter is what makes the rule apply', () => {
  const needs = needsOf([{ effect: 'Bat Fang', donorKey: HEADBAND }])
  const groups = groupNeeds(needs, { eraOnly: false })
  // Ties are alphabetical and every zone is a candidate again, so the old (honest, era-blind)
  // answer comes back: this is a browse of everything, not a route.
  assert.equal(groups[0].title, DN)
})

test('the era rule never beats the weights INSIDE the reachable set — most-needed still wins', () => {
  // Two needs. The headband can be farmed in WPK (classic) or DN/TD (later expansions); the
  // second donor is a Western Plains of Karana drop only. WPK therefore feeds both and must win
  // on weight, exactly as it does on era.
  const needs = needsOf([
    { effect: 'Bat Fang', donorKey: HEADBAND },
    { effect: 'Bone', donorKey: 'glowing bone collar' }
  ])
  const groups = groupNeeds(needs, { eraOnly: true })
  const wpk = groups.find((g) => g.title === WPK)
  assert.ok(wpk, `no ${WPK} group in ${groups.map((g) => g.title).join(', ')}`)
  assert.ok(wpk.rows.length >= 1)
  assert.equal(groups[0].title, WPK, 'the biggest group leads the rollup')
})

test('every need appears EXACTLY once, whatever the era rule chose', () => {
  const needs = needsOf([
    { effect: 'Bat Fang', donorKey: HEADBAND },
    { effect: 'Bone', donorKey: 'glowing bone collar' },
    { effect: 'Nothing', donorKey: 'an item nobody drops' }
  ])
  for (const eraOnly of [true, false]) {
    const groups = groupNeeds(needs, { eraOnly })
    const rows = groups.flatMap((g) => g.rows)
    assert.equal(rows.length, needs.length, `${String(rows.length)} rows for ${String(needs.length)} needs`)
    const ids = new Set(rows.map((r) => r.id))
    assert.equal(ids.size, needs.length)
  }
})

test('a donor nothing places keeps the honest non-zone heading', () => {
  const groups = groupNeeds(needsOf([{ effect: 'X', donorKey: 'an item nobody drops' }]), {
    eraOnly: true
  })
  assert.equal(groups.length, 1)
  assert.equal(groups[0].kind, 'unknown')
})
