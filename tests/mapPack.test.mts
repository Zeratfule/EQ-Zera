// The Brewall map pack downloader (src/main/mapPack, shared/mapPack.ts): release picking from the
// eqmaps.info media index, zip checks, and install / update / remove round trips against TEMP
// folders with a FAKE fetch. Nothing here touches the network or the real game folder.
//
// Zips are written by hand (the speechVcRuntime.test.mts writer): no Brewall bytes are committed.

import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildZip, mapText, packFiles, type ZipInput } from './mapPackZip.mjs'
import { checkArchive, extractTo, isMapText, MIN_FILES, safeJoin } from '../src/main/mapPack/archive'
import { packPaths, type RunState } from '../src/main/mapPack/install'
import { manifestPath, parseManifest, sha256 } from '../src/main/mapPack/manifest'
import { createMapPackService } from '../src/main/mapPack/run'
import { downloadRelease, fetchLatest, isUploadUrl, MAX_ATTEMPTS, type Fetch } from '../src/main/mapPack/source'
import { discoverPacks } from '../src/main/maps/packs'
import { newestRelease, parseReleaseName } from '../src/shared/mapPack'

// ---------------------------------------------------------------- release picking

const ORIGIN = 'https://www.eqmaps.info'
const up = (path: string): string => `${ORIGIN}/wp-content/uploads/${path}`

test('a release name is the self-dated full set only', () => {
  assert.deepEqual(parseReleaseName('brewall-20240109.zip'), { version: '20240109', date: '2024-01-09', fileName: 'brewall-20240109.zip', size: null })
  assert.equal(parseReleaseName('Brewall-20230623.ZIP')?.version, '20230623')
  for (const bad of ['brewall.zip', 'brewall-1.zip', 'ToB-20241126.zip', 'brewall-20241332.zip', 'brewall-20240230.zip', 'brewall-20240109.zip.exe']) {
    assert.equal(parseReleaseName(bad), null, bad)
  }
})

test('the newest dated full set wins; add-ons, undated zips and other hosts are ignored', () => {
  const index = [
    { source_url: up('2024/11/ToB-20241126.zip'), filesize: 512241 },
    { source_url: up('2023/06/brewall-20230623.zip'), filesize: 21344119 },
    { source_url: up('2024/01/brewall-20240109.zip'), filesize: 21769826 },
    { source_url: up('2023/02/brewall.zip'), filesize: 20413774 },
    { source_url: 'https://evil.example/wp-content/uploads/2030/01/brewall-20300101.zip', filesize: 1 },
    { source_url: up('2030/01/brewall-20300101.zip?x=1') },
    'junk',
    null
  ]
  const best = newestRelease(index, (u) => isUploadUrl(u, ORIGIN))
  assert.equal(best?.version, '20240109')
  assert.equal(best?.size, 21769826)
  assert.equal(best?.url, up('2024/01/brewall-20240109.zip'))
  assert.equal(newestRelease({ not: 'an array' }, () => true), null)
  assert.equal(newestRelease([], () => true), null)
})

// ---------------------------------------------------------------- the zip checks

test('a flat zip of map files passes; one shared top folder is tolerated', () => {
  const flat = checkArchive(buildZip(packFiles('a')))
  assert.ok(flat.ok)
  const nested = checkArchive(buildZip(packFiles('a').map((f) => ({ ...f, name: `Brewall/${f.name}` }))))
  assert.ok(nested.ok)
  if (nested.ok) assert.equal(nested.files[0]?.name, 'zone0.txt')
})

test('anything that is not a flat set of plain map files is refused whole', () => {
  const with1 = (extra: ZipInput): Buffer => buildZip([...packFiles('a'), extra])
  const cases: Record<string, Buffer> = {
    traversal: with1({ name: '../eqgame.txt', body: mapText(1, 'x') }),
    backslash: with1({ name: '..\\eqgame.txt', body: mapText(1, 'x') }),
    absolute: with1({ name: '/x.txt', body: mapText(1, 'x') }),
    drive: with1({ name: 'C:x.txt', body: mapText(1, 'x') }),
    'not a txt': with1({ name: 'readme.exe', body: Buffer.from('MZ') }),
    'not a map name': with1({ name: 'a b.txt', body: mapText(1, 'x') }),
    'two levels': with1({ name: 'a/b/c.txt', body: mapText(1, 'x') }),
    'mixed folders': with1({ name: 'other/zone999.txt', body: mapText(1, 'x') }),
    duplicate: with1({ name: 'ZONE0.txt', body: mapText(1, 'x') }),
    'too few': buildZip(packFiles('a', 3)),
    'not a zip': Buffer.from('<html>406 Not Acceptable</html>')
  }
  for (const [why, zip] of Object.entries(cases)) assert.equal(checkArchive(zip).ok, false, why)
})

test('map text is L and P records only, with no control bytes', () => {
  assert.ok(isMapText(mapText(1, 'x')))
  assert.ok(isMapText(Buffer.alloc(0)))
  assert.equal(isMapText(Buffer.from('<script>alert(1)</script>')), false)
  assert.equal(isMapText(Buffer.from([0x4c, 0x20, 0x00, 0x31])), false)
  assert.equal(safeJoin('C:\\root', '..\\x.txt'), null)
  assert.equal(safeJoin('C:\\root', 'x.txt'), join('C:\\root', 'x.txt'))
})

test('extraction refuses a file that inflates past what the zip declared, or is not map text', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eqz-mp-x-'))
  try {
    const bomb = [...packFiles('a'), { name: 'big.txt', body: Buffer.alloc(200_000, 0x4c), declared: 10 }]
    const c = checkArchive(buildZip(bomb))
    assert.ok(c.ok)
    if (c.ok) await assert.rejects(extractTo(buildZip(bomb), c.files, join(dir, 's1')), /big\.txt/)
    const html = [...packFiles('a'), { name: 'page.txt', body: Buffer.from('<html></html>') }]
    const h = checkArchive(buildZip(html))
    if (h.ok) await assert.rejects(extractTo(buildZip(html), h.files, join(dir, 's2')), /page\.txt is not a map file/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- the manifest is untrusted

test('a manifest entry counts only when well formed; a non-JSON manifest is corrupt', () => {
  const good = { name: 'zone0.txt', sha256: 'a'.repeat(64), size: 3, accept: [] }
  const text = JSON.stringify({
    version: 1,
    release: { version: '20240109', date: '2024-01-09', fileName: 'brewall-20240109.zip' },
    installedAt: '',
    packDir: 'C:\\x\\maps\\Brewall',
    files: [good, { ...good, name: '..\\eqgame.exe' }, { ...good, name: 'zone1.txt', sha256: 'nothex' }, 'junk', { ...good, name: 'ZONE0.txt' }]
  })
  const r = parseManifest(text)
  assert.equal(r.kind, 'ok')
  if (r.kind === 'ok') {
    assert.deepEqual(r.manifest.files.map((f) => f.name), ['zone0.txt'])
    assert.equal(r.invalid, 4)
  }
  assert.equal(parseManifest('{not json').kind, 'corrupt')
  assert.equal(parseManifest(JSON.stringify({ version: 2 })).kind, 'corrupt')
})

// ---------------------------------------------------------------- the fetch, faked

interface Site {
  index: unknown
  zips: Map<string, Buffer>
  /** Statuses to answer before the real reply, per URL. */
  failures?: Map<string, number[]>
  requests: string[]
}

function fakeFetch(site: Site): Fetch {
  return (url) => {
    site.requests.push(url)
    const queued = site.failures?.get(url.split('?')[0] ?? url)
    const fail = queued?.shift()
    if (fail !== undefined) return Promise.resolve(new Response('busy', { status: fail, headers: { 'retry-after': '0' } }))
    if (url.includes('/wp-json/wp/v2/media')) return Promise.resolve(new Response(JSON.stringify(site.index), { status: 200 }))
    const zip = site.zips.get(url)
    return Promise.resolve(zip ? new Response(zip, { status: 200, headers: { 'content-length': String(zip.length) } }) : new Response('nope', { status: 404 }))
  }
}

function siteWith(releases: Record<string, Buffer>): Site {
  const zips = new Map<string, Buffer>()
  const index = Object.entries(releases).map(([v, zip]) => {
    const url = up(`${v.slice(0, 4)}/${v.slice(4, 6)}/brewall-${v}.zip`)
    zips.set(url, zip)
    return { source_url: url, filesize: zip.length }
  })
  return { index, zips, requests: [] }
}

test('the index and download honour the etiquette: retry on 503 with a sleep, a 406 is final', async () => {
  const site = siteWith({ '20240109': buildZip(packFiles('a')) })
  const slept: number[] = []
  site.failures = new Map([[`${ORIGIN}/wp-json/wp/v2/media`, [503]]])
  const deps = { fetch: fakeFetch(site), origin: ORIGIN, sleep: (ms: number) => (slept.push(ms), Promise.resolve()) }
  const rel = await fetchLatest(deps)
  assert.equal(rel.version, '20240109')
  assert.equal(slept.length, 1)
  const progress: number[] = []
  const zip = await downloadRelease(deps, rel, (got) => progress.push(got))
  assert.equal(zip.length, site.zips.get(rel.url)?.length)
  assert.ok(progress.length > 0)
  site.failures = new Map([[`${ORIGIN}/wp-json/wp/v2/media`, [406, 406, 406]]])
  await assert.rejects(fetchLatest(deps), /refused the request \(HTTP 406\)/)
  site.failures = new Map([[`${ORIGIN}/wp-json/wp/v2/media`, Array<number>(MAX_ATTEMPTS).fill(500)]])
  await assert.rejects(fetchLatest(deps), /busy/)
  await assert.rejects(fetchLatest({ ...deps, origin: '' }), /switched off/)
})

// ---------------------------------------------------------------- install / update / remove

interface Rig {
  root: string
  eqRoot: string
  maps: string
  pack: string
  site: Site
  run: RunState[]
  accepted: boolean
  service: ReturnType<typeof createMapPackService>
}

const GAME_MAP = Buffer.from('L 1.0000, 2.0000, 3.0000,  4.0000, 5.0000, 6.0000,  0, 0, 0\r\n', 'latin1')

function rig(site: Site): Rig {
  const root = mkdtempSync(join(tmpdir(), 'eqz-mp-'))
  const eqRoot = join(root, 'EverQuest')
  const maps = join(eqRoot, 'maps')
  mkdirSync(maps, { recursive: true })
  writeFileSync(join(maps, 'freporte.txt'), GAME_MAP)
  writeFileSync(join(eqRoot, 'eqgame.exe'), 'MZ')
  const r: Rig = { root, eqRoot, maps, pack: join(maps, 'Brewall'), site, run: [], accepted: true, service: null as never }
  r.service = createMapPackService({
    paths: () => packPaths(eqRoot, join(root, 'userData')),
    source: () => ({ fetch: fakeFetch(site), origin: ORIGIN, sleep: () => Promise.resolve() }),
    runState: () => r.run.shift() ?? 'clear',
    accepted: () => r.accepted,
    now: () => new Date('2026-11-28T12:00:00Z')
  })
  return r
}

const leftovers = (r: Rig): string[] => readdirSync(r.eqRoot).filter((n) => n.startsWith('.eqzera'))
const gameMapIntact = (r: Rig): boolean => readFileSync(join(r.maps, 'freporte.txt')).equals(GAME_MAP)

test('nothing is written before the notice is accepted, or while the game runs or cannot be checked', async () => {
  const r = rig(siteWith({ '20240109': buildZip(packFiles('a')) }))
  try {
    r.accepted = false
    assert.match((await r.service.install()).message, /Accept the Use at your own risk/)
    r.accepted = true
    r.run = ['running']
    assert.match((await r.service.install()).message, /EverQuest is running/)
    r.run = ['unknown']
    assert.match((await r.service.install()).message, /Could not check whether EverQuest is running/)
    // Clear at the start, running by the time the folder would be swapped in.
    r.run = ['clear', 'running']
    const late = await r.service.install()
    assert.equal(late.ok, false)
    assert.match(late.message, /EverQuest is running/)
    assert.equal(existsSync(r.pack), false)
    assert.deepEqual(leftovers(r), [])
    assert.equal(r.site.requests.filter((u) => u.endsWith('.zip')).length, 1, 'only the late refusal got as far as a download')
    assert.ok(gameMapIntact(r))
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('install, update (keeping the player\'s files) and remove round trip', async () => {
  const site = siteWith({ '20240109': buildZip(packFiles('a')) })
  const r = rig(site)
  try {
    assert.equal((await r.service.view()).state, 'not-installed')
    const first = await r.service.install()
    assert.ok(first.ok, first.message)
    assert.equal(first.view.state, 'installed')
    assert.equal(first.view.installed?.version, '20240109')
    assert.equal(first.view.installed?.files, MIN_FILES + 20)
    assert.equal(readFileSync(join(r.pack, 'zone5.txt'), 'latin1'), mapText(5, 'a').toString('latin1'))
    assert.ok(gameMapIntact(r), 'the game\'s own maps are byte-identical')
    assert.deepEqual(leftovers(r), [])
    // The Maps tab finds the new folder as a pack.
    assert.ok(discoverPacks({ eqRoot: r.eqRoot }).some((p) => p.pack.id === 'brewall' && p.pack.fileCount === MIN_FILES + 20))

    // The player edits one file (the in-game editor) and adds one; a newer release appears.
    writeFileSync(join(r.pack, 'zone1.txt'), 'P 0, 0, 0, 1, 1, 1, 2, My_camp\r\n')
    writeFileSync(join(r.pack, 'mine_3.txt'), 'P 0, 0, 0, 1, 1, 1, 2, Mine\r\n')
    const next = siteWith({ '20240109': buildZip(packFiles('a')), '20250301': buildZip(packFiles('b')) })
    site.index = next.index
    for (const [k, v] of next.zips) site.zips.set(k, v)
    const checked = await r.service.check()
    assert.equal(checked.view.latest?.version, '20250301')
    assert.ok(checked.view.updateAvailable)
    assert.equal(checked.view.installed?.changed, 1)

    const upd = await r.service.install()
    assert.ok(upd.ok, upd.message)
    assert.match(upd.message, /2 file\(s\) you changed or added/)
    assert.equal(upd.view.installed?.version, '20250301')
    assert.equal(upd.view.updateAvailable, false)
    assert.equal(readFileSync(join(r.pack, 'zone5.txt'), 'latin1'), mapText(5, 'b').toString('latin1'), 'updated')
    assert.match(readFileSync(join(r.pack, 'zone1.txt'), 'latin1'), /My_camp/, 'the edited file was kept')
    assert.ok(existsSync(join(r.pack, 'mine_3.txt')), 'the added file was kept')
    assert.deepEqual(leftovers(r), [])

    const gone = await r.service.remove()
    assert.ok(gone.ok, gone.message)
    assert.match(gone.message, /removed: 119 files/)
    assert.deepEqual(readdirSync(r.pack).sort(), ['mine_3.txt', 'zone1.txt'], 'only the player\'s files stay')
    assert.equal(existsSync(manifestPath(join(r.root, 'userData'))), false)
    assert.equal(gone.view.state, 'folder-taken', 'what is left is the player\'s folder now')
    assert.ok(gameMapIntact(r))
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a clean remove takes the folder away entirely', async () => {
  const r = rig(siteWith({ '20240109': buildZip(packFiles('a')) }))
  try {
    assert.ok((await r.service.install()).ok)
    r.run = ['running']
    assert.match((await r.service.remove()).message, /EverQuest is running/)
    assert.ok(existsSync(r.pack))
    const gone = await r.service.remove()
    assert.ok(gone.ok)
    assert.equal(existsSync(r.pack), false)
    assert.equal(gone.view.state, 'not-installed')
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a Brewall folder EQ Zera did not write is never touched', async () => {
  const r = rig(siteWith({ '20240109': buildZip(packFiles('a')) }))
  try {
    mkdirSync(r.pack)
    writeFileSync(join(r.pack, 'zone0.txt'), 'hand installed')
    assert.equal((await r.service.view()).state, 'folder-taken')
    const res = await r.service.install()
    assert.equal(res.ok, false)
    assert.match(res.message, /did not put there/)
    assert.equal(readFileSync(join(r.pack, 'zone0.txt'), 'utf8'), 'hand installed')
    assert.equal(r.site.requests.length, 0, 'refused before any download')
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a bad download installs nothing and leaves no staging folder', async () => {
  const evil = buildZip([...packFiles('a'), { name: '../../eqgame.txt', body: mapText(1, 'x') }])
  const r = rig(siteWith({ '20240109': evil }))
  try {
    const res = await r.service.install()
    assert.equal(res.ok, false)
    assert.match(res.message, /did not look like a Brewall map pack.*unsafe name/)
    assert.equal(existsSync(r.pack), false)
    assert.deepEqual(leftovers(r), [])
    assert.equal(existsSync(join(r.root, 'eqgame.txt')), false)
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a tampered manifest stops every change', async () => {
  const r = rig(siteWith({ '20240109': buildZip(packFiles('a')) }))
  try {
    assert.ok((await r.service.install()).ok)
    const mp = manifestPath(join(r.root, 'userData'))
    const m = JSON.parse(readFileSync(mp, 'utf8')) as { files: { name: string; sha256: string }[] }
    m.files.push({ name: '..\\..\\eqgame.exe', sha256: sha256(Buffer.from('MZ')) })
    writeFileSync(mp, JSON.stringify(m))
    const v = await r.service.view()
    assert.equal(v.state, 'manifest-problem')
    assert.match((await r.service.remove()).message, /could not be used/)
    assert.ok(existsSync(join(r.eqRoot, 'eqgame.exe')))
    assert.ok(existsSync(join(r.pack, 'zone0.txt')))
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})
