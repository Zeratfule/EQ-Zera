/**
 * Generate `src/shared/travel/zoneLines.json` - the Travel tab's zone lines and zoning doors.
 *
 *   npx tsx scripts/gen-travel-graph.mts --sql <dir>/peq-dump/create_tables_content.sql [--maps <dir>]...
 *
 * SOURCE. The ProjectEQ (PEQ) database dump the EQEmu project publishes (https://db.eqemu.dev/latest,
 * a zip holding `peq-dump/create_tables_content.sql`). Download and unzip it into an EMPTY
 * scratch folder yourself; this script never fetches, never executes the dump and never loads it
 * into a database. It streams the file and tokenizes three tables by hand (scripts/sources/peqSql.ts):
 *   - `zone`        zone id -> short name, and each zone's safe point
 *   - `zone_points` the zone lines: from zone + location, target zone id + landing location
 *   - `doors`       clickable objects whose `dest_zone` is another zone
 * Rows are kept when both ends are zones in src/shared/zones.ts, they are the base version (0),
 * carry no event content flag, and are valid at PEQ expansion 1 (The Ruins of Kunark) - EQ Legends
 * is the classic world with Kunark arriving.
 *
 * CROSS-CHECK. Each `--maps` folder (the game's own `maps` folder, its `Brewall` pack) is read READ
 * ONLY for zone-line labels (`to_Qeynos_Hills`). A database line whose from-zone map labels a line to
 * the same zone is `mapConfirmed`; a database line with no location takes the label's location. The
 * run prints both disagreement lists so a human can read them.
 *
 * Output is sorted and carries no timestamp, so a re-run over the same dump is byte-identical.
 */
import { writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'
import { ZONES } from '../src/shared/zones'
import { LINE_NOTES } from '../src/shared/travel/eqlEdges'
import type { Pt, ZoneLine, ZoneLineData } from '../src/shared/travel/types'
import { num, readTables, str, type SqlRow } from './sources/peqSql'
import { readZoneLabels, unresolvedLabels, type ZoneLabel } from './sources/mapZoneLabels'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(resolve(HERE, '..'), 'src/shared/travel/zoneLines.json')
/** PEQ's expansion numbering: 0 classic, 1 Kunark, 2 Velious. */
const EXPANSION = 1
/** The database's "keep the player's coordinate on this axis" / "any value on this axis". */
const ANY = 999999
/** Two exits of one pair closer than this (game units) are the same zone line. */
const SAME_EXIT = 150
/** A map label further than this from a database exit does not confirm it; also a pointless zone's span. */
const DEFAULT_SPAN = 1500
/** No crossing is estimated shorter than this (points clustered at one door would read as zero). */
const MIN_SPAN = 500

function args(name: string): string[] {
  const out: string[] = []
  process.argv.forEach((a, i) => {
    const v = process.argv[i + 1]
    if (a === name && v !== undefined) out.push(v)
  })
  return out
}

/** A row is live content at `EXPANSION`, base version, no event flag. */
function inEra(row: SqlRow): boolean {
  const min = num(row, 'min_expansion', -1)
  const max = num(row, 'max_expansion', -1)
  if (min !== -1 && min > EXPANSION) return false
  if (max !== -1 && max < EXPANSION) return false
  return num(row, 'version') === 0 && str(row, 'content_flags') === ''
}

function axis(v: number): number | null {
  return v === ANY || !Number.isFinite(v) ? null : Math.round(v)
}

/**
 * /loc order: ns = the database's y, ew = its x. A point at y = x = 0 is "no location": the
 * database leaves the client to place that zone line by its number.
 */
function pt(y: number, x: number, z: number): Pt | null {
  if (y === 0 && x === 0) return null
  const p: Pt = [axis(y), axis(x), axis(z)]
  return p[0] === null && p[1] === null ? null : p
}

function near(a: Pt | null, b: Pt | null, within: number): boolean {
  if (!a || !b) return a === b
  const dn = a[0] !== null && b[0] !== null ? a[0] - b[0] : 0
  const de = a[1] !== null && b[1] !== null ? a[1] - b[1] : 0
  return Math.hypot(dn, de) < within
}

function zoneIds(rows: readonly SqlRow[], known: ReadonlySet<string>): { byId: Map<number, string>; safe: Record<string, Pt> } {
  const byId = new Map<number, string>()
  const safe: Record<string, Pt> = {}
  for (const r of rows) {
    const short = str(r, 'short_name')
    if (num(r, 'version') !== 0 || !known.has(short)) continue
    byId.set(num(r, 'zoneidnumber'), short)
    safe[short] = [Math.round(num(r, 'safe_y')), Math.round(num(r, 'safe_x')), Math.round(num(r, 'safe_z'))]
  }
  return { byId, safe }
}

function zonePointLines(rows: readonly SqlRow[], byId: ReadonlyMap<number, string>, known: ReadonlySet<string>): ZoneLine[] {
  const out: ZoneLine[] = []
  for (const r of rows) {
    const from = str(r, 'zone')
    const to = byId.get(num(r, 'target_zone_id'))
    if (!inEra(r) || !known.has(from) || to === undefined || to === from) continue
    const exit = pt(num(r, 'y'), num(r, 'x'), num(r, 'z'))
    let arrive = pt(num(r, 'target_y'), num(r, 'target_x'), num(r, 'target_z'))
    // "keep this axis": the landing takes the exit's own coordinate on it, when the exit has one
    if (arrive && exit) arrive = [arrive[0] ?? exit[0], arrive[1] ?? exit[1], arrive[2]]
    out.push({ from, to, kind: 'zoneline', exit, arrive, exitFrom: exit ? 'peq' : 'none', mapConfirmed: false })
  }
  return out
}

function doorLines(rows: readonly SqlRow[], known: ReadonlySet<string>): ZoneLine[] {
  const out: ZoneLine[] = []
  for (const r of rows) {
    const from = str(r, 'zone')
    const to = str(r, 'dest_zone')
    if (!inEra(r) || !known.has(from) || !known.has(to) || to === from) continue
    const exit = pt(num(r, 'pos_y'), num(r, 'pos_x'), num(r, 'pos_z'))
    const arrive = pt(num(r, 'dest_y'), num(r, 'dest_x'), num(r, 'dest_z'))
    out.push({ from, to, kind: 'door', exit, arrive, exitFrom: exit ? 'peq' : 'none', mapConfirmed: false })
  }
  return out
}

/** One line per distinct exit of a pair: the database lists a wide zone line as many points. */
function dedupe(lines: readonly ZoneLine[]): ZoneLine[] {
  const out: ZoneLine[] = []
  for (const l of lines) {
    const dup = out.find((o) => o.from === l.from && o.to === l.to && o.kind === l.kind && near(o.exit, l.exit, SAME_EXIT))
    if (!dup) out.push(l)
  }
  return out
}

function labelOf(l: ZoneLine, labels: readonly ZoneLabel[]): ZoneLabel | undefined {
  const mine = labels.filter((b) => b.from === l.from && b.to === l.to)
  if (!l.exit) return mine[0]
  return mine.find((b) => near(l.exit, [b.ns, b.ew, b.z], DEFAULT_SPAN)) ?? mine[0]
}

function applyLabels(lines: ZoneLine[], labels: readonly ZoneLabel[]): void {
  for (const l of lines) {
    const label = labelOf(l, labels)
    if (!label) continue
    l.mapConfirmed = true
    if (!l.exit) {
      l.exit = [Math.round(label.ns), Math.round(label.ew), Math.round(label.z)]
      l.exitFrom = 'map'
    }
  }
}

/**
 * Drop what a walker cannot use and nothing else vouches for:
 *   - a line with no location when the same pair has a located one (the database's client-side
 *     duplicate of a line it also places; kept, it reads as a free shortcut);
 *   - a line with no location that the map does not label either, unless eqlEdges.ts LINE_NOTES
 *     describes it (The Hole's portals, the Plane of Sky fall);
 *   - a door the from-zone's map does not label (PEQ's `qcat > tox` and `neriakc > lfaydark` are
 *     not classic connections, and the EQ Legends maps do not draw them).
 */
function prune(lines: readonly ZoneLine[], labelled: ReadonlySet<string>): { kept: ZoneLine[]; dropped: string[] } {
  const located = new Set(lines.filter((l) => l.exit !== null).map((l) => `${l.from}>${l.to}`))
  const kept: ZoneLine[] = []
  const dropped: string[] = []
  for (const l of lines) {
    const pair = `${l.from}>${l.to}`
    const vouched = LINE_NOTES[pair] !== undefined
    const unplaced = l.exit === null && (located.has(pair) || (!l.mapConfirmed && !vouched))
    const strayDoor = l.kind === 'door' && !l.mapConfirmed && !vouched && labelled.has(l.from)
    if (unplaced || strayDoor) dropped.push(`${pair}:${l.kind}`)
    else kept.push(l)
  }
  return { kept, dropped }
}

/** Median distance between the known places in each zone (safe point + exits + landings). */
function spans(lines: readonly ZoneLine[], safe: Record<string, Pt>): Record<string, number> {
  const pts = new Map<string, Pt[]>()
  const add = (z: string, p: Pt | null): void => {
    if (p?.[0] !== null && p?.[1] !== null && p) pts.set(z, [...(pts.get(z) ?? []), p])
  }
  for (const [z, p] of Object.entries(safe)) add(z, p)
  for (const l of lines) {
    add(l.from, l.exit)
    add(l.to, l.arrive)
  }
  const out: Record<string, number> = {}
  for (const [z, list] of [...pts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const d: number[] = []
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => d.push(Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0)))))
    d.sort((a, b) => a - b)
    out[z] = Math.max(MIN_SPAN, Math.round(d[Math.floor(d.length / 2)] ?? DEFAULT_SPAN))
  }
  return out
}

function report(lines: readonly ZoneLine[], labels: readonly ZoneLabel[], dirs: readonly string[], shorts: readonly string[]): void {
  const pairs = new Set(lines.map((l) => `${l.from}>${l.to}`))
  const labelPairs = new Set(labels.map((b) => `${b.from}>${b.to}`))
  const labelled = new Set(labels.map((b) => b.from))
  const unconfirmed = [...pairs].filter((p) => !labelPairs.has(p) && labelled.has(p.split('>')[0] ?? ''))
  const mapOnly = [...labelPairs].filter((p) => !pairs.has(p))
  console.log(`lines ${String(lines.length)} (${String(pairs.size)} zone pairs), map-confirmed ${String(lines.filter((l) => l.mapConfirmed).length)}`)
  console.log(`exit from map label ${String(lines.filter((l) => l.exitFrom === 'map').length)}, no exit ${String(lines.filter((l) => l.exitFrom === 'none').length)}`)
  console.log(`database pairs the from-map does not label (${String(unconfirmed.length)}): ${unconfirmed.sort().join(' ')}`)
  console.log(`map-labelled pairs the database lacks (${String(mapOnly.length)}): ${mapOnly.sort().join(' ')}`)
  const unresolved = unresolvedLabels(dirs, shorts)
  console.log(`unresolved label names: ${[...unresolved.entries()].map(([z, n]) => `${z}:${[...new Set(n)].join('|')}`).join('; ')}`)
}

/** One line per zone line, so a re-run diffs line by line. */
function serialize(data: ZoneLineData): string {
  const { lines, ...head } = data
  const top = JSON.stringify(head).slice(0, -1)
  return `${top},"lines":[\n${lines.map((l) => `  ${JSON.stringify(l)}`).join(',\n')}\n]}\n`
}

async function main(): Promise<void> {
  const sql = args('--sql')[0]
  if (sql === undefined) throw new Error('usage: gen-travel-graph.mts --sql <create_tables_content.sql> [--maps <dir>]...')
  const dirs = args('--maps')
  const shorts = ZONES.map((z) => z.short)
  const known = new Set(shorts)
  const tables = await readTables(sql, ['zone', 'zone_points', 'doors'])
  const { byId, safe } = zoneIds(tables.get('zone') ?? [], known)
  const all = dedupe([...zonePointLines(tables.get('zone_points') ?? [], byId, known), ...doorLines(tables.get('doors') ?? [], known)])
  const labels = readZoneLabels(dirs, shorts)
  applyLabels(all, labels)
  const { kept: lines, dropped } = prune(all, new Set(labels.map((b) => b.from)))
  console.log(`dropped (${String(dropped.length)}): ${dropped.sort().join(' ')}`)
  lines.sort((a, b) => `${a.from}>${a.to}>${a.kind}`.localeCompare(`${b.from}>${b.to}>${b.kind}`) || JSON.stringify(a.exit).localeCompare(JSON.stringify(b.exit)))
  report(lines, labels, dirs, shorts)
  const data: ZoneLineData = {
    source: 'ProjectEQ database (EQEmu), zone_points and doors tables, cross-checked against map-file zone-line labels',
    expansion: EXPANSION,
    safe: Object.fromEntries(Object.entries(safe).sort(([a], [b]) => a.localeCompare(b))),
    span: spans(lines, safe),
    lines
  }
  writeFileSync(OUT, serialize(data))
  console.log(`wrote ${OUT}`)
}

await main()
