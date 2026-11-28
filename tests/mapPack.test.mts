// mapPack.test.mts - the in-game map pack: what it says (shared/mapPackLabels.ts) and how it is
// written and taken back (src/main/mapPack/files.ts).
//
// Every write here goes to a TEMP folder; nothing touches the real game install.
//
// CLAIMS:
//   1. The coordinate transform is the Maps tab's `mapFromLoc`, exactly.
//   2. Labels are escaped to the shipped shape: ASCII, no commas, underscores, capped.
//   3. Colours are the documented eqmaps.info conventions (map-viewer.md section 2.4).
//   4. A written file parses back, through the app's own map parser, to the same points.
//   5. The named-mob join is the Mobs tab's `mobsInZone`, narrowed and nothing else.
//   6. Against the REAL catalogs: pinned counts, every label well formed, every one placed by data.
//   7. Dedupe: same name at about the same spot is one label (quest beats mob); a label the shipped
//      map already has is dropped; a point off the zone's own map is dropped.
//   8. Disk: install writes only `<zone>_3.txt`, adopts an EMPTY one with a backup, skips one
//      holding somebody else's labels, is idempotent, notices a removed or changed file, and Remove
//      takes back exactly our bytes (restoring the adopted original, leaving a changed file alone)
//      while every shipped map stays byte-identical.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import mobsJson from '../src/renderer/src/data/eqlegends/mobs.json'
import questsJson from '../src/renderer/src/data/eqlegends/quests.json'
import {
  ALREADY_ON_MAP_RADIUS,
  MAX_LABEL,
  PACK_STYLE,
  candidateLabels,
  fitToMap,
  isNamedMob,
  labelText,
  levelSuffix,
  mapPointFromLoc,
  mergeSameSpot,
  packFileText,
  placedMobs,
  pointLine,
  type PackLabel
} from '../src/shared/mapPackLabels.ts'
import { BACKUP_DIR, MANIFEST_FILE, USERDATA_DIR, inspectInstalled, installPack, planPack, readManifest, removePack } from '../src/main/mapPack/files.ts'
import { parseMapText } from '../src/main/maps/parseMap.ts'
import { mapFromLoc } from '../src/renderer/src/features/maps/mapGeometry.ts'
import { mobsInZone } from '../src/renderer/src/features/mobs/mobZone.ts'
import { MAP_PACK_DISCLAIMER, GAME_FILE_DISCLAIMER_TITLE } from '../src/shared/gameModsDisclaimer.ts'
import { ZONES } from '../src/shared/zones.ts'
import type { MobData } from '../src/shared/mobTypes.ts'
import type { QuestData } from '../src/shared/types.ts'

const MOBS = (mobsJson as unknown as MobData).mobs
const QUESTS = (questsJson as unknown as QuestData).quests

// ---- 1-4: the pure pieces ------------------------------------------------------------------

test('the /loc transform is the Maps tab mapFromLoc, exactly', () => {
  for (const loc of [{ ns: 155, ew: -411, z: 15 }, { ns: -90, ew: 287, z: 127 }, { ns: 0, ew: 0, z: 0 }, { ns: 1469.5, ew: -190.25, z: -3 }]) {
    const want = mapFromLoc(loc)
    const got = mapPointFromLoc(loc)
    assert.equal(got.x, want.x === 0 ? 0 : want.x)
    assert.equal(got.y, want.y === 0 ? 0 : want.y)
    assert.equal(got.z, want.z)
  }
  // Yther Ore's worked example (map-viewer.md section 2.1): /loc (155, -411, 15) -> P 411, -155, 15.
  assert.deepEqual(mapPointFromLoc({ ns: 155, ew: -411, z: 15 }), { x: 411, y: -155, z: 15 })
  // No stated height is 0, and -0 never reaches a file.
  assert.ok(!Object.is(mapPointFromLoc({ ns: 0, ew: 0 }).x, -0))
})

test('labels are escaped to the shipped shape', () => {
  assert.equal(labelText('Lord Nagafen'), 'Lord_Nagafen')
  assert.equal(labelText('Draton`ra, Master of the Void'), 'Draton`ra_Master_of_the_Void')
  assert.equal(labelText('  Café   Owner\t'), 'Cafe_Owner')
  assert.equal(labelText('Fröd\u0000\u001f'), 'Frod')
  assert.equal(labelText('x'.repeat(80)).length, MAX_LABEL)
  assert.equal(labelText(`${'a '.repeat(23)}bc`).endsWith('_'), false, 'a cap never leaves a trailing underscore')
  assert.equal(labelText(' , '), '')
})

test('named mobs, levels and colours follow EverQuest and eqmaps.info conventions', () => {
  assert.ok(isNamedMob('Lord Nagafen'))
  assert.ok(isNamedMob('Guard Weltin'))
  assert.ok(isNamedMob('The Avatar of War'))
  assert.ok(!isNamedMob('a gnoll'))
  assert.ok(!isNamedMob('an orc pawn'))
  assert.ok(!isNamedMob('A Alchemist`s Acolyte'))
  assert.equal(levelSuffix('56'), '(56)')
  assert.equal(levelSuffix('36-40'), '(36-40)')
  assert.equal(levelSuffix('2 - 4'), '(2-4)')
  assert.equal(levelSuffix('~53'), '(53)')
  assert.equal(levelSuffix('?'), '')
  assert.equal(levelSuffix('50+ (kept agro)'), '')
  assert.equal(levelSuffix(undefined), '')
  assert.deepEqual(PACK_STYLE.mob, { r: 127, g: 64, b: 0, size: 2 }, 'Named / Hunter')
  assert.deepEqual(PACK_STYLE.quest, { r: 0, g: 127, b: 127, size: 2 }, 'Quest giver')
  assert.deepEqual(PACK_STYLE.ground, { r: 0, g: 0, b: 240, size: 1 }, 'Ground spawn, size 1')
})

const L = (kind: PackLabel['kind'], key: string, [x, y]: [number, number], text = key): PackLabel => ({ kind, key, x, y, z: 0, text })

test('a written file parses back, through the app map parser, to the same points', () => {
  const labels = [L('mob', 'lordnagafen', [-411.5, 155], 'Lord_Nagafen_(55)'), L('quest', 'beur', [836, 332], 'Beur_Tenlah_(Quest)'), L('ground', 'x', [0, -3], 'GS:_Mushroom')]
  assert.equal(pointLine(labels[0]), 'P -411.5000, 155.0000, 0.0000,  127, 64, 0,  2,  Lord_Nagafen_(55)')
  const text = packFileText(labels)
  assert.ok(text.endsWith('\r\n') && !text.includes('\n\n') && text.split('\r\n').length === 4, 'CRLF, one line each')
  const parsed = parseMapText(text, 3)
  assert.equal(parsed.skipped, 0)
  assert.deepEqual(
    parsed.points.map((p) => [p.x, p.y, p.z, p.r, p.g, p.b, p.size, p.label, p.layer]),
    labels.map((l) => [l.x, l.y, 0, PACK_STYLE[l.kind].r, PACK_STYLE[l.kind].g, PACK_STYLE[l.kind].b, PACK_STYLE[l.kind].size, l.text, 3])
  )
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

test('the real catalogs: pinned counts, every label well formed', () => {
  const all = candidateLabels({ zones: ZONES, mobs: MOBS, quests: QUESTS })
  const flat = [...all.values()].flat()
  const kinds = { mob: 0, quest: 0, ground: 0 }
  for (const l of flat) kinds[l.kind] += 1
  // Measured 2026-11-28 against the committed catalogs (8,164 mob pages, the quest catalog):
  // before the shipped maps are consulted. A data refresh moves these; re-measure, never loosen.
  assert.equal(all.size, 125, 'zones')
  assert.equal(flat.length, 6380, 'labels')
  assert.deepEqual(kinds, { mob: 4136, quest: 2229, ground: 15 })
  const stems = new Set(ZONES.map((z) => z.short))
  for (const [stem, list] of all) {
    assert.ok(stems.has(stem) || /^[a-z0-9]+$/.test(stem), stem)
    for (const l of list) {
      assert.match(l.text, /^[!-~]+$/, l.text)
      assert.ok(!l.text.includes(',') && l.text.length <= MAX_LABEL, l.text)
      assert.ok(Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z), l.text)
    }
  }
  // Generic spawns never appear as mob labels.
  assert.ok(flat.filter((l) => l.kind === 'mob').every((l) => !/^(a|an)_/i.test(l.text)))
})

test('the pack is deterministic', () => {
  const a = candidateLabels({ zones: ZONES.slice(0, 20), mobs: MOBS, quests: QUESTS.slice(0, 100) })
  const b = candidateLabels({ zones: ZONES.slice(0, 20), mobs: MOBS, quests: QUESTS.slice(0, 100) })
  assert.deepEqual([...a.entries()], [...b.entries()])
})

// ---- 7: dedupe -------------------------------------------------------------------------------

test('one name at one spot is one label, and the quest label wins', () => {
  const merged = mergeSameSpot([L('mob', 'bob', [10, 10], 'Bob_(5)'), L('quest', 'bob', [14, 10], 'Bob_(Quest)'), L('mob', 'bob', [500, 500], 'Bob_(5)')])
  assert.deepEqual(merged.map((l) => [l.kind, l.x]), [['quest', 14], ['mob', 500]])
})

test('labels the shipped map already has, and points off the map, are dropped', () => {
  const bounds = { minX: 0, maxX: 1000, minY: 0, maxY: 1000 }
  const shipped = [{ x: 100, y: 100, label: 'Lord_Bob_(Named)' }, { x: 900, y: 900, label: 'to_Somewhere' }]
  const r = fitToMap(
    [
      L('mob', 'lordbob', [100 + ALREADY_ON_MAP_RADIUS - 1, 100]), // same name, near: on the map already
      L('mob', 'lordbob', [100 + ALREADY_ON_MAP_RADIUS + 50, 100]), // same name, far: a second spawn
      L('quest', 'sally', [100, 100]), // near, another name
      L('mob', 'edge', [1050, 500]), // inside the 10% margin
      L('mob', 'far', [1200, 500]) // off the map
    ],
    shipped,
    bounds
  )
  assert.deepEqual(r.kept.map((l) => l.key), ['lordbob', 'sally', 'edge'])
  assert.equal(r.alreadyOnMap, 1)
  assert.equal(r.offMap, 1)
  assert.equal(fitToMap([L('mob', 'far', [99999, 0])], [], null).kept.length, 1, 'no geometry: nothing to judge by')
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
    ['TestB_3.txt', ''], // the empty layer the in-game editor leaves behind
    ['testc.txt', BASE],
    ['testc_3.txt', 'P 1.0000, 1.0000, 0.0000,  0, 0, 0,  2,  Somebody_Elses\r\n'],
    ['other.txt', BASE]
  ] as const) {
    writeFileSync(join(maps, name), text, { flag: 'w', encoding: 'latin1' })
  }
  return { maps, userData, dispose: () => rmSync(root, { recursive: true, force: true }) }
}

function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const n of readdirSync(dir)) out.set(n, createHash('sha256').update(readFileSync(join(dir, n))).digest('hex'))
  return out
}

const CANDIDATES = new Map<string, PackLabel[]>([
  ['testa', [L('mob', 'lordbob', [110, 100], 'Lord_Bob_(40)'), L('quest', 'sally', [400, 400], 'Sally_(Quest)'), L('mob', 'faraway', [9000, 9000], 'Faraway')]],
  ['testb', [L('ground', 'mushroom', [50, 50], 'GS:_Mushroom')]],
  ['testc', [L('mob', 'zed', [50, 50], 'Zed')]],
  ['testd', [L('mob', 'nomap', [50, 50], 'No_Map')]] // no base map in this install
])

test('install writes only <zone>_3.txt, adopts an empty one, skips a foreign one, and is idempotent', (t) => {
  const s = stage()
  t.after(s.dispose)
  const shippedBefore = snapshot(s.maps)
  const plan = planPack(s.maps, CANDIDATES, null)
  assert.deepEqual(plan.files.map((f) => f.name), ['testa_3.txt', 'TestB_3.txt'])
  assert.deepEqual(plan.skippedZones, ['testc'])
  assert.deepEqual(
    { zones: plan.counts.zones, labels: plan.counts.labels, mobs: plan.counts.mobs, quest: plan.counts.questNpcs, ground: plan.counts.groundSpawns },
    { zones: 2, labels: 2, mobs: 0, quest: 1, ground: 1 }
  )
  assert.equal(plan.counts.alreadyOnMap, 1, 'Lord Bob is on the shipped _1 already')
  assert.equal(plan.counts.offMap, 1)

  const r = installPack(s.maps, s.userData, plan, new Date('2026-11-28T00:00:00Z'))
  assert.deepEqual(r, { written: 2, unchanged: 0, retired: 0 })
  assert.equal(readFileSync(join(s.maps, 'testa_3.txt'), 'latin1'), 'P 400.0000, 400.0000, 0.0000,  0, 127, 127,  2,  Sally_(Quest)\r\n')
  const after = snapshot(s.maps)
  for (const [name, hash] of shippedBefore) {
    if (name !== 'TestB_3.txt') assert.equal(after.get(name), hash, `${name} is untouched`)
  }
  assert.deepEqual([...after.keys()].filter((n) => !shippedBefore.has(n)), ['testa_3.txt'], 'one new file and nothing else')
  assert.equal(readFileSync(join(s.userData, USERDATA_DIR, BACKUP_DIR, 'TestB_3.txt'), 'latin1'), '', 'the adopted original is backed up')
  const m = readManifest(s.userData)
  assert.ok(m)
  assert.deepEqual(m.files.map((f) => [f.name, f.adopted, f.labels]), [['testa_3.txt', false, 1], ['TestB_3.txt', true, 1]])
  assert.equal(m.packHash, plan.packHash)
  assert.match(m.credit, /EQ Zera/)

  const again = installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, m), new Date())
  assert.deepEqual(again, { written: 0, unchanged: 2, retired: 0 }, 'reinstall rewrites nothing')
  assert.equal(planPack(s.maps, CANDIDATES, readManifest(s.userData)).packHash, plan.packHash, 'our own files do not change the plan')
})

test('a removed or changed file is noticed; Update puts a removed one back', (t) => {
  const s = stage()
  t.after(s.dispose)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null), new Date())
  unlinkSync(join(s.maps, 'testa_3.txt'))
  const m = readManifest(s.userData)
  assert.ok(m)
  assert.deepEqual(inspectInstalled(m), { missing: 1, changed: 0 })
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, m), new Date())
  assert.ok(existsSync(join(s.maps, 'testa_3.txt')))
  writeFileSync(join(s.maps, 'TestB_3.txt'), 'P 0, 0, 0, 0, 0, 0, 2, Edited_In_Game\r\n')
  const m2 = readManifest(s.userData)
  assert.ok(m2)
  assert.deepEqual(inspectInstalled(m2), { missing: 0, changed: 1 })
  const plan = planPack(s.maps, CANDIDATES, m2)
  assert.deepEqual(plan.skippedZones, ['testb', 'testc'], 'a file somebody changed is theirs now: not overwritten')
})

test('Remove takes back exactly our bytes and restores the adopted original', (t) => {
  const s = stage()
  t.after(s.dispose)
  const before = snapshot(s.maps)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null), new Date())
  assert.deepEqual(removePack(s.userData), { removed: 1, restored: 1, kept: 0 })
  assert.deepEqual(snapshot(s.maps), before, 'the maps folder is byte-identical to before the install')
  assert.ok(!existsSync(join(s.userData, USERDATA_DIR, MANIFEST_FILE)), 'the manifest and backups are gone')
  assert.deepEqual(removePack(s.userData), { removed: 0, restored: 0, kept: 0 }, 'nothing to remove is a no-op')
})

test('Remove leaves a file somebody changed since, and still restores the rest', (t) => {
  const s = stage()
  t.after(s.dispose)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null), new Date())
  writeFileSync(join(s.maps, 'testa_3.txt'), 'P 0, 0, 0, 0, 0, 0, 2, Mine_Now\r\n')
  assert.deepEqual(removePack(s.userData), { removed: 0, restored: 1, kept: 1 })
  assert.equal(readFileSync(join(s.maps, 'testa_3.txt'), 'latin1'), 'P 0, 0, 0, 0, 0, 0, 2, Mine_Now\r\n')
  assert.equal(readFileSync(join(s.maps, 'TestB_3.txt'), 'latin1'), '')
})

test('an install that no longer plans a zone takes its old file back', (t) => {
  const s = stage()
  t.after(s.dispose)
  installPack(s.maps, s.userData, planPack(s.maps, CANDIDATES, null), new Date())
  const fewer = new Map([...CANDIDATES].filter(([k]) => k !== 'testa'))
  const r = installPack(s.maps, s.userData, planPack(s.maps, fewer, readManifest(s.userData)), new Date())
  assert.equal(r.retired, 1)
  assert.ok(!existsSync(join(s.maps, 'testa_3.txt')))
})

test('the notice is the shared one: same title, the no-liability line, the files named', () => {
  assert.equal(GAME_FILE_DISCLAIMER_TITLE, 'Use at your own risk')
  assert.ok(MAP_PACK_DISCLAIMER.startsWith('Use at your own risk.'))
  assert.match(MAP_PACK_DISCLAIMER, /not responsible for any bans, account actions, corrective actions or other consequences/)
  assert.match(MAP_PACK_DISCLAIMER, /_3\.txt/)
  assert.ok(![0x2013, 0x2014].some((c) => MAP_PACK_DISCLAIMER.includes(String.fromCharCode(c))), 'no em dashes')
})
