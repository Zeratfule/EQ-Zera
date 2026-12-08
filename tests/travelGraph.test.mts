// The Travel tab's zone graph: data integrity for the generated zone lines and the hand-authored
// EQ Legends edges (shared/travel/).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ZONES } from '../src/shared/zones'
import { baseEdges, buildEdges, closedZone, safePoint, SPECIAL_EDGES, ZONE_LINES } from '../src/shared/travel/graph'
import { DRUID_PORTS, EQL_EDGES, KUNARK_OPENS, LINE_NOTES, WIZARD_PORTS } from '../src/shared/travel/eqlEdges'
import {
  CLIENT_MAP_1201,
  KUNARK_EDGES,
  KUNARK_TOGGLE_AFTER,
  KUNARK_TOGGLE_BEFORE,
  kunarkToggleText,
  RETIRED_ZONES,
  UNCONFIRMED_NOTE
} from '../src/shared/travel/kunarkEdges'
import { DEFAULT_TRAVEL_OPTIONS } from '../src/shared/travel/options'
import { zonePicks } from '../src/shared/travel/zonePicks'

const SHORTS = new Set(ZONES.map((z) => z.short))
/** Local-time instants on each side of Rulers of Kunark (2026-12-08, a local day). */
const PRE_LAUNCH = new Date(2026, 11, 3, 12).getTime()
const LAUNCH_MORNING = new Date(2026, 11, 8, 0, 1).getTime()

test('every generated line joins two zones in zones.ts (or a retired one), and none loops to itself', () => {
  assert.ok(ZONE_LINES.lines.length > 300, `only ${String(ZONE_LINES.lines.length)} zone lines`)
  const known = (z: string): boolean => SHORTS.has(z) || RETIRED_ZONES.has(z)
  for (const l of ZONE_LINES.lines) {
    assert.ok(known(l.from), `${l.from} is not a zones.ts short`)
    assert.ok(known(l.to), `${l.to} is not a zones.ts short`)
    assert.notEqual(l.from, l.to, `${l.from} loops to itself`)
  }
})

test('a retired zone (Cabilis West, merged into Cabilis) leaves no edge in the graph', () => {
  for (const z of RETIRED_ZONES) assert.ok(!SHORTS.has(z), `${z} is retired but still a zones.ts row`)
  const left = baseEdges().filter((e) => RETIRED_ZONES.has(e.from) || RETIRED_ZONES.has(e.to))
  assert.deepEqual(
    left.map((e) => e.id),
    []
  )
})

test('every hand-authored edge joins two zones in zones.ts, has sources, and none loops', () => {
  for (const e of SPECIAL_EDGES) {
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

test('closed zones: Velious, Kunark before launch and the Luclin and PoP hubs; Warrens and Stonebrunt open', () => {
  assert.notEqual(closedZone('kael', PRE_LAUNCH), null)
  assert.equal(closedZone('cabeast', PRE_LAUNCH)?.reason, KUNARK_OPENS)
  assert.notEqual(closedZone('poknowledge', PRE_LAUNCH), null)
  assert.equal(closedZone('qeynos', PRE_LAUNCH), null)
  assert.equal(closedZone('warrens', PRE_LAUNCH), null)
  assert.equal(closedZone('stonebrunt', PRE_LAUNCH), null)
})

test('on launch day every Kunark zone opens by the date alone; Velious, the hubs and Halls of Betrayal stay shut', () => {
  for (const z of ZONES.filter((e) => e.era === 'kunark')) {
    assert.notEqual(closedZone(z.short, PRE_LAUNCH), null, `${z.short} open before launch`)
    assert.equal(closedZone(z.short, LAUNCH_MORNING), null, `${z.short} still closed on launch day`)
  }
  for (const z of ['kael', 'poknowledge', 'chardokb']) assert.notEqual(closedZone(z, LAUNCH_MORNING), null, z)
  assert.ok(ZONES.some((z) => z.short === 'veksar' && z.era === 'kunark'), 'Veksar opens with Kunark')
})

test('every edge into Kunark from an open zone is gated: its destination is closed before launch', () => {
  const kunark = new Set(ZONES.filter((z) => z.era === 'kunark').map((z) => z.short))
  const into = baseEdges().filter((e) => kunark.has(e.to) && !kunark.has(e.from) && closedZone(e.from, PRE_LAUNCH) === null)
  assert.ok(into.length > 0, 'the Kunark entrances are in the graph ahead of launch')
  for (const e of into) assert.notEqual(closedZone(e.to, PRE_LAUNCH), null, e.id)
})

test('the Kunark edges cite the patched map or say what else they rest on', () => {
  for (const e of KUNARK_EDGES) {
    const cites = e.sources.map((s) => s.label)
    const inferred = e.confidence === 'low'
    assert.ok(cites.includes(CLIENT_MAP_1201.label) || e.note !== undefined, `${e.from}>${e.to} has no patched-map source and no note`)
    if (inferred) assert.ok(e.unconfirmed === true && e.note === UNCONFIRMED_NOTE, `${e.from}>${e.to} is low confidence but not marked unconfirmed`)
  }
})

test('the Timorous Deep hub: twelve one-way city lines, located, from the patched map', () => {
  const hub = KUNARK_EDGES.filter((e) => e.from === 'timorous' && e.kind === 'zoneline')
  assert.deepEqual(
    hub.map((e) => e.to).sort(),
    ['akanon', 'cabeast', 'erudnext', 'felwithea', 'freporte', 'gfaydark', 'grobb', 'halas', 'kaladima', 'neriakb', 'oggok', 'rivervale']
  )
  for (const e of hub) {
    assert.ok(e.at && Math.hypot((e.at[0] ?? 0) + 12250, (e.at[1] ?? 0) - 4370) < 400, `${e.to} line is not at the hub`)
    assert.match(e.note ?? '', /One way/)
    // no line back from the city: none of the cities' maps changed in the patch
    assert.ok(!SPECIAL_EDGES.some((b) => b.from === e.to && b.to === 'timorous' && b.kind === 'zoneline'), e.to)
  }
})

test('the Kunark translocators run both ways, and the two ways in are confirmed on the dock maps', () => {
  const ports = KUNARK_EDGES.filter((e) => e.kind === 'npcport')
  const pairs = new Set(ports.map((e) => `${e.from}>${e.to}`))
  for (const p of ['fieldofbone>timorous', 'timorous>fieldofbone', 'timorous>butcher', 'timorous>oasis', 'butcher>timorous', 'oasis>timorous']) {
    assert.ok(pairs.has(p), p)
  }
  // Butcherblock and the Oasis of Marr: drawn on the 2026-12-07 maps and used on launch day
  for (const e of ports.filter((p) => p.to === 'timorous' && p.from !== 'fieldofbone')) {
    assert.equal(e.confidence, 'high', `${e.from}>timorous`)
    assert.equal(e.unconfirmed, undefined, `${e.from}>timorous`)
    assert.ok(e.at !== undefined && e.arrive !== undefined, `${e.from}>timorous is located at both ends`)
  }
  const lines = new Set(KUNARK_EDGES.filter((e) => e.kind === 'zoneline').map((e) => `${e.from}>${e.to}`))
  for (const p of ['veeshan>freporte', 'lakeofillomen>veksar', 'veksar>lakeofillomen', 'warslikswood>cabeast', 'lakeofillomen>cabeast']) assert.ok(lines.has(p), p)
})

test('the Kunark toggle and picks follow the date', () => {
  assert.equal(kunarkToggleText(PRE_LAUNCH), KUNARK_TOGGLE_BEFORE)
  assert.equal(kunarkToggleText(LAUNCH_MORNING), KUNARK_TOGGLE_AFTER)
  for (const t of [KUNARK_TOGGLE_BEFORE, KUNARK_TOGGLE_AFTER]) assert.match(t, /game maps in the Dec 1 patch/)
  const cab = (now: number): string | null | undefined => zonePicks(now).find((p) => p.short === 'cabeast')?.closed
  assert.equal(cab(PRE_LAUNCH), KUNARK_OPENS)
  assert.equal(cab(LAUNCH_MORNING), null)
  assert.notEqual(zonePicks(LAUNCH_MORNING).find((p) => p.short === 'chardokb')?.closed ?? null, null)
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
