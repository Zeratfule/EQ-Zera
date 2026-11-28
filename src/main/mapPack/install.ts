// install.ts - put a checked Brewall pack into `<EQ folder>\maps\Brewall`, update it, take it out.
// Electron-free: every root is passed in, so tests/mapPack.test.mts runs it against temp folders.
//
// ATOMIC BY FOLDER. The new set is unpacked into a staging folder beside `maps` (on the same
// drive, and outside `maps` so a half-built set never shows in the game's folder list), then
// swapped in with two renames. A failure before the swap leaves the installed set untouched; a
// failure between the renames puts the old folder back.
//
// FILES THE PLAYER CHANGED ARE THEIRS. Ownership is by content (./manifest.ts): on Update a file
// in the folder whose bytes are not the ones EQ Zera wrote (the in-game map editor saves into the
// chosen map set), or a file EQ Zera never wrote, is carried into the new folder as it is; on
// Remove it is left in place. Both say how many.
//
// NOTHING OUTSIDE `maps\Brewall` AND THE TWO STAGING FOLDERS IS EVER WRITTEN. The game's own maps
// (`maps\*.txt`) are never opened for writing.

import { existsSync } from 'node:fs'
import { copyFile, cp, readFile, readdir, rename, rm, rmdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { BREWALL_FOLDER, type MapPackRefusal, type MapPackRelease } from '../../shared/mapPack'
import { checkArchive, extractTo, safeJoin } from './archive'
import { deleteManifest, owns, readManifest, sameDir, writeManifest, type Manifest, type ManifestFile, type ManifestRead } from './manifest'

export interface PackPaths {
  mapsDir: string
  packDir: string
  stageDir: string
  oldDir: string
  userData: string
}

export function packPaths(eqRoot: string, userData: string): PackPaths {
  const mapsDir = join(eqRoot, 'maps')
  return {
    mapsDir,
    packDir: join(mapsDir, BREWALL_FOLDER),
    stageDir: join(eqRoot, '.eqzera-brewall-new'),
    oldDir: join(eqRoot, '.eqzera-brewall-old'),
    userData
  }
}

/** A refusal or a failure with the reason the card shows. */
export class PackRefusal extends Error {
  constructor(
    readonly reason: MapPackRefusal,
    detail = ''
  ) {
    super(detail || reason)
  }
}

export type RunState = 'clear' | 'running' | 'unknown'

/** Throws the running refusal unless the game is known to be closed. */
export function requireClosed(state: RunState): void {
  if (state === 'running') throw new PackRefusal('running')
  if (state === 'unknown') throw new PackRefusal('cannot-check')
}

/** Why the manifest cannot be acted on, in a sentence; null when it can. */
export function manifestProblem(read: ManifestRead, paths: PackPaths): string | null {
  if (read.kind === 'corrupt') return "EQ Zera's record of the map files it wrote is unreadable."
  if (read.kind === 'none') return null
  if (read.invalid > 0) return `${String(read.invalid)} entries in EQ Zera's record of the map files could not be read.`
  if (read.manifest.files.length > 0 && !sameDir(read.manifest.packDir, paths.packDir)) {
    return 'The map pack is installed in a different EverQuest folder. Switch the folder back under Game to update or remove it there.'
  }
  return null
}

/** The manifest when it is usable and names files, else null. */
function liveManifest(read: ManifestRead): Manifest | null {
  return read.kind === 'ok' && read.manifest.files.length > 0 ? read.manifest : null
}

export interface Inspection {
  state: 'no-game' | 'not-installed' | 'installed' | 'folder-taken' | 'manifest-problem'
  manifest: Manifest | null
  problem: string | null
  missing: number
  changed: number
}

/** How many of our files are gone, and how many changed size (cheap: a stat each, no hashing). */
async function countDrift(m: Manifest, packDir: string): Promise<{ missing: number; changed: number }> {
  let missing = 0
  let changed = 0
  for (const f of m.files) {
    const p = safeJoin(packDir, f.name)
    const s = p === null ? null : await stat(p).catch(() => null)
    if (s === null) missing += 1
    else if (s.size !== f.size) changed += 1
  }
  return { missing, changed }
}

/** Where things stand. Reads, never writes. */
export async function inspect(paths: PackPaths): Promise<Inspection> {
  const none = { manifest: null, problem: null, missing: 0, changed: 0 }
  if (!existsSync(paths.mapsDir)) return { ...none, state: 'no-game' }
  const read = readManifest(paths.userData)
  const problem = manifestProblem(read, paths)
  if (problem !== null) return { ...none, state: 'manifest-problem', problem }
  const manifest = liveManifest(read)
  if (manifest === null) return { ...none, state: existsSync(paths.packDir) ? 'folder-taken' : 'not-installed' }
  return { ...none, state: 'installed', manifest, ...(await countDrift(manifest, paths.packDir)) }
}

/**
 * Carry every file of the current folder that is not EQ Zera's own bytes into the new folder
 * (over the pack's copy of the same name). Answers the names carried.
 */
async function carryPlayerFiles(packDir: string, stageDir: string, old: Manifest): Promise<Set<string>> {
  const ours = new Map(old.files.map((f) => [f.name.toLowerCase(), f]))
  const kept = new Set<string>()
  for (const e of await readdir(packDir, { withFileTypes: true })) {
    const src = join(packDir, e.name)
    const dest = safeJoin(stageDir, e.name)
    if (dest === null) continue
    if (e.isDirectory()) {
      // Copied, never moved: a failure before the swap must leave the current folder whole.
      await cp(src, dest, { recursive: true, force: true })
      kept.add(e.name.toLowerCase())
      continue
    }
    const entry = ours.get(e.name.toLowerCase())
    if (entry && owns(entry, await readFile(src))) continue
    await rm(dest, { force: true })
    await copyFile(src, dest)
    kept.add(e.name.toLowerCase())
  }
  return kept
}

/** The journal: new files (accepting the old bytes of the same name) plus old-only entries. */
function journal(next: ManifestFile[], old: Manifest | null): ManifestFile[] {
  if (!old) return next
  const before = new Map(old.files.map((f) => [f.name.toLowerCase(), f]))
  const out = next.map((f) => {
    const was = before.get(f.name.toLowerCase())
    return was ? { ...f, accept: [was.sha256, ...was.accept] } : f
  })
  const names = new Set(next.map((f) => f.name.toLowerCase()))
  return [...out, ...old.files.filter((f) => !names.has(f.name.toLowerCase()))]
}

/** Swap the staged folder in. On a failure between the renames the old folder is put back. */
async function swapIn(paths: PackPaths): Promise<void> {
  const hadOld = existsSync(paths.packDir)
  if (hadOld) await rename(paths.packDir, paths.oldDir)
  try {
    await rename(paths.stageDir, paths.packDir)
  } catch (err) {
    if (hadOld) await rename(paths.oldDir, paths.packDir)
    throw err
  }
}

export interface InstallDeps {
  /** Asked again right before the swap: unpacking takes seconds and the game can start. */
  runState: () => RunState
  now: () => Date
  onFile?: (done: number, total: number) => void
}

export interface InstallOutcome {
  written: number
  /** Files of the player's carried over from the previous folder. */
  kept: number
}

async function stage(paths: PackPaths, zip: Buffer, deps: InstallDeps): Promise<ManifestFile[]> {
  const check = checkArchive(zip)
  if (!check.ok) throw new PackRefusal('bad-pack', check.reason)
  await rm(paths.stageDir, { recursive: true, force: true })
  await rm(paths.oldDir, { recursive: true, force: true })
  try {
    return await extractTo(zip, check.files, paths.stageDir, deps.onFile)
  } catch (err) {
    await rm(paths.stageDir, { recursive: true, force: true })
    throw new PackRefusal('bad-pack', err instanceof Error ? err.message : String(err))
  }
}

/** Install or update. The caller has checked acceptance and that the game is closed. */
export async function installPack(paths: PackPaths, zip: Buffer, release: MapPackRelease, deps: InstallDeps): Promise<InstallOutcome> {
  const read = readManifest(paths.userData)
  const problem = manifestProblem(read, paths)
  if (problem !== null) throw new PackRefusal('manifest-problem', problem)
  const old = liveManifest(read)
  if (old === null && existsSync(paths.packDir)) throw new PackRefusal('folder-taken')
  const files = await stage(paths, zip, deps)
  try {
    const kept = old && existsSync(paths.packDir) ? await carryPlayerFiles(paths.packDir, paths.stageDir, old) : new Set<string>()
    requireClosed(deps.runState())
    const base = { version: 1 as const, release: { version: release.version, date: release.date, fileName: release.fileName }, packDir: paths.packDir }
    writeManifest(paths.userData, { ...base, installedAt: old?.installedAt ?? '', files: journal(files, old) })
    await swapIn(paths)
    const ours = files.filter((f) => !kept.has(f.name.toLowerCase()))
    writeManifest(paths.userData, { ...base, installedAt: deps.now().toISOString(), files: ours })
    await rm(paths.oldDir, { recursive: true, force: true })
    return { written: ours.length, kept: kept.size }
  } finally {
    await rm(paths.stageDir, { recursive: true, force: true })
  }
}

export interface RemoveOutcome {
  removed: number
  /** Files of ours the player changed since: left in place. */
  kept: number
}

/** Take out exactly the files EQ Zera wrote and still hold its bytes. The caller checked the game is closed. */
export async function removePack(paths: PackPaths): Promise<RemoveOutcome> {
  const read = readManifest(paths.userData)
  const problem = manifestProblem(read, paths)
  if (problem !== null) throw new PackRefusal('manifest-problem', problem)
  const m = liveManifest(read)
  let removed = 0
  let kept = 0
  for (const f of m?.files ?? []) {
    const p = safeJoin(paths.packDir, f.name)
    const bytes = p === null ? null : await readFile(p).catch(() => null)
    if (p === null || bytes === null) continue
    if (owns(f, bytes)) {
      await unlink(p)
      removed += 1
    } else kept += 1
  }
  if (existsSync(paths.packDir) && (await readdir(paths.packDir)).length === 0) await rmdir(paths.packDir)
  deleteManifest(paths.userData)
  return { removed, kept }
}
