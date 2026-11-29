// The Travel tab's zone graph: data integrity for the generated zone lines and the hand-authored
// EQ Legends edges (shared/travel/).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ZONES } from '../src/shared/zones'
import { baseEdges, buildEdges, closedZone, safePoint, ZONE_LINES } from '../src/shared/travel/graph'
import { DRUID_PORTS, EQL_EDGES, KUNARK_NOT_YET, LINE_NOTES, WIZARD_PORTS } from '../src/shared/travel/eqlEdges'
import { DEFAULT_TRAVEL_OPTIONS } from '../src/shared/travel/options'

const SHORTS = new Set(ZONES.map((z) => z.short))

test('every generated line joins two zones in zones.ts, and none loops to itself', () => {
  assert.ok(ZONE_LINES.lines.length > 300, `only ${String(ZONE_LINES.lines.length)} zone lines`)
  for (const l of ZONE_LINES.lines) {
    assert.ok(SHORTS.has(l.from), `${l.from} is not a zones.ts short`)
    assert.ok(SHORTS.has(l.to), `${l.to} is not a zones.ts short`)
    assert.notEqual(l.from, l.to, `${l.from} loops to itself`)
  }
})

test('every hand-authored edge joins two zones in zones.ts, has sources, and none loops', () => {
  for (const e of EQL_EDGES) {
    assert.ok(SHORTS.has(e.from) && SHORTS.has(e.to), `${e.from} > ${e.to}`)
    assert.notEqual(e.from, e.to)
    assert.ok(e.sources.length > 0, `${e.from} > ${e.to} cites nothing`)
    assert.ok(['high', 'medium', 'low'].includes(e.confidence))
  }
  for (const key of Object.keys(LINE_NOTES)) {
    const [from, to] = key.split('>')
    assert.ok(SHORTS.has(from ?? '') && SHORTS.has(to ?? ''), key)
  }
  for (const p of [...WIZARD_PORTS, ...DRUID_PORTS]) assert.ok(SHORTS.has(p), p)
})

test('the built graph, with every option on, keeps the same invariants and unique ids', () => {
  const all = { ...DEFAULT_TRAVEL_OPTIONS, gate: true, bind: 'qeynos', origin: true, home: 'freportn', wizardPorts: true, druidPorts: true }
  const edges = buildEdges(all)
  const ids = new Set<string>()
  for (const e of edges) {
    assert.ok(SHORTS.has(e.from) && SHORTS.has(e.to), e.id)
    assert.notEqual(e.from, e.to, e.id)
    assert.ok(!ids.has(e.id), `duplicate id ${e.id}`)
    ids.add(e.id)
    assert.ok(e.sec >= 0 && e.waitSec >= 0)
  }
})

test('no player ports and no self travel unless asked: the default graph has none', () => {
  const kinds = new Set(buildEdges(DEFAULT_TRAVEL_OPTIONS).map((e) => e.kind))
  for (const k of ['gate', 'origin', 'selfport']) assert.ok(!kinds.has(k as never), `${k} is on by default`)
})

test('a hand-authored pair replaces the database lines for that pair', () => {
  const edges = baseEdges()
  const butcherOot = edges.filter((e) => e.from === 'butcher' && e.to === 'oot')
  assert.ok(butcherOot.length > 0)
  for (const e of butcherOot) assert.equal(e.origin, 'eql', `${e.id} is the database's dock line`)
})

test('the six translocators are all there, both ways where the wiki says so', () => {
  const ports = EQL_EDGES.filter((e) => e.kind === 'npcport').map((e) => `${e.from}>${e.to}`)
  for (const p of ['erudnext>erudsxing', 'erudsxing>qeynos', 'qeynos>freporte', 'freporte>oot', 'oot>butcher', 'butcher>oot', 'freporte>qeynos']) {
    assert.ok(ports.includes(p), p)
  }
})

test('EQ Legends zones are joined to the world: New Sebilis, Lake Nerius, the Undercrofts, Kerra Isle', () => {
  const pairs = new Set(baseEdges().map((e) => `${e.from}>${e.to}`))
  for (const p of ['nro>newsebexp', 'newsebexp>nro', 'nektulos>lakenerius', 'lakenerius>nektrunder', 'nektrunder>lakenerius', 'tox>kerraridge', 'kerraridge>tox']) {
    assert.ok(pairs.has(p), p)
  }
})

test('closed zones: Velious, Kunark (no entrance yet) and the Luclin and PoP hubs; Warrens and Stonebrunt open', () => {
  assert.notEqual(closedZone('kael'), null)
  assert.equal(closedZone('cabeast')?.reason, KUNARK_NOT_YET)
  assert.notEqual(closedZone('poknowledge'), null)
  assert.equal(closedZone('qeynos'), null)
  assert.equal(closedZone('warrens'), null)
  assert.equal(closedZone('stonebrunt'), null)
})

test('no edge enters Kunark from an open zone (so the Kunark toggle stays disabled)', () => {
  const kunark = new Set(ZONES.filter((z) => z.era === 'kunark').map((z) => z.short))
  const into = baseEdges().filter((e) => kunark.has(e.to) && !kunark.has(e.from) && closedZone(e.from) === null)
  assert.deepEqual(into.map((e) => e.id), [])
})

test('the generator dropped the stray lines: deny list, one-way strays and the Timorous Deep hub', () => {
  const pairs = new Set(ZONE_LINES.lines.map((l) => `${l.from}>${l.to}`))
  for (const p of ['lfaydark>neriakc', 'ecommons>kithicor', 'neriakc>lfaydark', 'qcat>tox']) assert.ok(!pairs.has(p), p)
  const hub = ZONE_LINES.lines.filter((l) => l.from === 'timorous' && l.exit && Math.hypot((l.exit[0] ?? 0) + 12250, (l.exit[1] ?? 0) - 4370) < 400)
  assert.deepEqual(hub, [])
})

test('every located line is drawn on the map or has a line back (no lone one-way strays)', () => {
  const pairs = new Set(ZONE_LINES.lines.map((l) => `${l.from}>${l.to}`))
  for (const l of ZONE_LINES.lines) {
    if (l.exit === null || l.mapConfirmed || LINE_NOTES[`${l.from}>${l.to}`]) continue
    assert.ok(pairs.has(`${l.to}>${l.from}`), `${l.from}>${l.to} is a lone one-way line`)
  }
})

test('a line that leaves an axis free carries a full map point', () => {
  for (const l of ZONE_LINES.lines) {
    if (!l.exit || (l.exit[0] !== null && l.exit[1] !== null)) continue
    assert.ok(l.mark && l.mark[0] !== null && l.mark[1] !== null, `${l.from}>${l.to}`)
  }
})

test('the Erud\'s Crossing boat runs to Erudin too, and EQ Legends zones have safe points', () => {
  assert.ok(EQL_EDGES.some((e) => e.kind === 'boat' && e.from === 'erudsxing' && e.to === 'erudnext'))
  for (const z of ['lakenerius', 'nektrunder', 'newsebexp']) assert.notEqual(safePoint(z), null, z)
})

test('every zone with lines has a span, and spans are sane', () => {
  for (const l of ZONE_LINES.lines) assert.ok((ZONE_LINES.span[l.from] ?? 0) >= 500, l.from)
})
