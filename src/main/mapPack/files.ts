// files.ts - the disk half of the in-game map pack (shared/mapPack.ts has the why). Electron-free:
// every folder is passed in, so the tests run it against temp folders and never the real install.
//
// WHAT IS WRITTEN: one `<zone>_3.txt` per zone with labels, in `<EQ root>\maps`, and nothing else
// in the game folder. Nothing the game ships is ever modified:
//   * a zone whose `_3.txt` does not exist gets a new file;
//   * a zone whose `_3.txt` exists and is BLANK (the zero-byte files the in-game map editor leaves
//     behind - three on the owner's install) is ADOPTED: its bytes are backed up first, and Remove
//     puts them back;
//   * a zone whose `_3.txt` holds somebody else's labels is SKIPPED and named on the card. Merging
//     into it would need a delimiter, and the map format has no comment syntax to carry one.
//
// OWNERSHIP is ./manifest.ts's: by content hash, journalled across an update so a failure part-way
// never orphans a file. Remove deletes exactly our bytes, restores adopted originals, leaves a file
// something else changed since, and keeps the manifest and backups while ANY entry is unresolved.
// Every write is atomic (temp file + rename); a temp file of ours left by a crash is swept.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMapText } from '../maps/parseMap'
import { MAP_PACK_LAYER, emptyMapPackCounts, type MapPackCategories, type MapPackCounts } from '../../shared/mapPack'
import { runSteps, type PackLabel } from '../../shared/mapPackLabels'
import { layoutZone, packFileText, type PackBounds, type ShippedPoint } from '../../shared/mapPackLayout'
import type { MapLayer, ZoneShort } from '../../shared/maps'
import {
  BACKUP_DIR,
  CREDIT,
  USERDATA_DIR,
  backupPath,
  owns,
  readManifest,
  sameDir,
  sha256,
  writeAtomically,
  writeManifest,
  type Manifest,
  type ManifestFile
} from './manifest'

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

export const mapsDirOf = (root: string): string => join(root, 'maps')

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'latin1')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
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

/** The entries of `m` that are about THIS maps folder (none, for a manifest of another folder). */
export function entriesHere(m: Manifest | null, mapsDir: string): ManifestFile[] {
  return m !== null && sameDir(m.mapsDir, mapsDir) ? m.files : []
}

const entryNamed = (files: readonly ManifestFile[], name: string): ManifestFile | undefined =>
  files.find((f) => f.name.toLowerCase() === name.toLowerCase())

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

/** Can we write `<stem>_3.txt`? Ours, absent and blank are writable; somebody else's labels are not. */
function writable(mapsDir: string, name: string | undefined, ours: readonly ManifestFile[]): boolean {
  if (name === undefined) return true
  const current = readText(join(mapsDir, name))
  if (current === null || current.trim() === '') return true
  const entry = entryNamed(ours, name)
  return entry !== undefined && owns(entry, current)
}

export function planPack(mapsDir: string, candidates: ReadonlyMap<ZoneShort, readonly PackLabel[]>, prev: Manifest | null, categories: MapPackCategories): Plan {
  return runSteps(planSteps(mapsDir, candidates, prev, categories))
}

/**
 * What an install would write now, one zone per step: for every stem with a base map, the chosen
 * kinds of candidate that are not already on the shipped map and not off it. Reads, never writes.
 */
export function* planSteps(mapsDir: string, candidates: ReadonlyMap<ZoneShort, readonly PackLabel[]>, prev: Manifest | null, categories: MapPackCategories): Generator<void, Plan> {
  const names = listing(mapsDir)
  const ours = entriesHere(prev, mapsDir)
  const counts = emptyMapPackCounts()
  const files: PlannedFile[] = []
  const skippedZones: string[] = []
  for (const stem of [...candidates.keys()].sort()) {
    yield
    const base = names.get(`${stem}.txt`)
    if (base === undefined) continue
    const shipped = shippedMap(mapsDir, names, stem, base)
    const zone = layoutZone(candidates.get(stem) ?? [], shipped.points, shipped.bounds, categories)
    counts.alreadyOnMap += zone.alreadyOnMap
    counts.offMap += zone.offMap
    for (const [k, n] of Object.entries(zone.byCategory)) counts.byCategory[k as keyof typeof zone.byCategory] += n
    if (zone.labels.length === 0) continue
    const existing = names.get(`${stem}_${String(MAP_PACK_LAYER)}.txt`)
    if (!writable(mapsDir, existing, ours)) {
      skippedZones.push(stem)
      continue
    }
    counts.zones += 1
    counts.labels += zone.labels.length
    files.push({ stem, name: existing ?? `${stem}_${String(MAP_PACK_LAYER)}.txt`, text: packFileText(zone.labels), labels: zone.labels })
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
    else if (!owns(f, current)) changed += 1
  }
  return { missing, changed }
}

// ---- install / remove --------------------------------------------------------------------

type TakeBack = 'removed' | 'restored' | 'kept' | 'absent'

/** Take one of our files back out: restore the adopted original, or delete. Changed files stay. */
function takeBack(userData: string, mapsDir: string, f: ManifestFile): TakeBack {
  const path = join(mapsDir, f.name)
  const current = readText(path)
  if (current === null) return 'absent'
  const original = f.adopted ? (readText(backupPath(userData, f.name)) ?? '') : null
  if (original !== null && current === original) return 'restored'
  if (!owns(f, current)) return 'kept'
  if (original !== null) {
    writeAtomically(path, original)
    return 'restored'
  }
  unlinkSync(path)
  return 'removed'
}

/** Back up a blank file we are about to adopt, once: the first backup is the original. */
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

/** A temp file of ours a crash left behind, for these names only. */
function sweepTemps(mapsDir: string, names: Iterable<string>): void {
  for (const n of names) rmSync(join(mapsDir, `${n}.eqzera-tmp`), { force: true })
}

export interface InstallOutcome {
  written: number
  unchanged: number
  /** Files of a previous install the new plan no longer has, taken back out. */
  retired: number
}

export interface InstallOptions {
  now: Date
  /** The file write; replaceable so a test can fail one mid-update. */
  write?: (path: string, text: string) => void
}

/** The manifest an install starts from; a corrupt one, or one for another folder, is refused by the caller. */
function previousHere(userData: string, mapsDir: string): ManifestFile[] {
  const read = readManifest(userData)
  if (read.kind === 'corrupt') throw new Error('the map-pack manifest is unreadable')
  if (read.kind === 'none') return []
  if (read.manifest.files.length > 0 && !sameDir(read.manifest.mapsDir, mapsDir)) throw new Error('the map pack is installed in another maps folder')
  return read.manifest.files
}

/**
 * Write the plan. Idempotent: a file already holding the planned bytes is not rewritten. Files of a
 * previous install the plan no longer carries are taken back out (or left, when changed). JOURNAL:
 * the manifest is written first with every file's old AND new hash, committed after the last write.
 */
export function installPack(mapsDir: string, userData: string, plan: Plan, opts: InstallOptions): InstallOutcome {
  const prev = previousHere(userData, mapsDir)
  sweepTemps(mapsDir, [...prev.map((f) => f.name), ...plan.files.map((p) => p.name)])
  const entries: ManifestFile[] = plan.files.map((p) => {
    const before = entryNamed(prev, p.name)
    const adopted = before ? before.adopted : backUp(userData, mapsDir, p.name)
    const accept = before ? [...new Set([before.sha256, ...before.accept])] : []
    return { name: p.name, sha256: sha256(p.text), accept, labels: p.labels.length, adopted }
  })
  const retiring = prev.filter((f) => entryNamed(entries, f.name) === undefined)
  const header = { version: 1 as const, credit: CREDIT, installedAt: opts.now.toISOString(), mapsDir, packHash: plan.packHash }
  writeManifest(userData, { ...header, files: [...entries, ...retiring] })
  let retired = 0
  for (const f of retiring) if (takeBack(userData, mapsDir, f) !== 'absent') retired += 1
  const write = opts.write ?? writeAtomically
  let written = 0
  for (const p of plan.files) {
    const path = join(mapsDir, p.name)
    if (readText(path) === p.text) continue
    write(path, p.text)
    written += 1
  }
  writeManifest(userData, { ...header, files: entries.map((e) => ({ ...e, accept: [] })) })
  return { written, unchanged: plan.files.length - written, retired }
}

export interface RemoveOutcome {
  removed: number
  restored: number
  /** Files something else changed since we wrote them: left in place. */
  kept: number
  /** Entries that could not be acted on (malformed, another folder, or an error). Manifest kept. */
  unresolved: number
}

/**
 * Take every file of ours in THIS maps folder back out. The manifest and backups are forgotten only
 * when every entry was resolved; otherwise they stay, so nothing EQ Zera wrote is ever orphaned.
 */
export function removePack(userData: string, mapsDir: string): RemoveOutcome {
  const out: RemoveOutcome = { removed: 0, restored: 0, kept: 0, unresolved: 0 }
  const read = readManifest(userData)
  if (read.kind === 'none') return out
  if (read.kind === 'corrupt') return { ...out, unresolved: 1 }
  const m = read.manifest
  out.unresolved = read.invalid
  if (!sameDir(m.mapsDir, mapsDir)) return { ...out, unresolved: out.unresolved + m.files.length }
  for (const f of m.files) {
    try {
      const r = takeBack(userData, mapsDir, f)
      if (r !== 'absent') out[r] += 1
    } catch {
      out.unresolved += 1
    }
  }
  if (out.unresolved === 0) rmSync(join(userData, USERDATA_DIR), { recursive: true, force: true })
  return out
}
