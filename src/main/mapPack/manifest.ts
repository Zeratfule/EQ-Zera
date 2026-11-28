// manifest.ts - EQ Zera's record of every map-pack file it wrote (`<userData>\map-pack\manifest.json`).
// Electron-free; ./files.ts is the only writer of map files and the only caller.
//
// OWNERSHIP IS BY CONTENT: a file is ours when it holds bytes whose SHA-256 the manifest lists for
// it. An entry lists ONE committed hash, plus - while an update is in flight - the hashes it may
// still hold (`accept`: the previous install's bytes). The update writes that JOURNAL before it
// touches a file and COMMITS (accept emptied) after the last write, so a failure part-way leaves
// every file still owned by the next Install or Remove (integrator review of c89953c, finding 1).
//
// NOTHING IN IT IS TRUSTED (finding 2): it is a file on disk, and its names reach `join` and
// `unlink`. An entry counts only when its name is a `<stem>_3.txt` (no separators, no other file)
// and its fields are well formed; a malformed entry is counted, never acted on. A manifest that is
// not JSON at all is reported as corrupt and nothing is touched until it is resolved.

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const USERDATA_DIR = 'map-pack'
export const MANIFEST_FILE = 'manifest.json'
export const BACKUP_DIR = 'backups'
/** The only file name a manifest entry may carry. */
export const PACK_FILE_RE = /^[a-z0-9]+_3\.txt$/i
/** Who made the labels, recorded with them (the map format cannot carry a comment). */
export const CREDIT =
  'EQ Zera in-game map labels. Named mobs from the EverQuest Legends wiki bestiary; quest NPCs and ground spawns from its quest pages. Colours follow the eqmaps.info mapping standards.'

export interface ManifestFile {
  /** File name in the maps folder, as written. Always matches PACK_FILE_RE. */
  name: string
  /** SHA-256 of the bytes this install writes (or wrote). */
  sha256: string
  /** Other hashes the file may hold while an update is in flight (the previous install's). */
  accept: string[]
  labels: number
  /** The file existed (blank) before we wrote it; Remove restores `backups/<name>` instead of deleting. */
  adopted: boolean
}

export interface Manifest {
  version: 1
  credit: string
  installedAt: string
  /** The maps folder these files are in. */
  mapsDir: string
  /** Hash of everything planned: what "outdated" is judged against. */
  packHash: string
  files: ManifestFile[]
}

export type ManifestRead =
  | { kind: 'none' }
  | { kind: 'corrupt' }
  /** `invalid` counts entries that were malformed and are ignored (never acted on). */
  | { kind: 'ok'; manifest: Manifest; invalid: number }

export const sha256 = (text: string): string => createHash('sha256').update(text, 'latin1').digest('hex')

/** One folder, however it is spelled: resolved, lowercased (Windows), no trailing separator. */
export function normDir(dir: string): string {
  return resolve(dir).replace(/[\\/]+$/, '').toLowerCase()
}

export const sameDir = (a: string, b: string): boolean => normDir(a) === normDir(b)

export const manifestPath = (userData: string): string => join(userData, USERDATA_DIR, MANIFEST_FILE)
export const backupPath = (userData: string, name: string): string => join(userData, USERDATA_DIR, BACKUP_DIR, name)

const HEX64 = /^[0-9a-f]{64}$/

function isEntry(v: unknown): v is ManifestFile {
  if (typeof v !== 'object' || v === null) return false
  const f = v as Partial<ManifestFile>
  return (
    typeof f.name === 'string' &&
    PACK_FILE_RE.test(f.name) &&
    typeof f.sha256 === 'string' &&
    HEX64.test(f.sha256) &&
    Array.isArray(f.accept) &&
    f.accept.every((h) => typeof h === 'string' && HEX64.test(h)) &&
    typeof f.labels === 'number' &&
    typeof f.adopted === 'boolean'
  )
}

/** The manifest as far as it can be trusted. Never throws on its content. */
export function readManifest(userData: string): ManifestRead {
  let text: string
  try {
    text = readFileSync(manifestPath(userData), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'none' }
    return { kind: 'corrupt' }
  }
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return { kind: 'corrupt' }
  }
  if (typeof v !== 'object' || v === null) return { kind: 'corrupt' }
  const m = v as Partial<Manifest> & { files?: unknown }
  if (m.version !== 1 || typeof m.mapsDir !== 'string' || typeof m.packHash !== 'string' || !Array.isArray(m.files)) return { kind: 'corrupt' }
  const files = (m.files as unknown[]).filter(isEntry)
  const manifest: Manifest = {
    version: 1,
    credit: typeof m.credit === 'string' ? m.credit : CREDIT,
    installedAt: typeof m.installedAt === 'string' ? m.installedAt : '',
    mapsDir: m.mapsDir,
    packHash: m.packHash,
    files
  }
  return { kind: 'ok', manifest, invalid: m.files.length - files.length }
}

/** Replace a file in one step where the OS allows it; a direct write where it does not. */
export function writeAtomically(path: string, text: string, encoding: BufferEncoding = 'latin1'): void {
  const tmp = `${path}.eqzera-tmp`
  writeFileSync(tmp, text, encoding)
  try {
    renameSync(tmp, path)
  } catch {
    writeFileSync(path, text, encoding)
    rmSync(tmp, { force: true })
  }
}

export function writeManifest(userData: string, m: Manifest): void {
  mkdirSync(join(userData, USERDATA_DIR), { recursive: true })
  writeAtomically(manifestPath(userData), JSON.stringify(m, null, 2), 'utf8')
}

/** Does `text` hold bytes this entry says are ours? */
export function owns(f: ManifestFile, text: string): boolean {
  const h = sha256(text)
  return h === f.sha256 || f.accept.includes(h)
}
