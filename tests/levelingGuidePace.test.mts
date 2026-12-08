// levelingGuidePace.test.mts — "Where you leveled fastest" (src/shared/levelingGuide/pace.ts).
//
// The snapshot is hand-built and its numbers are stated here, so every assertion is exact: three
// level spans across four zone visits, an experience line every two minutes (under the idle
// threshold, so all of it is active time), and an at-the-cap stretch whose lines state no percent.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ProgressionSnap } from '../src/shared/progressionTypes'
import type { ComboInterval, ComboSource } from '../src/shared/progressionStatsTypes'
import { rangeStats } from '../src/shared/progressionStats'
import { levelSpans, measuredBySpot, paceBand, paceRows, spotForZone } from '../src/shared/levelingGuide/pace'

const H = 3_600_000
const STEP = 120_000
const T0 = Date.UTC(2026, 10, 1, 12)

/** Experience lines every two minutes over [a, b), each stating `pct` (or none when -1). */
function exp(a: number, b: number, pct: number): { ts: number; pct: number }[] {
  const out: { ts: number; pct: number }[] = []
  for (let t = a; t < b; t += STEP) out.push({ ts: t, pct })
  return out
}

function snapshot(): ProgressionSnap {
  const lines = [
    ...exp(T0, T0 + H, 1), // Befallen, level 20: 0.30 levels in an hour
    ...exp(T0 + H, T0 + 2 * H, 0.5), // Clan Crushbone, level 20: 0.15 levels in an hour
    ...exp(T0 + 2 * H, T0 + 4 * H, 1), // Befallen again, level 21: 0.60 levels in two hours
    ...exp(T0 + 4 * H, T0 + 5 * H, -1) // The Plane of Hate, level 22: no percent stated
  ]
  return {
    expTs: lines.map((l) => l.ts),
    expPct: lines.map((l) => l.pct),
    expFlag: lines.map((l) => (l.pct < 0 ? 1 : 0)),
    killTs: [],
    killZone: [],
    killCredit: [],
    witnessTs: [],
    recentKills: [],
    lootTs: [],
    doorTs: [],
    zoneStart: [T0, T0 + H, T0 + 2 * H, T0 + 4 * H],
    zoneEnd: [T0 + H, T0 + 2 * H, T0 + 4 * H, 0],
    zoneName: ['Befallen', 'Clan Crushbone', 'Befallen', 'The Plane of Hate'],
    offlineStart: [],
    offlineEnd: [],
    offlineCamped: [],
    levelTs: [T0, T0 + 2 * H, T0 + 4 * H],
    levelValue: [20, 21, 22],
    aaGainTs: [],
    aaGainAmount: [],
    lastTs: T0 + 5 * H - STEP,
    windowStart: 0,
    dropped: 0
  }
}

/** Two loadouts: a stated MAG/CLR/ENC for the first two hours, then an inferred NEC/SHM/unknown. */
function combo(): ComboSource {
  const a: ComboInterval = { startTs: 0, endTs: T0 + 2 * H, classes: ['MAG', 'CLR', 'ENC'], inferred: false }
  const b: ComboInterval = { startTs: T0 + 2 * H, endTs: Number.POSITIVE_INFINITY, classes: ['NEC', 'SHM', '-'], inferred: true }
  return {
    comboAt: (ts) => (ts < a.endTs ? a : b),
    intervalsIn: () => [a, b]
  }
}

const close = (a: number | null, b: number): boolean => a !== null && Math.abs(a - b) < 1e-6

test('level spans run ding to ding, and the stretch before the first ding is left out', () => {
  const spans = levelSpans(snapshot())
  assert.deepEqual(
    spans.map((s) => [s.level, (s.t0 - T0) / H]),
    [
      [20, 0],
      [21, 2],
      [22, 4]
    ]
  )
  // A reincarnation opens a span at level 1, with no ding to say so.
  const reborn = { ...snapshot(), rebirthTs: [T0 + 3 * H] }
  assert.deepEqual(
    levelSpans(reborn).map((s) => s.level),
    [20, 21, 1, 22]
  )
})

// The cap is 55 since Rulers of Kunark (2026-12-08; it was 50 before).
test('the pace band is the level, two either side, inside 1-55', () => {
  assert.deepEqual(paceBand(21), { lo: 19, hi: 23 })
  assert.deepEqual(paceBand(1), { lo: 1, hi: 3 })
  assert.deepEqual(paceBand(50), { lo: 48, hi: 52 }, 'the old cap is an ordinary level now')
  assert.deepEqual(paceBand(55), { lo: 53, hi: 55 })
  // A misread level outside 1-55 is clamped first, so the band never inverts.
  assert.deepEqual(paceBand(60), { lo: 53, hi: 55 })
  assert.deepEqual(paceBand(-3), { lo: 1, hi: 3 })
  assert.deepEqual(paceBand(Number.NaN), { lo: 1, hi: 3 })
})

test('a visit that crosses a ding is counted once, in the span where it started', () => {
  // One Befallen visit from T0 to T0+3H with a ding at T0+2H: rangeStats clips it into both spans.
  const base = snapshot()
  const snap: ProgressionSnap = {
    ...base,
    zoneStart: [T0, T0 + 3 * H, T0 + 4 * H],
    zoneEnd: [T0 + 3 * H, T0 + 4 * H, 0],
    zoneName: ['Befallen', 'Clan Crushbone', 'The Plane of Hate']
  }
  const bef = paceRows({ snap, band: paceBand(21), combo: combo() }).find((r) => r.zone === 'Befallen')
  assert.equal(bef?.visits, 1)
  // …and its trio is the loadout at the middle of the visit as it started, not one per span.
  assert.deepEqual(bef?.trios, ['MAG/CLR/ENC'])
})

test('a visit that earned no experience adds no trio', () => {
  // A third loadout from T0+4H, and a one-minute walk back through Befallen at T0+4H with no
  // experience line in it before the Plane of Hate. That walk-through must not list WAR/CLR/WIZ.
  const base = snapshot()
  const stop = T0 + 4 * H
  const snap: ProgressionSnap = {
    ...base,
    zoneStart: [T0, T0 + H, T0 + 2 * H, stop, stop + 60_000],
    zoneEnd: [T0 + H, T0 + 2 * H, stop, stop + 60_000, 0],
    zoneName: ['Befallen', 'Clan Crushbone', 'Befallen', 'Befallen', 'The Plane of Hate'],
    // the Hate lines start after the walk-through
    expTs: base.expTs.map((t) => (t >= stop && t < stop + 60_000 ? stop + 60_000 : t))
  }
  const third: ComboInterval = { startTs: stop, endTs: Number.POSITIVE_INFINITY, classes: ['WAR', 'CLR', 'WIZ'], inferred: false }
  const inner = combo()
  const three: ComboSource = { comboAt: (ts) => (ts >= stop ? third : inner.comboAt(ts)), intervalsIn: () => [] }
  const bef = paceRows({ snap, band: paceBand(21), combo: three }).find((r) => r.zone === 'Befallen')
  assert.equal(bef?.visits, 3, 'the walk-through is still a visit')
  assert.deepEqual(bef?.trios, ['MAG/CLR/ENC', 'NEC/SHM/-'])
  const hate = paceRows({ snap, band: paceBand(21), combo: three }).find((r) => r.zone === 'The Plane of Hate')
  assert.deepEqual(hate?.trios, ['WAR/CLR/WIZ'], 'a visit with (unstated) experience still names its trio')
})

test('zones rank by measured levels per active hour, summed across spans, unstated last', () => {
  const rows = paceRows({ snap: snapshot(), band: paceBand(21), combo: combo() })
  assert.deepEqual(
    rows.map((r) => r.zone),
    ['Befallen', 'Clan Crushbone', 'The Plane of Hate']
  )
  const [bef, crush, hate] = rows
  // Befallen: 0.30 + 0.60 levels over 3 active hours, across two spans and two visits.
  assert.ok(close(bef.levelEquiv, 0.9), String(bef.levelEquiv))
  assert.ok(close(bef.levelsPerHourActive, 0.3), String(bef.levelsPerHourActive))
  assert.ok(close(crush.levelsPerHourActive, 0.15), String(crush.levelsPerHourActive))
  // At the cap the game stated nothing: the rate is unknown, not zero, and the count is said.
  assert.equal(hate.levelsPerHourActive, null)
  assert.equal(hate.expUnstated, hate.expSamples)
  assert.ok(hate.expSamples > 0)
})

test('the summed row is the same answer one range query gives over the same instants', () => {
  // Befallen's two visits fall in two spans; one query over [T0, T0+4H) covers both, so the
  // merge must land on its numbers - finishRows is the one derivation of the rate.
  const snap = snapshot()
  const one = rangeStats({ snap, range: { t0: T0, t1: T0 + 4 * H } }).zones.find((z) => z.zone === 'Befallen')
  const merged = paceRows({ snap, band: { lo: 20, hi: 21 } }).find((r) => r.zone === 'Befallen')
  assert.ok(one && merged)
  assert.ok(close(merged.levelEquiv, one.levelEquiv))
  assert.equal(merged.activeMs, one.activeMs)
  assert.ok(close(merged.levelsPerHourActive, one.levelsPerHourActive ?? -1))
})

test('the trio per zone is the combo seam at each visit, inferred said, unknown slots kept', () => {
  const rows = paceRows({ snap: snapshot(), band: paceBand(21), combo: combo() })
  const bef = rows.find((r) => r.zone === 'Befallen')
  assert.deepEqual(bef?.trios, ['MAG/CLR/ENC', 'NEC/SHM/-'])
  assert.equal(bef?.trioInferred, true)
  const crush = rows.find((r) => r.zone === 'Clan Crushbone')
  assert.deepEqual(crush?.trios, ['MAG/CLR/ENC'])
  assert.equal(crush?.trioInferred, false)
  // No combo source: no trio, never a guessed one.
  assert.deepEqual(paceRows({ snap: snapshot(), band: paceBand(21) })[0].trios, [])
})

test('a band the log never reached lists nothing', () => {
  assert.deepEqual(paceRows({ snap: snapshot(), band: paceBand(40) }), [])
})

test('measured zones join the community spots through the zone table, tier suffix and all', () => {
  assert.equal(spotForZone('Befallen'), 'befallen')
  assert.equal(spotForZone('Befallen 2 (Adaptive)'), 'befallen')
  assert.equal(spotForZone('The Plane of Hate - Solo 1 (Awakened)'), 'hate')
  assert.equal(spotForZone('Crushbone'), 'crushbone')
  assert.equal(spotForZone('East Freeport'), null)
  const measured = measuredBySpot(paceRows({ snap: snapshot(), band: paceBand(21), combo: combo() }))
  assert.deepEqual([...measured.keys()].sort(), ['befallen', 'crushbone'], 'an unstated rate is not a measurement')
})
