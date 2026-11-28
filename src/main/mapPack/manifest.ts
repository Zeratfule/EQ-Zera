// manifest.ts - EQ Zera's record of every map file it wrote into `<EQ folder>\maps\Brewall`
// (`<userData>\map-pack\manifest.json`). Electron-free; ./install.ts is the only writer.
//
// OWNERSHIP IS BY CONTENT: a file is ours when it holds bytes whose SHA-256 the manifest lists for
// it. While an update is in flight an entry may also accept the previous install's hash
// (`accept`): the update writes that JOURNAL before it swaps the folder and commits after, so a
// failure part-way leaves every file still owned by the next Install or Remove.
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
  /** Other hashes the file may hold while an update is in flight (the previous install's). */
  accept: string[]
}

export interface Manifest {
  version: 1
  /** The release installed (`YYYYMMDD`, `YYYY-MM-DD`, the zip's name). */
  release: { version: string; date: string; fileName: string }
  installedAt: string
  /** The pack folder these files are in (`<EQ folder>\maps\Brewall`). */
  packDir: string
  files: ManifestFile[]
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
    f.size >= 0 &&
    Array.isArray(f.accept) &&
    f.accept.every((h) => typeof h === 'string' && HEX64.test(h))
  )
}

function isRelease(v: unknown): v is Manifest['release'] {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Partial<Manifest['release']>
  return typeof r.version === 'string' && /^\d{8}$/.test(r.version) && typeof r.date === 'string' && typeof r.fileName === 'string'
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
  const m = v as Partial<Manifest> & { files?: unknown }
  if (m.version !== 1 || typeof m.packDir !== 'string' || !isRelease(m.release) || !Array.isArray(m.files)) return { kind: 'corrupt' }
  const seen = new Set<string>()
  const files = (m.files as unknown[]).filter(isEntry).filter((f) => {
    const k = f.name.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const manifest: Manifest = {
    version: 1,
    release: { version: m.release.version, date: m.release.date, fileName: m.release.fileName },
    installedAt: typeof m.installedAt === 'string' ? m.installedAt : '',
    packDir: m.packDir,
    files
  }
  return { kind: 'ok', manifest, invalid: m.files.length - files.length }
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

/** Does `bytes` hold content this entry says is ours? */
export function owns(f: ManifestFile, bytes: Buffer): boolean {
  const h = sha256(bytes)
  return h === f.sha256 || f.accept.includes(h)
}
