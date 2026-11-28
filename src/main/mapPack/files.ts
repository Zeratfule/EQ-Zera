// files.ts - the disk half of the in-game map pack (shared/mapPack.ts has the why). Electron-free:
// every folder is passed in, so the tests run it against temp folders and never the real install.
//
// WHAT IS WRITTEN: one `<zone>_3.txt` per zone with labels, in `<EQ root>\maps`, and nothing else
// in the game folder. Nothing the game ships is ever modified:
//   * a zone whose `_3.txt` does not exist gets a new file;
//   * a zone whose `_3.txt` exists and is EMPTY (the zero-byte files the in-game map editor leaves
//     behind - three on the owner's install) is ADOPTED: its bytes are backed up first, and Remove
//     puts them back;
//   * a zone whose `_3.txt` holds somebody else's labels is SKIPPED and named on the card. Merging
//     into it would need a delimiter, and the map format has no comment syntax to carry one.
//
// THE MANIFEST (`<userData>\map-pack\manifest.json`) records every file with the SHA-256 of what we
// wrote, so Remove deletes exactly our bytes: a file something else changed since (the in-game map
// editor saving layer 3, say) is left where it is and counted, never deleted. The manifest is
// written BEFORE the files, so a crash part-way leaves files the next Install or Remove still owns.
// Every write is atomic (temp file + rename), like the Luclin GlobalLoad.txt edit.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMapText } from '../maps/parseMap'
import { EMPTY_MAP_PACK_COUNTS, MAP_PACK_LAYER, type MapPackCounts } from '../../shared/mapPack'
import { fitToMap, packFileText, runSteps, type PackBounds, type PackLabel, type ShippedPoint } from '../../shared/mapPackLabels'
import type { MapLayer, ZoneShort } from '../../shared/maps'

export const USERDATA_DIR = 'map-pack'
export const MANIFEST_FILE = 'manifest.json'
export const BACKUP_DIR = 'backups'
/** Who made the labels, recorded with them (the map format cannot carry a comment). */
export const CREDIT =
  'EQ Zera in-game map labels. Named mobs from the EverQuest Legends wiki bestiary; quest NPCs and ground spawns from its quest pages. Colours follow the eqmaps.info mapping standards.'

export interface ManifestFile {
  /** File name in the maps folder, as written. */
  name: string
  sha256: string
  labels: number
  /** The file existed (empty) before we wrote it; Remove restores `backups/<name>` instead of deleting. */
  adopted: boolean
}

export interface Manifest {
  version: 1
  credit: string
  installedAt: string
  /** The maps folder these files are in. */
  mapsDir: string
  /** Hash of everything written: what "outdated" is judged against. */
  packHash: string
  files: ManifestFile[]
}

export interface PlannedFile {
  stem: ZoneShort
  name: string
  text: string
  labels: PackLabel[]
}

export interface Plan {
  files: PlannedFile[]
  counts: MapPackCounts
  skippedZones: string[]
  packHash: string
}

export const sha256 = (text: string): string => createHash('sha256').update(text, 'latin1').digest('hex')

export const mapsDirOf = (root: string): string => join(root, 'maps')

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'latin1')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

/** Replace the file in one step where the OS allows it; a direct write where it does not. */
function writeAtomically(path: string, text: string): void {
  const tmp = `${path}.eqzera-tmp`
  writeFileSync(tmp, text, 'latin1')
  try {
    renameSync(tmp, path)
  } catch {
    writeFileSync(path, text, 'latin1')
    rmSync(tmp, { force: true })
  }
}

/** Is there a maps folder to write into? */
export function hasMapsDir(mapsDir: string): boolean {
  try {
    return statSync(mapsDir).isDirectory()
  } catch {
    return false
  }
}

/** Lower-cased file name -> the name on disk (Windows is case-insensitive; the corpus is mixed-case). */
function listing(mapsDir: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const n of readdirSync(mapsDir)) out.set(n.toLowerCase(), n)
  return out
}

// ---- the manifest ------------------------------------------------------------------------

const manifestPath = (userData: string): string => join(userData, USERDATA_DIR, MANIFEST_FILE)
const backupPath = (userData: string, name: string): string => join(userData, USERDATA_DIR, BACKUP_DIR, name)

function isManifest(v: unknown): v is Manifest {
  if (typeof v !== 'object' || v === null) return false
  const m = v as Partial<Manifest>
  return m.version === 1 && typeof m.mapsDir === 'string' && typeof m.packHash === 'string' && Array.isArray(m.files)
}

/** The manifest, or null when there is none (or it is unreadable: then nothing is ours to touch). */
export function readManifest(userData: string): Manifest | null {
  const text = readText(manifestPath(userData))
  if (text === null) return null
  try {
    const v: unknown = JSON.parse(text)
    return isManifest(v) ? v : null
  } catch {
    return null
  }
}

function writeManifest(userData: string, m: Manifest): void {
  mkdirSync(join(userData, USERDATA_DIR), { recursive: true })
  writeAtomically(manifestPath(userData), JSON.stringify(m, null, 2))
}

/** A file is ours when it holds exactly the bytes we wrote. */
function entryFor(m: Manifest | null, mapsDir: string, name: string): ManifestFile | undefined {
  if (m?.mapsDir !== mapsDir) return undefined
  return m.files.find((f) => f.name.toLowerCase() === name.toLowerCase())
}

// ---- planning ----------------------------------------------------------------------------

interface ShippedMap {
  points: ShippedPoint[]
  bounds: PackBounds | null
}

/** The shipped map's labels (base, `_1`, `_2`) and its base geometry's extent. Never reads `_3`. */
function shippedMap(mapsDir: string, names: Map<string, string>, stem: string, base: string): ShippedMap {
  const points: ShippedPoint[] = []
  let bounds: PackBounds | null = null
  const layers: [MapLayer, string | undefined][] = [
    [0, base],
    [1, names.get(`${stem}_1.txt`)],
    [2, names.get(`${stem}_2.txt`)]
  ]
  for (const [layer, name] of layers) {
    if (name === undefined) continue
    const parsed = parseMapText(readText(join(mapsDir, name)) ?? '', layer)
    for (const p of parsed.points) points.push({ x: p.x, y: p.y, label: p.label })
    if (layer === 0) bounds = boundsOf(parsed.lines.coords)
  }
  return { points, bounds }
}

function boundsOf(coords: readonly number[]): PackBounds | null {
  if (coords.length === 0) return null
  const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
  for (let i = 0; i < coords.length; i += 3) {
    b.minX = Math.min(b.minX, coords[i])
    b.maxX = Math.max(b.maxX, coords[i])
    b.minY = Math.min(b.minY, coords[i + 1])
    b.maxY = Math.max(b.maxY, coords[i + 1])
  }
  return b
}

/** Can we write `<stem>_3.txt`? Ours, absent and empty are writable; somebody else's labels are not. */
function writable(mapsDir: string, name: string | undefined, prev: Manifest | null): boolean {
  if (name === undefined) return true
  const current = readText(join(mapsDir, name))
  if (current === null || current.trim() === '') return true
  return entryFor(prev, mapsDir, name)?.sha256 === sha256(current)
}

function tally(counts: MapPackCounts, labels: readonly PackLabel[]): void {
  counts.zones += 1
  counts.labels += labels.length
  for (const l of labels) {
    if (l.kind === 'mob') counts.mobs += 1
    else if (l.kind === 'quest') counts.questNpcs += 1
    else counts.groundSpawns += 1
  }
}

/**
 * What an install would write now: for every stem with a base map, the candidates that are not
 * already on the shipped map and not off it. Reads, never writes.
 */
export function planPack(mapsDir: string, candidates: ReadonlyMap<ZoneShort, readonly PackLabel[]>, prev: Manifest | null): Plan {
  return runSteps(planSteps(mapsDir, candidates, prev))
}

/** `planPack`, one zone per step (shared/mapPackLabels.ts `runSteps`). */
export function* planSteps(mapsDir: string, candidates: ReadonlyMap<ZoneShort, readonly PackLabel[]>, prev: Manifest | null): Generator<void, Plan> {
  const names = listing(mapsDir)
  const counts: MapPackCounts = { ...EMPTY_MAP_PACK_COUNTS }
  const files: PlannedFile[] = []
  const skippedZones: string[] = []
  for (const stem of [...candidates.keys()].sort()) {
    yield
    const base = names.get(`${stem}.txt`)
    if (base === undefined) continue
    const shipped = shippedMap(mapsDir, names, stem, base)
    const fit = fitToMap(candidates.get(stem) ?? [], shipped.points, shipped.bounds)
    counts.alreadyOnMap += fit.alreadyOnMap
    counts.offMap += fit.offMap
    if (fit.kept.length === 0) continue
    const existing = names.get(`${stem}_${String(MAP_PACK_LAYER)}.txt`)
    if (!writable(mapsDir, existing, prev)) {
      skippedZones.push(stem)
      continue
    }
    tally(counts, fit.kept)
    files.push({ stem, name: existing ?? `${stem}_${String(MAP_PACK_LAYER)}.txt`, text: packFileText(fit.kept), labels: fit.kept })
  }
  const packHash = sha256(files.map((f) => `${f.name}\n${f.text}`).join('\n'))
  return { files, counts, skippedZones, packHash }
}

// ---- status ------------------------------------------------------------------------------

export interface Inspection {
  missing: number
  changed: number
}

/** Which of our files are gone, and which were changed by something else since. */
export function inspectInstalled(m: Manifest): Inspection {
  let missing = 0
  let changed = 0
  for (const f of m.files) {
    const current = readText(join(m.mapsDir, f.name))
    if (current === null) missing += 1
    else if (sha256(current) !== f.sha256) changed += 1
  }
  return { missing, changed }
}

// ---- install / remove --------------------------------------------------------------------

/** Take one of our files back out: restore the adopted original, or delete. Changed files stay. */
function takeBack(userData: string, mapsDir: string, f: ManifestFile): 'removed' | 'restored' | 'kept' | 'absent' {
  const path = join(mapsDir, f.name)
  const current = readText(path)
  if (current === null) return 'absent'
  if (sha256(current) !== f.sha256) return 'kept'
  if (f.adopted) {
    writeAtomically(path, readText(backupPath(userData, f.name)) ?? '')
    return 'restored'
  }
  unlinkSync(path)
  return 'removed'
}

export interface InstallOutcome {
  written: number
  unchanged: number
  /** Files of a previous install the new plan no longer has, taken back out. */
  retired: number
}

/** Back up a file we are about to adopt, once: the first backup is the original. */
function backUp(userData: string, mapsDir: string, name: string): boolean {
  const current = readText(join(mapsDir, name))
  if (current === null) return false
  const dest = backupPath(userData, name)
  if (!existsSync(dest)) {
    mkdirSync(join(userData, USERDATA_DIR, BACKUP_DIR), { recursive: true })
    writeFileSync(dest, current, 'latin1')
  }
  return true
}

/**
 * Write the plan. Idempotent: a file already holding the planned bytes is not rewritten. Files of
 * a previous install the plan no longer carries are taken back out (or left, when changed).
 */
export function installPack(mapsDir: string, userData: string, plan: Plan, now: Date): InstallOutcome {
  const prev = readManifest(userData)
  const files: ManifestFile[] = plan.files.map((p) => {
    const before = entryFor(prev, mapsDir, p.name)
    const adopted = before ? before.adopted : backUp(userData, mapsDir, p.name)
    return { name: p.name, sha256: sha256(p.text), labels: p.labels.length, adopted }
  })
  const planned = new Set(files.map((f) => f.name.toLowerCase()))
  let retired = 0
  for (const f of prev?.files ?? []) {
    if (prev === null || (prev.mapsDir === mapsDir && planned.has(f.name.toLowerCase()))) continue
    if (takeBack(userData, prev.mapsDir, f) !== 'absent') retired += 1
  }
  // The manifest first: from here on, a crash leaves files the next Install or Remove still owns.
  writeManifest(userData, { version: 1, credit: CREDIT, installedAt: now.toISOString(), mapsDir, packHash: plan.packHash, files })
  let written = 0
  let unchanged = 0
  for (const p of plan.files) {
    const path = join(mapsDir, p.name)
    if (readText(path) === p.text) {
      unchanged += 1
      continue
    }
    writeAtomically(path, p.text)
    written += 1
  }
  return { written, unchanged, retired }
}

export interface RemoveOutcome {
  removed: number
  restored: number
  /** Files something else changed since we wrote them: left in place. */
  kept: number
}

/** Take every file of ours back out, then forget the manifest and the backups. */
export function removePack(userData: string): RemoveOutcome {
  const m = readManifest(userData)
  const out: RemoveOutcome = { removed: 0, restored: 0, kept: 0 }
  if (m === null) return out
  for (const f of m.files) {
    const r = takeBack(userData, m.mapsDir, f)
    if (r === 'removed') out.removed += 1
    else if (r === 'restored') out.restored += 1
    else if (r === 'kept') out.kept += 1
  }
  rmSync(join(userData, USERDATA_DIR), { recursive: true, force: true })
  return out
}
