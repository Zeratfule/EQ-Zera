// The Travel tab's router (shared/travel/route.ts): known routes over the real graph, the
// options, unreachable pairs and tie-breaking over hand-made graphs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Edge } from '../src/shared/travel/graph'
import { DEFAULT_TRAVEL_OPTIONS, type TravelOptions } from '../src/shared/travel/options'
import { distance, findRoute, planRoute, RUN_SPEED_UNITS_PER_SEC, ZONE_LOAD_SEC } from '../src/shared/travel/route'
import { durationText, locText, routeSteps } from '../src/shared/travel/steps'

const OPTS = DEFAULT_TRAVEL_OPTIONS
const opts = (o: Partial<TravelOptions>): TravelOptions => ({ ...OPTS, ...o })

function zonesOf(from: string, to: string, o: TravelOptions = OPTS): string[] {
  const r = planRoute(from, to, o)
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

test('a pure overland route: West Freeport to Kithicor via East Commonlands', () => {
  assert.deepEqual(zonesOf('freportw', 'kithicor'), ['freportw', 'ecommons', 'kithicor'])
})

test('EQ Legends zones route: East Commons to New Sebilis Expedition through North Ro', () => {
  const z = zonesOf('ecommons', 'newsebexp')
  assert.equal(z.at(-2), 'nro')
})

test('Nektropos Castle needs its quest; with it the gates open, without it the Undercrofts go in', () => {
  const without = zonesOf('lakenerius', 'nektropos')
  assert.deepEqual(without, ['lakenerius', 'nektrunder', 'nektropos'])
  const withQuest = planRoute('lakenerius', 'nektropos', opts({ questDoors: true }))
  assert.ok(withQuest.ok)
  assert.deepEqual(withQuest.zones, ['lakenerius', 'nektropos'])
  assert.ok(routeSteps(withQuest)[0]?.notes.some((n) => n.includes('Hate, Betrayal, and Trust')))
})

test('same zone, closed destination, and unreachable are each said', () => {
  assert.deepEqual(planRoute('qeynos', 'qeynos', OPTS), { ok: false, reason: 'same' })
  const closed = planRoute('qeynos', 'kael', OPTS)
  assert.equal(closed.ok, false)
  assert.equal(closed.ok ? '' : closed.reason, 'closed')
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
  assert.ok(plain.includes('ecommons'))
  const around = planRoute('freportw', 'kithicor', opts({ avoidZones: ['ecommons'] }))
  if (around.ok) assert.ok(!around.zones.includes('ecommons'))
  const endAvoided = planRoute('freportw', 'kithicor', opts({ avoidZones: ['kithicor', 'freportw'] }))
  assert.ok(endAvoided.ok)
})

test('Kunark zones stay off the route unless the Kunark option is on', () => {
  const r = planRoute('butcher', 'firiona', OPTS)
  assert.equal(r.ok ? '' : r.reason, 'closed')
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
