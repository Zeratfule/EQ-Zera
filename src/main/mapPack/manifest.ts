// manifest.ts - EQ Zera's record of every map file it wrote into `<EQ folder>\maps\Brewall`
// (`<userData>\map-pack\manifest.json`). Electron-free; ./install.ts and ./recover.ts write it.
//
// OWNERSHIP IS BY CONTENT: a file is ours when it holds bytes whose SHA-256 the manifest lists for
// it. `release` + `files` describe the COMMITTED install, the one the card reports. An update
// writes `pending` (the new release and its files) BEFORE it swaps the folder and folds it into
// `release` + `files` only AFTER the swap; ./recover.ts finishes or undoes a pending swap that a
// crash or a failed rename interrupted, so the card never shows a version that is not on disk.
//
// NOTHING IN IT IS TRUSTED: it is a file on disk, and its names reach `join` and `unlink`. An
// entry counts only when its name is a bare map file name and its fields are well formed; a
// malformed entry is counted, never acted on. A manifest that is not JSON is 'corrupt'.

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const USERDATA_DIR = 'map-pack'
export const MANIFEST_FILE = 'manifest.json'
/** The only shape of file name a pack may carry and a manifest entry may name: no folders. */
export const MAP_FILE_RE = /^[A-Za-z0-9_]{1,64}\.txt$/

export interface ManifestFile {
  /** File name inside the pack folder. Always matches MAP_FILE_RE. */
  name: string
  sha256: string
  size: number
}

export interface ManifestRelease {
  version: string
  date: string
  fileName: string
}

/** An install or update between its journal and its commit. */
export interface PendingInstall {
  release: ManifestRelease
  installedAt: string
  files: ManifestFile[]
}

export interface Manifest {
  version: 1
  /** The committed release (`YYYYMMDD`, `YYYY-MM-DD`, the zip's name); empty version = none yet. */
  release: ManifestRelease
  installedAt: string
  /** The pack folder these files are in (`<EQ folder>\maps\Brewall`). */
  packDir: string
  files: ManifestFile[]
  pending?: PendingInstall
}

export type ManifestRead =
  | { kind: 'none' }
  | { kind: 'corrupt' }
  /** `invalid` counts entries that were malformed and are ignored (never acted on). */
  | { kind: 'ok'; manifest: Manifest; invalid: number }

export const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** One folder, however it is spelled: resolved, lowercased (Windows), no trailing separator. */
export function normDir(dir: string): string {
  return resolve(dir).replace(/[\\/]+$/, '').toLowerCase()
}

export const sameDir = (a: string, b: string): boolean => normDir(a) === normDir(b)

export const manifestPath = (userData: string): string => join(userData, USERDATA_DIR, MANIFEST_FILE)

const HEX64 = /^[0-9a-f]{64}$/

function isEntry(v: unknown): v is ManifestFile {
  if (typeof v !== 'object' || v === null) return false
  const f = v as Partial<ManifestFile>
  return (
    typeof f.name === 'string' &&
    MAP_FILE_RE.test(f.name) &&
    typeof f.sha256 === 'string' &&
    HEX64.test(f.sha256) &&
    typeof f.size === 'number' &&
    Number.isInteger(f.size) &&
    f.size >= 0
  )
}

function isRelease(v: unknown): v is ManifestRelease {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Partial<ManifestRelease>
  return typeof r.version === 'string' && /^(\d{8})?$/.test(r.version) && typeof r.date === 'string' && typeof r.fileName === 'string'
}

/** Well-formed entries, first spelling of a name only, and how many were dropped. */
function cleanFiles(raw: unknown[]): { files: ManifestFile[]; invalid: number } {
  const seen = new Set<string>()
  const files = raw.filter(isEntry).filter((f) => {
    const k = f.name.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return { files: files.map((f) => ({ name: f.name, sha256: f.sha256, size: f.size })), invalid: raw.length - files.length }
}

const copyRelease = (r: ManifestRelease): ManifestRelease => ({ version: r.version, date: r.date, fileName: r.fileName })

/** The pending half: absent, valid, or (any malformation) a reason to call the whole record corrupt. */
function parsePending(v: unknown): { ok: true; pending?: PendingInstall; invalid: number } | { ok: false } {
  if (v === undefined) return { ok: true, invalid: 0 }
  if (typeof v !== 'object' || v === null) return { ok: false }
  const p = v as Partial<PendingInstall> & { files?: unknown }
  if (!isRelease(p.release) || p.release.version === '' || typeof p.installedAt !== 'string' || !Array.isArray(p.files)) return { ok: false }
  const { files, invalid } = cleanFiles(p.files)
  return { ok: true, pending: { release: copyRelease(p.release), installedAt: p.installedAt, files }, invalid }
}

/** Parse manifest text as far as it can be trusted. Never throws on its content. */
export function parseManifest(text: string): ManifestRead {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return { kind: 'corrupt' }
  }
  if (typeof v !== 'object' || v === null) return { kind: 'corrupt' }
  const m = v as Partial<Manifest> & { files?: unknown; pending?: unknown }
  if (m.version !== 1 || typeof m.packDir !== 'string' || !isRelease(m.release) || !Array.isArray(m.files)) return { kind: 'corrupt' }
  const pending = parsePending(m.pending)
  if (!pending.ok) return { kind: 'corrupt' }
  const { files, invalid } = cleanFiles(m.files)
  const manifest: Manifest = {
    version: 1,
    release: copyRelease(m.release),
    installedAt: typeof m.installedAt === 'string' ? m.installedAt : '',
    packDir: m.packDir,
    files,
    ...(pending.pending ? { pending: pending.pending } : {})
  }
  return { kind: 'ok', manifest, invalid: invalid + pending.invalid }
}

export function readManifest(userData: string): ManifestRead {
  let text: string
  try {
    text = readFileSync(manifestPath(userData), 'utf8')
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? { kind: 'none' } : { kind: 'corrupt' }
  }
  return parseManifest(text)
}

/** Replace a file in one step where the OS allows it. */
function writeAtomically(path: string, text: string): void {
  const tmp = `${path}.eqzera-tmp`
  writeFileSync(tmp, text, 'utf8')
  try {
    renameSync(tmp, path)
  } catch {
    writeFileSync(path, text, 'utf8')
    rmSync(tmp, { force: true })
  }
}

export function writeManifest(userData: string, m: Manifest): void {
  mkdirSync(join(userData, USERDATA_DIR), { recursive: true })
  writeAtomically(manifestPath(userData), JSON.stringify(m, null, 1))
}

export function deleteManifest(userData: string): void {
  rmSync(manifestPath(userData), { force: true })
}

/** The committed record with its pending install folded in (the swap is done). */
export function committed(m: Manifest, pending: PendingInstall): Manifest {
  return { version: 1, release: pending.release, installedAt: pending.installedAt, packDir: m.packDir, files: pending.files }
}

/** The committed record with its pending install dropped (the swap never happened, or was undone). */
export function withoutPending(m: Manifest): Manifest {
  return { version: 1, release: m.release, installedAt: m.installedAt, packDir: m.packDir, files: m.files }
}

/** Does `bytes` hold content this entry says is ours? */
export function owns(f: ManifestFile, bytes: Buffer): boolean {
  return sha256(bytes) === f.sha256
}
