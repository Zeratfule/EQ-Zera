// install.ts - put a checked Brewall pack into `<EQ folder>\maps\Brewall`, update it, take it out.
// Electron-free: every root is passed in, so tests/mapPack.test.mts runs it against temp folders.
//
// ATOMIC BY FOLDER, JOURNALLED. The new set is unpacked into a staging folder beside `maps` (on
// the same drive, and outside `maps` so a half-built set never shows in the game's folder list).
// The manifest records the new release as PENDING, the current folder is renamed aside, the stage
// is renamed in, and only then is the new release committed. Any failure on the way runs
// ./recover.ts, which reads where the swap stopped and finishes or undoes it, and the ORIGINAL
// error is what the caller sees. A crash is recovered the same way the next time the card looks
// (with the game closed). The aside folder can hold the player's files and is never deleted
// while it is the only copy.
//
// FILES THE PLAYER CHANGED ARE THEIRS. Ownership is by content (./manifest.ts): on Update a file
// in the folder whose bytes are not the ones EQ Zera wrote (the in-game map editor saves into the
// chosen map set), or a file EQ Zera never wrote, is carried into the new folder as it is; on
// Remove it is left in place. Both say how many. Links (symlinks, junctions) are never followed.
//
// NOTHING OUTSIDE `maps\Brewall` AND THE TWO STAGING FOLDERS IS EVER WRITTEN. The game's own maps
// (`maps\*.txt`) are never opened for writing.

import { existsSync } from 'node:fs'
import { copyFile, cp, lstat, readFile, readdir, rm, rmdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { BREWALL_FOLDER, type MapPackRefusal, type MapPackRelease } from '../../shared/mapPack'
import { checkArchive, extractTo, safeJoin } from './archive'
import { deleteManifest, owns, readManifest, sameDir, type Manifest, type ManifestFile, type ManifestRead } from './manifest'
import { interrupted, realIo, recover, type SwapIo } from './recover'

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

export const OTHER_FOLDER = 'The map pack is recorded as installed in a different EverQuest folder.'

/** Why the manifest cannot be acted on, in a sentence; null when it can. */
export function manifestProblem(read: ManifestRead, paths: PackPaths): string | null {
  if (read.kind === 'corrupt') return "EQ Zera's record of the map files it wrote is unreadable."
  if (read.kind === 'none') return null
  if (read.invalid > 0) return `${String(read.invalid)} entries in EQ Zera's record of the map files could not be read.`
  const m = read.manifest
  if ((m.files.length > 0 || m.pending) && !sameDir(m.packDir, paths.packDir)) return OTHER_FOLDER
  return null
}

/** The manifest when it is usable and names files, else null. */
function liveManifest(read: ManifestRead): Manifest | null {
  return read.kind === 'ok' && read.manifest.files.length > 0 ? read.manifest : null
}

export interface Inspection {
  state: 'no-game' | 'not-installed' | 'installed' | 'folder-taken' | 'manifest-problem' | 'interrupted'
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

/** Where things stand. Reads, never writes (recovery is ./recover.ts, run by the caller). */
export async function inspect(paths: PackPaths): Promise<Inspection> {
  const none = { manifest: null, problem: null, missing: 0, changed: 0 }
  if (!existsSync(paths.mapsDir)) return { ...none, state: 'no-game' }
  const read = readManifest(paths.userData)
  const problem = manifestProblem(read, paths)
  if (problem !== null) return { ...none, state: 'manifest-problem', problem }
  if (interrupted(paths, read.kind === 'ok' ? read.manifest : null)) return { ...none, state: 'interrupted' }
  const manifest = liveManifest(read)
  if (manifest === null) return { ...none, state: existsSync(paths.packDir) ? 'folder-taken' : 'not-installed' }
  return { ...none, state: 'installed', manifest, ...(await countDrift(manifest, paths.packDir)) }
}

interface Carried {
  /** Names (lowercased) of the player's files now in the stage. */
  kept: Set<string>
  /** Links left out: never followed, never copied. */
  links: number
}

/**
 * Copy every entry of the current folder that is not EQ Zera's own bytes into the stage (over
 * the pack's copy of the same name). Copied, never moved: a failure before the swap must leave the
 * current folder whole.
 */
async function carryPlayerFiles(packDir: string, stageDir: string, old: Manifest): Promise<Carried> {
  const ours = new Map(old.files.map((f) => [f.name.toLowerCase(), f]))
  const out: Carried = { kept: new Set<string>(), links: 0 }
  for (const e of await readdir(packDir, { withFileTypes: true })) {
    const src = join(packDir, e.name)
    const dest = safeJoin(stageDir, e.name)
    if (dest === null) continue
    if (e.isSymbolicLink()) {
      out.links += 1
      continue
    }
    const entry = e.isFile() ? ours.get(e.name.toLowerCase()) : undefined
    if (entry && owns(entry, await readFile(src))) continue
    await rm(dest, { recursive: true, force: true })
    if (e.isDirectory()) await cp(src, dest, { recursive: true, verbatimSymlinks: true })
    else if (e.isFile()) await copyFile(src, dest)
    else continue
    out.kept.add(e.name.toLowerCase())
  }
  return out
}

export interface InstallDeps {
  /** Asked again right before the swap: unpacking takes seconds and the game can start. */
  runState: () => RunState
  now: () => Date
  onFile?: (done: number, total: number) => void
  /** Fault-injection seam for the renames and manifest writes (tests). */
  io?: SwapIo
}

export interface InstallOutcome {
  written: number
  /** Files of the player's carried over from the previous folder. */
  kept: number
  /** Links in the previous folder that were left out. */
  links: number
}

async function stage(paths: PackPaths, zip: Buffer, deps: InstallDeps): Promise<ManifestFile[]> {
  const check = checkArchive(zip)
  if (!check.ok) throw new PackRefusal('bad-pack', check.reason)
  await rm(paths.stageDir, { recursive: true, force: true })
  try {
    return await extractTo(zip, check.files, paths.stageDir, deps.onFile)
  } catch (err) {
    await rm(paths.stageDir, { recursive: true, force: true })
    throw new PackRefusal('bad-pack', err instanceof Error ? err.message : String(err))
  }
}

/** The swap itself: the current folder aside (if any), the stage in. Never deletes anything. */
async function swapIn(paths: PackPaths, io: SwapIo): Promise<void> {
  if (existsSync(paths.packDir)) await io.rename(paths.packDir, paths.oldDir)
  await io.rename(paths.stageDir, paths.packDir)
}

const INTERRUPTED = 'an earlier install was interrupted and could not be finished; close EverQuest and look again'

const EMPTY: Manifest ={ version: 1, release: { version: '', date: '', fileName: '' }, installedAt: '', packDir: '', files: [] }

/** Refuse to start on top of an unresolved record or leftover folders. */
function startingPoint(paths: PackPaths): Manifest | null {
  const read = readManifest(paths.userData)
  const problem = manifestProblem(read, paths)
  if (problem !== null) throw new PackRefusal('manifest-problem', problem)
  if (interrupted(paths, read.kind === 'ok' ? read.manifest : null)) throw new PackRefusal('write-failed', INTERRUPTED)
  const old = liveManifest(read)
  if (old === null && existsSync(paths.packDir)) throw new PackRefusal('folder-taken')
  return old
}

/** Install or update. The caller has checked acceptance, that the game is closed, and recovered. */
export async function installPack(paths: PackPaths, zip: Buffer, release: MapPackRelease, deps: InstallDeps): Promise<InstallOutcome> {
  const io = deps.io ?? realIo
  const old = startingPoint(paths)
  const files = await stage(paths, zip, deps)
  let out: InstallOutcome | null = null
  try {
    const carried = old && existsSync(paths.packDir) ? await carryPlayerFiles(paths.packDir, paths.stageDir, old) : { kept: new Set<string>(), links: 0 }
    requireClosed(deps.runState())
    const ours = files.filter((f) => !carried.kept.has(f.name.toLowerCase()))
    const base = { ...(old ?? EMPTY), packDir: paths.packDir }
    const pending = { release: { version: release.version, date: release.date, fileName: release.fileName }, installedAt: deps.now().toISOString(), files: ours }
    io.writeManifest(paths.userData, { ...base, pending })
    out = { written: ours.length, kept: carried.kept.size, links: carried.links }
    await swapIn(paths, io)
    io.writeManifest(paths.userData, { version: 1, packDir: paths.packDir, ...pending })
  } catch (err) {
    // Finish or undo whatever the failure left. If that finished the swap the install stands;
    // otherwise the ORIGINAL error is the one reported, never a later rollback's.
    const r = await recover(paths, io).catch(() => 'failed' as const)
    if (r !== 'completed' || out === null) throw err
  }
  if (out === null) throw new PackRefusal('write-failed')
  await rm(paths.oldDir, { recursive: true, force: true }).catch(() => undefined)
  await rm(paths.stageDir, { recursive: true, force: true }).catch(() => undefined)
  return out
}

export interface RemoveOutcome {
  removed: number
  /** Files of ours the player changed (or replaced with something else) since: left in place. */
  kept: number
}

/** Delete one of our files if it is still a plain file holding our bytes. Answers what happened. */
async function removeOne(packDir: string, f: ManifestFile): Promise<'removed' | 'kept' | 'gone'> {
  const p = safeJoin(packDir, f.name)
  const s = p === null ? null : await lstat(p).catch(() => null)
  if (p === null || s === null) return 'gone'
  if (!s.isFile() || !owns(f, await readFile(p))) return 'kept'
  await unlink(p)
  return 'removed'
}

/** Take out exactly the files EQ Zera wrote and still hold its bytes. The caller checked the game is closed and recovered. */
export async function removePack(paths: PackPaths): Promise<RemoveOutcome> {
  const read = readManifest(paths.userData)
  const problem = manifestProblem(read, paths)
  if (problem !== null) throw new PackRefusal('manifest-problem', problem)
  if (interrupted(paths, read.kind === 'ok' ? read.manifest : null)) throw new PackRefusal('write-failed', INTERRUPTED)
  const out: RemoveOutcome = { removed: 0, kept: 0 }
  for (const f of liveManifest(read)?.files ?? []) {
    const r = await removeOne(paths.packDir, f)
    if (r !== 'gone') out[r] += 1
  }
  if (existsSync(paths.packDir) && (await readdir(paths.packDir)).length === 0) await rmdir(paths.packDir)
  deleteManifest(paths.userData)
  return out
}

/** Forget a record that cannot be acted on (another EQ folder, unreadable). Touches no map file. */
export function forgetPack(paths: PackPaths): void {
  deleteManifest(paths.userData)
}
