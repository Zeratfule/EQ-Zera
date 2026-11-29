// The Brewall map pack's folder swap when things go wrong (review of 909e417): a failed rename at
// each step, a failed rollback, a failed commit, a crash between the renames, a cross-drive
// rename, a link inside the folder, a record for another EverQuest folder, and empty files.
// Temp folders and a fake fetch only (./mapPackRig.mts); faults come from its `faulty` stand-in.

import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildZip, mapText, packFiles } from './mapPackZip.mjs'
import { faulty, gameMapIntact, leftovers, rig, siteWith, stillV1, updateReady } from './mapPackRig.mjs'
import { packPaths } from '../src/main/mapPack/install'
import { manifestPath, parseManifest } from '../src/main/mapPack/manifest'
import { realIo, recover } from '../src/main/mapPack/recover'

test("a failed rename at either swap step leaves the installed set, the record and the player's files as they were", async () => {
  for (const step of [1, 2]) {
    const r = await updateReady()
    try {
      r.io = faulty({ rename: (n) => n === step })
      const res = await r.service.install()
      assert.equal(res.ok, false, `step ${String(step)}`)
      assert.match(res.message, /Could not write to the maps folder/)
      r.io = realIo
      await stillV1(r, `rename ${String(step)} failed`)
    } finally {
      rmSync(r.root, { recursive: true, force: true })
    }
  }
})

test('a failed rollback is not deleted, is reported as interrupted, and is put back once the disk behaves', async () => {
  const r = await updateReady()
  try {
    r.io = faulty({ rename: (n) => n >= 2 })
    const res = await r.service.install()
    assert.equal(res.ok, false)
    assert.match(res.message, /Could not write to the maps folder/, 'the original failure is what is said')
    assert.equal(res.view.state, 'interrupted')
    assert.equal(res.view.installed, undefined, 'no version is claimed while the swap is unresolved')
    assert.equal(existsSync(r.pack), false)
    const aside = join(r.eqRoot, '.eqzera-brewall-old', 'zone1.txt')
    assert.match(readFileSync(aside, 'latin1'), /My_camp/, "the only copy of the player's file is kept")
    // Remove refuses to act on the unresolved state rather than orphaning the aside folder.
    assert.equal((await r.service.remove()).ok, false)
    assert.ok(existsSync(aside))
    r.io = realIo
    await stillV1(r, 'recovered on the next look')
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a failed commit never shows the new version early, and is completed on the next look', async () => {
  const r = await updateReady()
  try {
    r.io = faulty({ write: (n) => n >= 2 })
    const res = await r.service.install()
    assert.equal(res.ok, false)
    assert.equal(res.view.state, 'interrupted')
    assert.equal(res.view.installed, undefined)
    r.io = realIo
    const v = await r.service.view()
    assert.equal(v.state, 'installed')
    assert.equal(v.installed?.version, '20250301', 'the swap had happened, so recovery commits it')
    assert.match(readFileSync(join(r.pack, 'zone1.txt'), 'latin1'), /My_camp/)
    assert.deepEqual(leftovers(r), [])
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a commit that fails once and succeeds on recovery is an install that stands', async () => {
  const r = await updateReady()
  try {
    r.io = faulty({ write: (n) => n === 2 })
    const res = await r.service.install()
    assert.ok(res.ok, res.message)
    assert.equal(res.view.installed?.version, '20250301')
    assert.deepEqual(leftovers(r), [])
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a crash between the renames is put back on the next look', async () => {
  const r = await updateReady()
  try {
    const paths = packPaths(r.eqRoot, join(r.root, 'userData'))
    // What a crash after the first rename leaves: the set aside, a pending record, no stage.
    const m = parseManifest(readFileSync(manifestPath(paths.userData), 'utf8'))
    assert.equal(m.kind, 'ok')
    if (m.kind !== 'ok') return
    realIo.writeManifest(paths.userData, { ...m.manifest, pending: { release: { version: '20250301', date: '2025-03-01', fileName: 'x' }, installedAt: '', files: [] } })
    await realIo.rename(paths.packDir, paths.oldDir)
    await stillV1(r, 'after a crash')
    assert.equal(await recover(paths), 'clean')
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a cross-drive rename is said plainly', async () => {
  const r = await updateReady()
  try {
    r.io = faulty({ rename: (n) => n === 1 }, 'EXDEV')
    assert.match((await r.service.install()).message, /different drive/)
    r.io = realIo
    await stillV1(r, 'EXDEV')
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a link inside the Brewall folder is never followed or copied, and its target survives', async () => {
  const r = await updateReady()
  try {
    const target = join(r.root, 'elsewhere')
    mkdirSync(target)
    writeFileSync(join(target, 'precious.txt'), 'keep me')
    symlinkSync(target, join(r.pack, 'linked'), 'junction')
    const res = await r.service.install()
    assert.ok(res.ok, res.message)
    assert.match(res.message, /1 linked folder\(s\) or file\(s\) in it were not carried over/)
    assert.equal(readFileSync(join(target, 'precious.txt'), 'utf8'), 'keep me')
    assert.equal(existsSync(join(r.pack, 'linked')), false)
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('a record for another EverQuest folder can be forgotten without touching any map file', async () => {
  const r = rig(siteWith({ '20240109': buildZip(packFiles('a')) }))
  try {
    const paths = packPaths(r.eqRoot, join(r.root, 'userData'))
    realIo.writeManifest(paths.userData, {
      version: 1,
      release: { version: '20240109', date: '2024-01-09', fileName: 'brewall-20240109.zip' },
      installedAt: '',
      packDir: join(r.root, 'OtherEQ', 'maps', 'Brewall'),
      files: [{ name: 'zone0.txt', sha256: 'a'.repeat(64), size: 1 }]
    })
    const v = await r.service.view()
    assert.equal(v.state, 'manifest-problem')
    assert.match(v.problem ?? '', /different EverQuest folder/)
    const res = await r.service.forget()
    assert.ok(res.ok)
    assert.equal(res.view.state, 'not-installed')
    assert.ok(gameMapIntact(r))
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})

test('empty map files, stored or deflated, install as empty files', async () => {
  const r = rig(siteWith({ '20240109': buildZip(packFiles('a')) }))
  try {
    assert.ok((await r.service.install()).ok)
    assert.equal(readFileSync(join(r.pack, 'zone0_3.txt')).length, 0)
    assert.equal(readFileSync(join(r.pack, 'zone1_3.txt')).length, 0)
    assert.equal(readFileSync(join(r.pack, 'stored.txt'), 'latin1'), mapText(999, 'a').toString('latin1'))
  } finally {
    rmSync(r.root, { recursive: true, force: true })
  }
})
