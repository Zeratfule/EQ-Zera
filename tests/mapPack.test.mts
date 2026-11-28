// mapPack.test.mts - the in-game map pack: what it says (shared/mapPackLabels.ts, mapPackLayout.ts)
// and how it is written and taken back (src/main/mapPack/files.ts, manifest.ts).
//
// Every write here goes to a TEMP folder; nothing touches the real game install.
//
// CLAIMS:
//   1. The coordinate transform is the Maps tab's `mapFromLoc`, exactly.
//   2. Labels are escaped to the shipped shape: ASCII, no commas, underscores, capped.
//   3. Colours are the documented eqmaps.info conventions (map-viewer.md section 2.4).
//   4. A written file parses back, through the app's own map parser, to the same points.
//   5. The named-mob join is the Mobs tab's `mobsInZone`, narrowed and nothing else.
//   6. Against the REAL catalogs: NOTABLE only - invariants and floors, never frozen totals (the
//      wiki is re-scraped; AGENTS.md "Frozen numbers rot"): loot labels have loot, rare labels a
//      stated chance below 100%, no generic or town-service NPC is a mob label, no "a_/an_" quest
//      NPC, one label per name per cluster, every label well formed.
//   7. Layout: what the shipped map has and what falls off it is dropped; different names at one
//      spot are ONE label; the kinds switched off are not written, while their counts still show.
//   8. Disk: only `<zone>_3.txt`; an empty one adopted with a backup; a foreign one skipped;
//      idempotent; a removed or changed file noticed; Remove takes back exactly our bytes.
//   9. Failure paths (review of c89953c): an update that dies part-way leaves every file owned
//      (journal); a tampered or corrupt manifest is never acted on and never deleted while unresolved;
//      a maps folder spelled differently is the same folder; another folder's manifest is refused;
//      a leftover temp file of ours is swept, nobody else's is.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import mobsJson from '../src/renderer/src/data/eqlegends/mobs.json'
import questsJson from '../src/renderer/src/data/eqlegends/quests.json'
import {
  CLUSTER_RADIUS,
  MAX_LABEL,
  candidateLabels,
  collapseClusters,
  isNamedMob,
  isServiceNpc,
  labelText,
  levelSuffix,
  mapPointFromLoc,
  nameKey,
  placedMobs,
  type PackLabel
} from '../src/shared/mapPackLabels.ts'
import { ALREADY_ON_MAP_RADIUS, PACK_STYLE, fitToMap, layoutZone, mergeSpots, mergedText, packFileText, pointLine } from '../src/shared/mapPackLayout.ts'
import { DEFAULT_MAP_PACK_CATEGORIES, DEFAULT_MAP_PACK_PREFS, mergeMapPackPrefs, type MapPackCategories } from '../src/shared/mapPack.ts'
import { entriesHere, inspectInstalled, installPack, planPack, removePack } from '../src/main/mapPack/files.ts'
import { BACKUP_DIR, MANIFEST_FILE, USERDATA_DIR, manifestPath, readManifest, sameDir, type Manifest } from '../src/main/mapPack/manifest.ts'
import { parseMapText } from '../src/main/maps/parseMap.ts'
import { mapFromLoc } from '../src/renderer/src/features/maps/mapGeometry.ts'
import { mobsInZone } from '../src/renderer/src/features/mobs/mobZone.ts'
import { MAP_PACK_DISCLAIMER, GAME_FILE_DISCLAIMER_TITLE } from '../src/shared/gameModsDisclaimer.ts'
import { ZONES } from '../src/shared/zones.ts'
import type { MobData, MobEntry } from '../src/shared/mobTypes.ts'
import type { QuestData } from '../src/shared/types.ts'

const MOBS = (mobsJson as unknown as MobData).mobs
const QUESTS = (questsJson as unknown as QuestData).quests
const ALL = DEFAULT_MAP_PACK_CATEGORIES

// ---- 1-4: the pure pieces ------------------------------------------------------------------

test('the /loc transform is the Maps tab mapFromLoc, exactly', () => {
  for (const loc of [{ ns: 155, ew: -411, z: 15 }, { ns: -90, ew: 287, z: 127 }, { ns: 1469.5, ew: -190.25, z: -3 }]) {
    assert.deepEqual(mapPointFromLoc(loc), mapFromLoc(loc))
  }
  assert.deepEqual(mapPointFromLoc({ ns: 155, ew: -411, z: 15 }), { x: 411, y: -155, z: 15 }, 'Yther Ore, map-viewer.md section 2.1')
  assert.ok(!Object.is(mapPointFromLoc({ ns: 0, ew: 0 }).x, -0), '-0 never reaches a file')
})

test('labels are escaped to the shipped shape', () => {
  assert.equal(labelText('Lord Nagafen'), 'Lord_Nagafen')
  assert.equal(labelText('Draton`ra, Master of the Void'), 'Draton`ra_Master_of_the_Void')
  assert.equal(labelText('  Café   Owner\t'), 'Cafe_Owner')
  assert.equal(labelText('Fröd\u0000\u001f'), 'Frod')
  assert.equal(labelText('x'.repeat(80)).length, MAX_LABEL)
  assert.equal(labelText(`${'a '.repeat(23)}bc`).endsWith('_'), false)
  assert.equal(labelText(' , '), '')
})

test('named, service, levels and colours follow EverQuest and eqmaps.info conventions', () => {
  for (const n of ['Lord Nagafen', 'The Avatar of War', 'Captain Tillin']) assert.ok(isNamedMob(n), n)
  for (const n of ['a gnoll', 'an orc pawn', 'A Alchemist`s Acolyte']) assert.ok(!isNamedMob(n), n)
  for (const n of ['Guard Weltin', 'Senior Guard Icemead', 'Merchant Ulla', 'Banker Tom', 'Innkeep Sara', 'Trooper Bob', 'Toma the Merchant']) assert.ok(isServiceNpc(n), n)
  for (const n of ['Lord Nagafen', 'Lieutenant Arathur', 'Warden of Fire']) assert.ok(!isServiceNpc(n), n)
  assert.equal(levelSuffix('56'), '(56)')
  assert.equal(levelSuffix('2 - 4'), '(2-4)')
  assert.equal(levelSuffix('~53'), '(53)')
  assert.equal(levelSuffix('?'), '')
  assert.deepEqual(PACK_STYLE.loot, { r: 127, g: 64, b: 0, size: 2 }, 'Named')
  assert.deepEqual(PACK_STYLE.rare, PACK_STYLE.loot, 'a rare spawn is a named mob too')
  assert.deepEqual(PACK_STYLE.quest, { r: 0, g: 127, b: 127, size: 2 }, 'Quest giver')
  assert.deepEqual(PACK_STYLE.ground, { r: 0, g: 0, b: 240, size: 1 }, 'Ground spawn, size 1')
})

const L = (category: PackLabel['category'], key: string, [x, y]: [number, number], text = key): PackLabel => ({ category, key, x, y, z: 0, text })

test('a written file parses back, through the app map parser, to the same points', () => {
  const labels = [L('loot', 'lordnagafen', [-411.5, 155], 'Lord_Nagafen_(55)'), L('quest', 'beur', [836, 332], 'Beur_Tenlah_(Quest)'), L('ground', 'x', [0, -3], 'GS:_Mushroom')]
  assert.equal(pointLine(labels[0]), 'P -411.5000, 155.0000, 0.0000,  127, 64, 0,  2,  Lord_Nagafen_(55)')
  const text = packFileText(labels)
  assert.ok(text.endsWith('\r\n') && text.split('\r\n').length === 4, 'CRLF, one line each')
  const parsed = parseMapText(text, 3)
  assert.equal(parsed.skipped, 0)
  assert.deepEqual(
    parsed.points.map((p) => [p.x, p.y, p.r, p.g, p.b, p.size, p.label, p.layer]),
    labels.map((l) => [l.x, l.y, PACK_STYLE[l.category].r, PACK_STYLE[l.category].g, PACK_STYLE[l.category].b, PACK_STYLE[l.category].size, l.text, 3])
  )
})

test('prefs: every kind on and not accepted by default; a patch keeps what it does not name', () => {
  assert.deepEqual(mergeMapPackPrefs(undefined), DEFAULT_MAP_PACK_PREFS)
  const p = mergeMapPackPrefs({ categories: { quest: false, bogus: true, loot: 'no' } })
  assert.deepEqual(p.categories, { loot: true, rare: true, quest: false, ground: true })
  assert.equal(mergeMapPackPrefs({ accepted: true }, p).categories.quest, false)
})

// ---- 5-6: the real catalogs ----------------------------------------------------------------

test('the named-mob join is mobsInZone, narrowed to one zone, a stated point and a proper name', () => {
  for (const z of ZONES) {
    const want = mobsInZone(z.name, MOBS)
      .filter((m) => m.zones?.length === 1 && (m.loc?.length ?? 0) > 0 && isNamedMob(m.name))
      .map((m) => m.page)
      .sort()
    assert.deepEqual(placedMobs(z.name, MOBS).map((m) => m.page).sort(), want, z.short)
  }
})

test('the real catalogs: notable only, by invariant', () => {
  const all = candidateLabels({ zones: ZONES, mobs: MOBS, quests: QUESTS })
  const flat = [...all.values()].flat()
  const byKey = new Map<string, MobEntry[]>()
  for (const m of MOBS) byKey.set(nameKey(m.name), [...(byKey.get(nameKey(m.name)) ?? []), m])
  // Floors, not totals: a wiki re-scrape moves the numbers; a broken join drops them to near zero.
  assert.ok(all.size >= 80, `zones ${String(all.size)}`)
  for (const c of ['loot', 'rare', 'quest'] as const) assert.ok(flat.filter((l) => l.category === c).length >= 200, c)
  // Notable: the review's first cut wrote 5,941 labels; a cap that would catch a regression to "everything".
  assert.ok(flat.length <= 4000, `labels ${String(flat.length)}`)
  for (const l of flat) {
    assert.match(l.text, /^[!-~]+$/, l.text)
    assert.ok(!l.text.includes(',') && l.text.length <= MAX_LABEL, l.text)
    assert.ok(!/^(a|an)_/i.test(l.text), `no generic: ${l.text}`)
    const mobs = byKey.get(l.key) ?? []
    if (l.category === 'loot') assert.ok(mobs.some((m) => (m.drops?.length ?? 0) > 0 && !isServiceNpc(m.name)), `loot: ${l.text}`)
    if (l.category === 'rare') assert.ok(mobs.some((m) => (m.loc ?? []).some((p) => (p.pct ?? 100) < 100) && !isServiceNpc(m.name)), `rare: ${l.text}`)
  }
  for (const [stem, list] of all) {
    for (const a of list) {
      const twin = list.find((b) => b !== a && b.key === a.key && Math.hypot(a.x - b.x, a.y - b.y) < CLUSTER_RADIUS)
      assert.equal(twin, undefined, `${stem}: ${a.text} twice in one cluster`)
    }
  }
})

test('the pack is deterministic', () => {
  const a = candidateLabels({ zones: ZONES.slice(0, 20), mobs: MOBS, quests: QUESTS.slice(0, 100) })
  const b = candidateLabels({ zones: ZONES.slice(0, 20), mobs: MOBS, quests: QUESTS.slice(0, 100) })
  assert.deepEqual([...a.entries()], [...b.entries()])
})

// ---- 7: layout -------------------------------------------------------------------------------

test('one name per cluster, first stated point of the highest-priority kind', () => {
  const merged = collapseClusters([L('loot', 'bob', [10, 10]), L('quest', 'bob', [100, 10]), L('loot', 'bob', [500, 500])])
  assert.deepEqual(merged.map((l) => [l.category, l.x]), [['quest', 100], ['loot', 500]])
})

test('different names at one spot are one label, within the length cap', () => {
  const m = mergeSpots([L('loot', 'a', [0, 0], 'Alpha'), L('quest', 'b', [5, 5], 'Beta_(Quest)'), L('rare', 'c', [400, 0], 'Gamma')])
  assert.deepEqual(m.map((l) => [l.category, l.text, l.x]), [['quest', 'Beta_(Quest)_/_Alpha', 5], ['rare', 'Gamma', 400]])
  const long = mergedText(['A'.repeat(30), 'B'.repeat(30), 'C'.repeat(30)])
  assert.ok(long.length <= MAX_LABEL && long.endsWith('_(+2_more)'), long)
})

test('labels the shipped map already has, and points off the map, are dropped', () => {
  const bounds = { minX: 0, maxX: 1000, minY: 0, maxY: 1000 }
  const shipped = [{ x: 100, y: 100, label: 'Lord_Bob_(Named)' }]
  const r = fitToMap(
    [L('loot', 'lordbob', [100 + ALREADY_ON_MAP_RADIUS - 1, 100]), L('loot', 'lordbob', [100 + ALREADY_ON_MAP_RADIUS + 50, 100]), L('quest', 'sally', [100, 100]), L('loot', 'edge', [1050, 500]), L('loot', 'far', [1200, 500])],
    shipped,
    bounds
  )
  assert.deepEqual(r.kept.map((l) => l.key), ['lordbob', 'sally', 'edge'])
  assert.deepEqual([r.alreadyOnMap, r.offMap], [1, 1])
})

test('a kind switched off is not written, and its count still shows', () => {
  const cands = [L('loot', 'a', [0, 0]), L('quest', 'b', [500, 0]), L('ground', 'c', [0, 500])]
  const off: MapPackCategories = { ...ALL, quest: false }
  const z = layoutZone(cands, [], null, off)
  assert.deepEqual(z.labels.map((l) => l.key), ['a', 'c'])
  assert.deepEqual(z.byCategory, { loot: 1, rare: 0, quest: 1, ground: 1 })
})

// ---- 8: the disk -----------------------------------------------------------------------------

const BASE = 'L 0.0000, 0.0000, 0.0000, 1000.0000, 1000.0000, 0.0000, 0, 0, 0\r\n'

function stage(): { maps: string; userData: string; dispose: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'eqz-mappack-'))
  const maps = join(root, 'maps')
  const userData = join(root, 'userData')
  mkdirSync(maps)
  for (const [name, text] of [
    ['testa.txt', BASE],
    ['testa_1.txt', 'P 100.0000, 100.0000, 0.0000,  127, 64, 0,  2,  Lord_Bob_(Named)\r\n'],
    ['testa_2.txt', 'P 5000.0000, 5000.0000, 0.0000,  0, 0, 0,  1,  Revised_Map\r\n'],
    ['TestB.txt', BASE],
    ['TestB_3.txt', ''],
    ['testc.txt', BASE],
    ['testc_3.txt', 'P 1.0000, 1.0000, 0.0000,  0, 0, 0,  2,  Somebody_Elses\r\n'],
    ['other.txt', BASE],
    ['eqgame.exe', 'not really']
  ] as const) {
    writeFileSync(join(maps, name), text, 'latin1')
  }
  return { maps, userData, dispose: () => rmSync(root, { recursive: true, force: true }) }
}

function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const n of readdirSync(dir)) out.set(n, createHash('sha256').update(readFileSync(join(dir, n))).digest('hex'))
  return out
}

const CANDIDATES = new Map<string, PackLabel[]>([
  ['testa', [L('loot', 'lordbob', [110, 100], 'Lord_Bob_(40)'), L('quest', 'sally', [400, 400], 'Sally_(Quest)'), L('loot', 'faraway', [9000, 9000], 'Faraway')]],
  ['testb', [L('ground', 'mushroom', [50, 50], 'GS:_Mushroom')]],
  ['testc', [L('loot', 'zed', [50, 50], 'Zed')]],
  ['testd', [L('loot', 'nomap', [50, 50], 'No_Map')]]
])
const CANDIDATES_V2 = new Map<string, PackLabel[]>([
  ['testa', [L('quest', 'sally', [400, 400], 'Sally_(Quest)'), L('rare', 'newrare', [700, 700], 'New_Rare_(9)')]],
  ['testb', [L('ground', 'mushroom', [50, 50], 'GS:_Mushroom'), L('ground', 'moss', [600, 50], 'GS:_Moss')]]
])

const now = new Date('2026-11-28T00:00:00Z')
const manifestOf = (userData: string): Manifest => {
  const r = readManifest(userData)
  assert.equal(r.kind, 'ok')
  return (r as { manifest: Manifest }).manifest
}

test('install writes only <zone>_3.txt, adopts an empty one, skips a foreign one, and is idempotent', (t) => {
  const s = stage()
  t.after(s.dispose)
  const shippedBefore = snapshot(s.maps)
  const plan = planPack(s.maps, CANDIDATES, null, ALL)
  assert.deepEqual(plan.files.map((f) => f.name), ['testa_3.txt', 'TestB_3.txt'])
  assert.deepEqual(plan.skippedZones, ['testc'])
  assert.deepEqual([plan.counts.zones, plan.counts.labels, plan.counts.alreadyOnMap, plan.counts.offMap], [2, 2, 1, 1])
  assert.deepEqual(installPack(s.maps, s.userData, plan, { now }), { written: 2, unchanged: 0, retired: 0 })
  assert.equal(readFileSync(join(s.maps, 'testa_3.txt'), 'latin1'), 'P 400.0000, 400.0000, 0.0000,  0, 127, 127,  2,  Sally_(Quest)\r\n')
  const after = snapshot(s.maps)
  for (const [name, hash] of shippedBefore) if (name !== 'TestB_3.txt') assert.equal(after.get(name), hash, `${name} untouched`)
  assert.deepEqual([...after.keys()].filter((n) => !shippedBefore.has(n)), ['testa_3.txt'])
  assert.equal(readFileSync(join(s.userData, USERDATA_DIR, BACKUP_DIR, 'TestB_3.txt'), 'latin1'), '')
  const m = manifestOf(s.userData)
  assert.deepEqual(m.files.map((f) => [f.name, f.adopted, f.labels, f.accept.length]), [['testa_3.txt', false, 1, 0], ['TestB_3.txt', true, 1, 0]], 'committed: no pending hashes')
  assert.deepEqual(installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, m, ALL), { now }), { written: 0, unchanged: 2, retired: 0 })
  assert.equal(planPack(s.maps, CANDIDATES, manifestOf(s.userData), ALL).packHash, plan.packHash)
})

test('switching a kind off and updating rewrites the zone without it, or takes the file back', (t) => {
  const s = stage()
  t.after(s.dispose)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
  const plan = planPack(s.maps, CANDIDATES, manifestOf(s.userData), { ...ALL, quest: false })
  assert.equal(plan.counts.byCategory.quest, 1, 'the count still shows')
  const r = installPack(s.maps, s.userData, plan, { now })
  assert.equal(r.retired, 1, 'testa had only the quest label')
  assert.ok(!existsSync(join(s.maps, 'testa_3.txt')))
})

test('a removed or changed file is noticed; Update puts a removed one back', (t) => {
  const s = stage()
  t.after(s.dispose)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
  unlinkSync(join(s.maps, 'testa_3.txt'))
  assert.deepEqual(inspectInstalled(manifestOf(s.userData)), { missing: 1, changed: 0 })
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, manifestOf(s.userData), ALL), { now })
  assert.ok(existsSync(join(s.maps, 'testa_3.txt')))
  writeFileSync(join(s.maps, 'TestB_3.txt'), 'P 0, 0, 0, 0, 0, 0, 2, Edited_In_Game\r\n')
  assert.deepEqual(inspectInstalled(manifestOf(s.userData)), { missing: 0, changed: 1 })
  assert.deepEqual(planPack(s.maps, CANDIDATES, manifestOf(s.userData), ALL).skippedZones, ['testb', 'testc'], 'a changed file is theirs now')
})

test('Remove takes back exactly our bytes and restores the adopted original', (t) => {
  const s = stage()
  t.after(s.dispose)
  const before = snapshot(s.maps)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
  assert.deepEqual(removePack(s.userData, s.maps), { removed: 1, restored: 1, kept: 0, unresolved: 0 })
  assert.deepEqual(snapshot(s.maps), before, 'byte-identical to before the install')
  assert.ok(!existsSync(join(s.userData, USERDATA_DIR, MANIFEST_FILE)))
  assert.deepEqual(removePack(s.userData, s.maps), { removed: 0, restored: 0, kept: 0, unresolved: 0 })
})

test('Remove leaves a file somebody changed since, and still restores the rest', (t) => {
  const s = stage()
  t.after(s.dispose)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
  writeFileSync(join(s.maps, 'testa_3.txt'), 'P 0, 0, 0, 0, 0, 0, 2, Mine_Now\r\n')
  assert.deepEqual(removePack(s.userData, s.maps), { removed: 0, restored: 1, kept: 1, unresolved: 0 })
  assert.equal(readFileSync(join(s.maps, 'testa_3.txt'), 'latin1'), 'P 0, 0, 0, 0, 0, 0, 2, Mine_Now\r\n')
  assert.equal(readFileSync(join(s.maps, 'TestB_3.txt'), 'latin1'), '')
})

// ---- 9: failure paths --------------------------------------------------------------------------

test('an update that dies part-way leaves every file owned: Remove and Install still take them', (t) => {
  for (const after of ['remove', 'install'] as const) {
    const s = stage()
    t.after(s.dispose)
    const before = snapshot(s.maps)
    installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
    const v2 = planPack(s.maps, CANDIDATES_V2, manifestOf(s.userData), ALL)
    let writes = 0
    const failing = (path: string, text: string): void => {
      writes += 1
      if (writes === 2) throw new Error('disk full')
      writeFileSync(path, text, 'latin1')
    }
    assert.throws(() => installPack(s.maps, s.userData, v2, { now, write: failing }), /disk full/)
    // One file holds v2 bytes, the other still v1: both owned through the journal.
    assert.deepEqual(inspectInstalled(manifestOf(s.userData)), { missing: 0, changed: 0 })
    if (after === 'remove') {
      assert.deepEqual(removePack(s.userData, s.maps), { removed: 1, restored: 1, kept: 0, unresolved: 0 })
      assert.deepEqual(snapshot(s.maps), before, 'nothing orphaned')
    } else {
      const again = planPack(s.maps, CANDIDATES_V2, manifestOf(s.userData), ALL)
      assert.deepEqual(again.skippedZones, [], 'our half-updated files are still ours')
      installPack(s.maps, s.userData, again, { now })
      assert.equal(readFileSync(join(s.maps, 'TestB_3.txt'), 'latin1'), again.files.find((f) => f.name === 'TestB_3.txt')?.text)
      assert.ok(manifestOf(s.userData).files.every((f) => f.accept.length === 0), 'committed')
    }
  }
})

test('a tampered manifest entry is never acted on, and Remove keeps the record while it is there', (t) => {
  const s = stage()
  t.after(s.dispose)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
  const raw = JSON.parse(readFileSync(manifestPath(s.userData), 'utf8')) as { files: unknown[] }
  const sha = createHash('sha256').update('not really', 'latin1').digest('hex')
  raw.files.push({ name: 'eqgame.exe', sha256: sha, accept: [], labels: 0, adopted: false })
  raw.files.push({ name: '..\\..\\evil_3.txt', sha256: sha, accept: [], labels: 0, adopted: false })
  raw.files.push({ name: 'testc_3.txt', sha256: 'nothex', accept: [], labels: 0, adopted: false })
  raw.files.push(42)
  writeFileSync(manifestPath(s.userData), JSON.stringify(raw))
  const read = readManifest(s.userData)
  assert.ok(read.kind === 'ok' && read.invalid === 4 && read.manifest.files.length === 2)
  const r = removePack(s.userData, s.maps)
  assert.deepEqual(r, { removed: 1, restored: 1, kept: 0, unresolved: 4 })
  assert.ok(existsSync(join(s.maps, 'eqgame.exe')) && existsSync(join(s.maps, 'testc_3.txt')), 'never deleted')
  assert.ok(existsSync(manifestPath(s.userData)), 'the record stays while entries are unresolved')
})

test('a corrupt manifest: nothing is touched, nothing is deleted, Install refuses', (t) => {
  const s = stage()
  t.after(s.dispose)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
  const files = snapshot(s.maps)
  writeFileSync(manifestPath(s.userData), '{ not json')
  assert.equal(readManifest(s.userData).kind, 'corrupt')
  assert.deepEqual(removePack(s.userData, s.maps), { removed: 0, restored: 0, kept: 0, unresolved: 1 })
  assert.deepEqual(snapshot(s.maps), files)
  assert.ok(existsSync(manifestPath(s.userData)) && existsSync(join(s.userData, USERDATA_DIR, BACKUP_DIR, 'TestB_3.txt')))
  assert.throws(() => installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now }), /unreadable/)
})

test('one maps folder however it is spelled; another folder is never touched', (t) => {
  const s = stage()
  t.after(s.dispose)
  assert.ok(sameDir(s.maps, `${s.maps.toUpperCase()}\\`))
  assert.ok(sameDir(s.maps, join(s.maps, '..', 'maps')))
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
  const m = manifestOf(s.userData)
  assert.equal(entriesHere(m, `${s.maps.toUpperCase()}\\`).length, 2)
  // Another folder: Remove resolves nothing there and keeps the record; Install refuses.
  const other = stage()
  t.after(other.dispose)
  const files = snapshot(s.maps)
  assert.deepEqual(removePack(s.userData, other.maps), { removed: 0, restored: 0, kept: 0, unresolved: 2 })
  assert.deepEqual(snapshot(s.maps), files)
  assert.throws(() => installPack(other.maps, s.userData, planPack(other.maps, CANDIDATES, m, ALL), { now }), /another maps folder/)
  // The differently spelled same folder removes normally.
  assert.equal(removePack(s.userData, `${s.maps.toUpperCase()}\\`).removed, 1)
})

test('a temp file of ours left by a crash is swept; nobody else is', (t) => {
  const s = stage()
  t.after(s.dispose)
  writeFileSync(join(s.maps, 'testa_3.txt.eqzera-tmp'), 'half')
  writeFileSync(join(s.maps, 'unrelated.eqzera-tmp'), 'not ours to judge')
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null, ALL), { now })
  assert.ok(!existsSync(join(s.maps, 'testa_3.txt.eqzera-tmp')))
  assert.ok(existsSync(join(s.maps, 'unrelated.eqzera-tmp')))
})

test('the notice is the shared one: same title, the no-liability line, the files named', () => {
  assert.equal(GAME_FILE_DISCLAIMER_TITLE, 'Use at your own risk')
  assert.ok(MAP_PACK_DISCLAIMER.startsWith('Use at your own risk.'))
  assert.match(MAP_PACK_DISCLAIMER, /not responsible for any bans, account actions, corrective actions or other consequences/)
  assert.match(MAP_PACK_DISCLAIMER, /_3\.txt/)
  assert.ok(![0x2013, 0x2014].some((c) => MAP_PACK_DISCLAIMER.includes(String.fromCharCode(c))), 'no em dashes')
})
