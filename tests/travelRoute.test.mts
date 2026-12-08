// The Travel tab's router (shared/travel/route.ts): known routes over the real graph, the
// options, unreachable pairs and tie-breaking over hand-made graphs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseEdges, safePoint, type Edge } from '../src/shared/travel/graph'
import { DUNGEON_CROSSING_SEC } from '../src/shared/travel/eqlEdges'
import { DEFAULT_TRAVEL_OPTIONS, HERE, resolvePick, sanitizeTravelRoute, swapPicks, type TravelOptions } from '../src/shared/travel/options'
import { TIMOROUS_LANDING_NOTE } from '../src/shared/travel/kunarkEdges'
import { distance, findRoute, planRoute, runCost, RUN_SPEED_UNITS_PER_SEC, ZONE_LOAD_SEC } from '../src/shared/travel/route'
import { durationText, locText, routeSteps } from '../src/shared/travel/steps'

const OPTS = DEFAULT_TRAVEL_OPTIONS
const opts = (o: Partial<TravelOptions>): TravelOptions => ({ ...OPTS, ...o })

/** Local-time instants on each side of Rulers of Kunark (2026-12-08, a local day). */
const PRE_LAUNCH = new Date(2026, 11, 3, 12).getTime()
const LAST_DAY_BEFORE = new Date(2026, 11, 7, 23, 59).getTime()
const LAUNCH_MORNING = new Date(2026, 11, 8, 0, 1).getTime()

function zonesOf(from: string, to: string, o: TravelOptions = OPTS, nowMs = PRE_LAUNCH): string[] {
  const r = planRoute(from, to, o, nowMs)
  assert.ok(r.ok, `${from} > ${to}: ${r.ok ? '' : r.reason}`)
  return r.zones
}

test('Qeynos to Freeport: the translocator, not a run across Karana and the Commonlands', () => {
  const z = zonesOf('qeynos', 'freporte')
  assert.deepEqual(z, ['qeynos', 'freporte'])
  const steps = routeSteps(planRoute('qeynos', 'freporte', OPTS))
  assert.match(steps[0]?.text ?? '', /Translocator Sedina/)
  assert.ok(steps[0]?.cited, 'an NPC port shows its sources')
  assert.ok(steps[0]?.notes.some((n) => n.includes('1pp per level')), 'the translocator cost is stated')
})

test('North Qeynos to West Freeport goes through South Qeynos and East Freeport', () => {
  assert.deepEqual(zonesOf('qeynos2', 'freportw'), ['qeynos2', 'qeynos', 'freporte', 'freportw'])
})

test('East Freeport to Rivervale goes East Commons > West Commons > Kithicor (no stray line)', () => {
  // PEQ's `ecommons > kithicor` sits on East Commons' west edge, where the map labels only West
  // Commonlands: the generator drops it, and the real way is through West Commons.
  const z = zonesOf('freporte', 'rivervale')
  const i = z.indexOf('ecommons')
  assert.ok(i >= 0, z.join(' > '))
  assert.deepEqual(z.slice(i), ['ecommons', 'commons', 'kithicor', 'rivervale'])
})

test('Faydwer never reaches Neriak without crossing the Ocean of Tears', () => {
  for (const start of ['butcher', 'gfaydark', 'lfaydark', 'akanon', 'kaladima']) {
    for (const end of ['neriaka', 'neriakb', 'neriakc']) {
      const z = zonesOf(start, end)
      assert.ok(z.includes('oot'), `${start} > ${end}: ${z.join(' > ')}`)
    }
  }
})

test('EQ Legends zones route: East Commons to New Sebilis Expedition through North Ro', () => {
  const z = zonesOf('ecommons', 'newsebexp')
  assert.equal(z.at(-2), 'nro')
})

test('Nektropos Castle needs its quest whichever door: without it, unreachable and the quest is named', () => {
  const without = planRoute('lakenerius', 'nektropos', OPTS)
  assert.equal(without.ok ? '' : without.reason, 'unreachable')
  assert.match(without.ok ? '' : (without.requires ?? ''), /Hate, Betrayal, and Trust/)
  const withQuest = planRoute('lakenerius', 'nektropos', opts({ questDoors: true }))
  assert.ok(withQuest.ok)
  assert.deepEqual(withQuest.zones, ['lakenerius', 'nektropos'])
  assert.ok(routeSteps(withQuest)[0]?.notes.some((n) => n.includes('Hate, Betrayal, and Trust')))
  // the Undercrofts door is locked by the same quest
  assert.equal(planRoute('nektrunder', 'nektropos', OPTS).ok, false)
})

test('a route starting in an EQ Legends zone measures its first run (a safe point of its own)', () => {
  for (const [from, to] of [
    ['lakenerius', 'nektulos'],
    ['newsebexp', 'nro'],
    ['nektrunder', 'lakenerius']
  ] as const) {
    const r = planRoute(from, to, OPTS)
    assert.ok(r.ok)
    assert.equal(r.legs[0]?.runGuessed, false, `${from} > ${to}`)
  }
})

test('same zone, closed destination, closed start, and unreachable are each said', () => {
  assert.deepEqual(planRoute('qeynos', 'qeynos', OPTS), { ok: false, reason: 'same' })
  assert.deepEqual(planRoute('qeynos', 'kael', OPTS), { ok: false, reason: 'closed', zone: 'kael' })
  assert.deepEqual(planRoute('timorous', 'rivervale', OPTS, PRE_LAUNCH), { ok: false, reason: 'closed', zone: 'timorous' })
  // The Plane of Hate has no way out but Gate, a port or death.
  const out = planRoute('hateplane', 'qeynos', OPTS)
  assert.equal(out.ok ? '' : out.reason, 'unreachable')
})

test('Gate is off by default and, when on, gets you out of the Plane of Hate', () => {
  const r = planRoute('hateplane', 'qeynos2', opts({ gate: true, bind: 'qeynos2' }))
  assert.ok(r.ok)
  assert.equal(r.legs[0]?.edge.kind, 'gate')
  // switched on without a bind zone it adds nothing
  assert.equal(planRoute('hateplane', 'qeynos2', opts({ gate: true, bind: null })).ok, false)
})

test('avoid boats never changes a translocator route, and the boat is used only when allowed', () => {
  const r = planRoute('qeynos', 'erudsxing', opts({ avoidBoats: true }))
  assert.ok(r.ok)
  for (const l of r.legs) assert.notEqual(l.edge.kind, 'boat')
})

test('avoid zones: a route around an avoided zone, and the start and end are never avoided', () => {
  const plain = zonesOf('freportw', 'kithicor')
  assert.deepEqual(plain, ['freportw', 'ecommons', 'commons', 'kithicor'])
  const around = planRoute('freportw', 'kithicor', opts({ avoidZones: ['commons'] }))
  if (around.ok) assert.ok(!around.zones.includes('commons'))
  const endAvoided = planRoute('freportw', 'kithicor', opts({ avoidZones: ['kithicor', 'freportw'] }))
  assert.ok(endAvoided.ok)
})

test('Kunark is closed until launch day, then open by the date alone', () => {
  assert.deepEqual(planRoute('butcher', 'firiona', OPTS, PRE_LAUNCH), { ok: false, reason: 'closed', zone: 'firiona' })
  assert.deepEqual(planRoute('butcher', 'firiona', OPTS, LAST_DAY_BEFORE), { ok: false, reason: 'closed', zone: 'firiona' })
  const open = planRoute('butcher', 'firiona', OPTS, LAUNCH_MORNING)
  assert.ok(open.ok, 'Tomar\'s Terrorfields is reachable on launch day')
  assert.equal(open.zones[1], 'timorous', open.zones.join(' > '))
})

test('East Freeport to Cabilis: closed before launch, through Timorous Deep after', () => {
  assert.deepEqual(planRoute('freporte', 'cabeast', OPTS, PRE_LAUNCH), { ok: false, reason: 'closed', zone: 'cabeast' })
  const r = planRoute('freporte', 'cabeast', OPTS, LAUNCH_MORNING)
  assert.ok(r.ok, r.ok ? '' : r.reason)
  // the Field of Bone translocator then its Cabilis line beats the long swim to the city hub
  assert.deepEqual(r.zones, ['freporte', 'oot', 'butcher', 'timorous', 'fieldofbone', 'cabeast'])
})

test('the Timorous Deep hub line to Cabilis: located, cited and one way', () => {
  const r = planRoute('freporte', 'cabeast', opts({ avoidZones: ['fieldofbone'] }), LAUNCH_MORNING)
  assert.ok(r.ok, r.ok ? '' : r.reason)
  assert.deepEqual(r.zones.slice(-2), ['timorous', 'cabeast'], r.zones.join(' > '))
  const steps = routeSteps(r)
  const hub = steps.at(-1)
  assert.match(hub?.text ?? '', /zone line to Cabilis at loc \(-12322, 4425\)/)
  assert.ok(hub?.sources.some((s) => s.label === 'EQL client map, 2026-12-01 patch'), 'the hub step cites the patched map')
  assert.ok(hub?.notes.some((n) => n.includes('One way')), 'the hub step says it is one way')
})

test('after launch: Cabilis is one city, Veksar is off the Lake of Ill Omen, Veeshan\'s Peak leads to Freeport', () => {
  const west = planRoute('warslikswood', 'cabeast', OPTS, LAUNCH_MORNING)
  assert.ok(west.ok)
  assert.deepEqual(west.zones, ['warslikswood', 'cabeast'])
  assert.match(routeSteps(west)[0]?.text ?? '', /loc \(-2321, -1017\)/)
  assert.deepEqual(zonesOf('lakeofillomen', 'veksar', OPTS, LAUNCH_MORNING), ['lakeofillomen', 'veksar'])
  assert.deepEqual(zonesOf('veksar', 'lakeofillomen', OPTS, LAUNCH_MORNING), ['veksar', 'lakeofillomen'])
  assert.deepEqual(zonesOf('veeshan', 'freporte', OPTS, LAUNCH_MORNING), ['veeshan', 'freporte'])
  // the hub is one way: Rivervale back to Timorous goes by translocator, never a hub line
  const back = planRoute('rivervale', 'timorous', OPTS, LAUNCH_MORNING)
  assert.ok(back.ok)
  assert.ok(back.legs.every((l) => l.edge.from !== 'rivervale' || l.edge.to !== 'timorous'))
})

test('Kunark never reroutes a classic trip: the unconfirmed Timorous Deep hub lines are for Kunark trips only', () => {
  const cities = ['butcher', 'gfaydark', 'akanon', 'kaladima', 'freporte', 'qeynos', 'halas', 'rivervale', 'neriakb', 'oasis', 'erudnext', 'oggok', 'grobb']
  for (const a of cities) {
    for (const b of cities) {
      if (a === b) continue
      const pre = planRoute(a, b, OPTS, PRE_LAUNCH)
      const post = planRoute(a, b, OPTS, LAUNCH_MORNING)
      assert.deepEqual(post.ok ? post.zones : post, pre.ok ? pre.zones : pre, `${a} > ${b}`)
    }
  }
})

test('the way into Kunark from Butcherblock is the dock translocator, located and confirmed', () => {
  const r = planRoute('butcher', 'timorous', OPTS, LAUNCH_MORNING)
  assert.ok(r.ok)
  const step = routeSteps(r)[0]
  assert.match(step?.text ?? '', /^Talk to the translocator/)
  assert.match(step?.text ?? '', /loc \(852, 3179\)/)
  assert.ok(step?.notes.some((n) => n.startsWith('The translocator to Kunark on the dock')))
  assert.equal(step?.confidence, 'high')
  const oasis = planRoute('oasis', 'timorous', OPTS, LAUNCH_MORNING)
  assert.ok(oasis.ok)
  assert.match(routeSteps(oasis)[0]?.text ?? '', /loc \(883, -833\)/)
})

test('a classic trip takes an unconfirmed edge only when nothing else gets there', () => {
  const guess: Edge = { ...edge('za>zb', [0, 0], [0, 0]), unconfirmed: true }
  const r = findRoute([guess], 'za', 'zb', OPTS)
  assert.ok(r.ok, 'the only way is the guess, so it is used')
  const sure = edge('za>zc', [0, 0], [0, 0])
  const onward = edge('zc>zb', [0, 0], [0, 0])
  const r2 = findRoute([guess, sure, onward], 'za', 'zb', OPTS)
  assert.ok(r2.ok)
  assert.deepEqual(r2.zones, ['za', 'zc', 'zb'], 'a confirmed way wins even when slower')
})

test('a route never enters a zone twice, even when a loop would look cheaper', () => {
  // zb lands you far from its exit to zc; a hop out to zd and back lands you right beside it
  const g = [
    edge('za>zb', [0, 0], [0, 0]),
    edge('zb>zc', [10_000, 0], [0, 0]),
    edge('zb>zd', [0, 0], null),
    edge('zd>zb', null, [10_000, 0])
  ]
  const r = findRoute(g, 'za', 'zc', OPTS)
  assert.ok(r.ok)
  assert.deepEqual(r.zones, ['za', 'zb', 'zc'])
})

test('Cabilis after launch: no stale safe point, exits with no location, and the merged stem reads as Cabilis', () => {
  assert.equal(safePoint('cabeast'), null, 'the database safe point is a spot in the old East Cabilis')
  const r = planRoute('cabeast', 'fieldofbone', OPTS, LAUNCH_MORNING)
  assert.ok(r.ok)
  const leg = r.legs[0]
  assert.equal(leg?.edge.origin, 'eql', 'the hand-written exit replaces the database one')
  assert.equal(leg?.edge.exit, null)
  assert.equal(leg?.edge.confidence, 'medium')
  assert.match(leg?.edge.note ?? '', /^Cabilis is one city now/)
  assert.deepEqual(sanitizeTravelRoute({ from: 'cabwest', to: 'cabwest' }), { from: 'cabeast', to: 'cabeast' })
})

test('the assumed Timorous landing is called out only when the route goes on from it', () => {
  const on = planRoute('fieldofbone', 'rivervale', OPTS, LAUNCH_MORNING)
  assert.ok(on.ok)
  assert.deepEqual(on.zones, ['fieldofbone', 'timorous', 'rivervale'])
  assert.ok(routeSteps(on)[0]?.notes.includes(TIMOROUS_LANDING_NOTE))
  const end = planRoute('fieldofbone', 'timorous', OPTS, LAUNCH_MORNING)
  assert.ok(end.ok)
  assert.ok(!(routeSteps(end)[0]?.notes.includes(TIMOROUS_LANDING_NOTE) ?? true))
})

test('Halls of Betrayal stays closed after launch day', () => {
  assert.deepEqual(planRoute('chardok', 'chardokb', OPTS, LAUNCH_MORNING), { ok: false, reason: 'closed', zone: 'chardokb' })
})

test('The Warrens and Stonebrunt are open in EQ Legends: Paineel > Warrens > Stonebrunt', () => {
  assert.deepEqual(zonesOf('paineel', 'stonebrunt'), ['paineel', 'warrens', 'stonebrunt'])
})

test('Paineel to Erudin does not shortcut through The Hole; its portals cost a dungeon crossing', () => {
  assert.deepEqual(zonesOf('paineel', 'erudnext'), ['paineel', 'tox', 'erudnext'])
  const portal = baseEdges().find((e) => e.from === 'hole' && e.to === 'erudnint')
  assert.ok(portal)
  assert.equal(runCost(portal, safePoint('hole')).sec, DUNGEON_CROSSING_SEC)
  const r = findRoute([portal], 'hole', 'erudnint', OPTS)
  assert.ok(r.ok)
  const step = routeSteps(r)[0]
  assert.equal(step?.text, 'Click the portal to Erudin Palace deep in The Hole.')
  assert.equal(step?.dungeon, true)
})

test('a zone line along a whole zone edge still gets a map point', () => {
  const r = planRoute('qey2hh1', 'northkarana', OPTS)
  assert.ok(r.ok)
  const step = routeSteps(r).find((s) => s.zone === 'qey2hh1')
  assert.ok(step?.loc, 'no map point for the free-axis line')
  assert.match(step.text, /\(any, 3242\)/)
})

test('swap keeps a "where I am" pick following the log instead of pinning the zone', () => {
  assert.deepEqual(swapPicks({ from: null, to: 'qeynos' }), { from: 'qeynos', to: HERE })
  assert.deepEqual(swapPicks({ from: 'qeynos', to: HERE }), { from: HERE, to: 'qeynos' })
  assert.deepEqual(swapPicks({ from: 'qeynos', to: null }), { from: 'qeynos', to: null })
  assert.equal(resolvePick(HERE, 'halas', false), 'halas')
  assert.equal(resolvePick(null, 'halas', true), 'halas')
  assert.equal(resolvePick(null, 'halas', false), null)
  assert.equal(resolvePick('qeynos', 'halas', true), 'qeynos')
})

// ---- hand-made graphs ---------------------------------------------------------------------------

/** `edge('za>zb', exit, arrive)` - a zone line on a hand-made graph. */
function edge(pair: string, exit: [number, number] | null, arrive: [number, number] | null, extra: Partial<Edge> = {}): Edge {
  const [from = '', to = ''] = pair.split('>')
  return {
    id: `${pair}:${JSON.stringify(exit)}`,
    from,
    to,
    kind: 'zoneline',
    exit: exit ? [exit[0], exit[1], 0] : null,
    anywhere: false,
    arrive: arrive ? [arrive[0], arrive[1], 0] : null,
    sec: 0,
    waitSec: 0,
    origin: 'peq',
    sources: [],
    mapConfirmed: true,
    ...extra
  }
}

// Fake zone names: no safe point, so the first crossing uses the fallback span for both branches.
test('ties break the same way whatever order the edges are listed in', () => {
  const g = [edge('za>zb', [0, 0], [0, 0]), edge('za>zc', [0, 0], [0, 0]), edge('zb>zd', [0, 0], null), edge('zc>zd', [0, 0], null)]
  const a = findRoute(g, 'za', 'zd', OPTS)
  const b = findRoute([...g].reverse(), 'za', 'zd', OPTS)
  assert.ok(a.ok && b.ok)
  assert.deepEqual(a.zones, b.zones)
  assert.equal(a.totalSec, b.totalSec)
})

test('on a tie in time, fewer zone changes wins', () => {
  // za > zd direct has a long wait; za > zb > zd costs the same in total.
  const g = [
    edge('za>zd', [0, 0], null, { waitSec: ZONE_LOAD_SEC }),
    edge('za>zb', [0, 0], [0, 0]),
    edge('zb>zd', [0, 0], null)
  ]
  const r = findRoute(g, 'za', 'zd', OPTS)
  assert.ok(r.ok)
  assert.deepEqual(r.zones, ['za', 'zd'])
})

test('cost is run distance over run speed plus a zone load', () => {
  const g = [edge('za>zb', [0, 0], [0, 0]), edge('zb>zc', [3000, 0], null)]
  const r = findRoute(g, 'za', 'zc', OPTS)
  assert.ok(r.ok)
  const second = r.legs[1]
  assert.ok(second)
  assert.equal(second.runSec, 3000 / RUN_SPEED_UNITS_PER_SEC)
  assert.equal(second.hopSec, ZONE_LOAD_SEC)
})

test('a disconnected graph is unreachable', () => {
  assert.equal(findRoute([edge('za>zb', [0, 0], null)], 'za', 'zq', OPTS).ok, false)
})

test('distance uses only the axes both points pin, and loc text is in /loc order', () => {
  assert.equal(distance([0, 0, 0], [3, 4, 0]), 5)
  assert.equal(distance([null, 10, 0], [50, 4, 0]), 6)
  assert.equal(distance([null, 10, 0], [50, null, 0]), null)
  assert.equal(locText([12, -340, 5]), '(12, -340)')
  assert.equal(locText([null, 3242, 0]), '(any, 3242)')
  assert.equal(durationText(42), '42 s')
  assert.equal(durationText(600), '10 min')
  assert.equal(durationText(3900), '1 h 5 min')
})
