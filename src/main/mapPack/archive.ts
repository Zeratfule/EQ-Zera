// archive.ts - check a downloaded Brewall zip and unpack it into a staging folder.
// Electron-free; tests/mapPack.test.mts builds zips in memory and drives it.
//
// THE ZIP IS UNTRUSTED (it came off the network). It must be a zip of plain map files and nothing
// else, or NOTHING is written: every name is a bare `<name>.txt` (one shared top folder is
// tolerated and dropped), no `..`, no backslash, no drive, no duplicates; stored or deflate only;
// each file and the whole set under a size cap, and every inflate bounded by the size the zip
// declares; every file is text made of the map format's `L` / `P` lines. Each destination still
// goes through `safeJoin`, so a name that slipped past the checks cannot leave the stage folder.
//
// Measured on brewall-20240109.zip (2026-11-28): 1,707 entries, all flat, all `[a-z0-9_]+.txt`,
// 149.6 MB inflated, the largest 1.6 MB, 19 empty files.

import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { readZipEntries, readZipEntryBytes, type ZipEntry } from '../speech/zipRead'
import { MAP_FILE_RE, sha256, type ManifestFile } from './manifest'

/** Largest download accepted. The 2024-01-09 zip is 21.8 MB. */
export const MAX_ZIP_BYTES = 96 * 1024 * 1024
/** Largest single map file. The largest today is 1.6 MB. */
export const MAX_FILE_BYTES = 16 * 1024 * 1024
/** Largest pack, inflated. Today's is 149.6 MB. */
export const MAX_TOTAL_BYTES = 640 * 1024 * 1024
/** A real pack has ~1,700 files; far fewer is not the full set, far more is not a map pack. */
export const MIN_FILES = 100
export const MAX_FILES = 10_000

export interface PackEntry {
  entry: ZipEntry
  /** The file name it is written under. */
  name: string
}

export type ArchiveCheck = { ok: true; files: PackEntry[]; bytes: number } | { ok: false; reason: string }

/** `a/b.txt` -> ['a', 'b.txt']; null for any spelling that could address outside a folder. */
function segments(name: string): string[] | null {
  if (name.includes('\\') || name.includes(':') || name.startsWith('/') || name.includes('\u0000')) return null
  const parts = name.split('/')
  if (parts.some((p) => p === '..' || p === '.')) return null
  return parts
}

/** Files only, each `[folder/]name.txt`. Directory entries are dropped. */
function fileNames(entries: ZipEntry[]): { names: string[][]; bad: string | null } {
  const names: string[][] = []
  for (const e of entries) {
    const parts = segments(e.name)
    if (parts === null) return { names, bad: e.name }
    if (e.name.endsWith('/')) {
      if (e.uncompressedSize !== 0 || parts.length > 2) return { names, bad: e.name }
      continue
    }
    if (parts.length > 2) return { names, bad: e.name }
    names.push(parts)
  }
  return { names, bad: null }
}

/** One shared top folder at most, and either all files in it or none. */
function oneLevel(names: string[][]): boolean {
  if (names.every((p) => p.length === 1)) return true
  const top = names[0]?.[0]
  return names.every((p) => p.length === 2 && p[0] === top)
}

function checkSizes(files: PackEntry[]): string | null {
  if (files.length < MIN_FILES || files.length > MAX_FILES) return `it holds ${String(files.length)} files, not a map pack`
  let total = 0
  for (const f of files) {
    if (f.entry.method !== 0 && f.entry.method !== 8) return `${f.name} uses an unsupported compression`
    if (f.entry.uncompressedSize > MAX_FILE_BYTES) return `${f.name} is too large for a map file`
    total += f.entry.uncompressedSize
  }
  return total > MAX_TOTAL_BYTES ? 'it is too large for a map pack' : null
}

/** Is this zip a pack of plain map files, and nothing else? Reads only the directory. */
export function checkArchive(zip: Buffer): ArchiveCheck {
  if (zip.length > MAX_ZIP_BYTES) return { ok: false, reason: 'the download is too large' }
  const entries = readZipEntries(zip)
  if (entries === null) return { ok: false, reason: 'the download is not a zip file EQ Zera can read' }
  const { names, bad } = fileNames(entries)
  if (bad !== null) return { ok: false, reason: `it contains an unsafe name (${bad.slice(0, 80)})` }
  if (!oneLevel(names)) return { ok: false, reason: 'it contains folders, not a flat set of maps' }
  const files: PackEntry[] = []
  const seen = new Set<string>()
  const fileEntries = entries.filter((e) => !e.name.endsWith('/'))
  for (const [i, entry] of fileEntries.entries()) {
    const name = names[i]?.at(-1) ?? ''
    if (!MAP_FILE_RE.test(name)) return { ok: false, reason: `it contains a file that is not a map (${name.slice(0, 80)})` }
    if (seen.has(name.toLowerCase())) return { ok: false, reason: `it contains ${name} twice` }
    seen.add(name.toLowerCase())
    files.push({ entry, name })
  }
  const sizeProblem = checkSizes(files)
  if (sizeProblem !== null) return { ok: false, reason: sizeProblem }
  return { ok: true, files, bytes: files.reduce((n, f) => n + f.entry.uncompressedSize, 0) }
}

/**
 * Is this the text of a map file? The format has two record types (`L` lines and `P` labels) and
 * nothing else (docs/plans/map-viewer.md section 2). Control bytes other than tab / CR / LF mean
 * it is not text at all.
 */
export function isMapText(bytes: Buffer): boolean {
  for (const b of bytes) {
    if ((b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) || b === 0x7f) return false
  }
  for (const line of bytes.toString('latin1').split('\n')) {
    const t = line.trim()
    if (t !== '' && !/^[LP]\s/.test(t)) return false
  }
  return true
}

/** `root` joined with a bare name, or null when the result would leave `root`. */
export function safeJoin(root: string, name: string): string | null {
  const base = resolve(root)
  const dest = resolve(base, name)
  return dest.startsWith(base + sep) ? dest : null
}

const SLICE_MS = 8

/**
 * Write every file of a checked archive into `stageDir` (created, must not exist yet) and answer
 * what was written. Throws, having written whatever it got to, on the first file that is not what
 * the directory promised; the caller deletes the stage folder.
 */
export async function extractTo(
  zip: Buffer,
  files: readonly PackEntry[],
  stageDir: string,
  onFile?: (done: number, total: number) => void
): Promise<ManifestFile[]> {
  await mkdir(stageDir, { recursive: false })
  const out: ManifestFile[] = []
  let slice = Date.now()
  for (const f of files) {
    const bytes = readZipEntryBytes(zip, f.entry, f.entry.uncompressedSize)
    if (bytes?.length !== f.entry.uncompressedSize) throw new Error(`${f.name} could not be unpacked`)
    if (!isMapText(bytes)) throw new Error(`${f.name} is not a map file`)
    const dest = safeJoin(stageDir, f.name)
    if (dest === null) throw new Error(`unsafe name ${f.name}`)
    await writeFile(dest, bytes, { flag: 'wx' })
    out.push({ name: f.name, sha256: sha256(bytes), size: bytes.length, accept: [] })
    if (Date.now() - slice >= SLICE_MS) {
      onFile?.(out.length, files.length)
      await new Promise<void>((r) => setImmediate(r))
      slice = Date.now()
    }
  }
  onFile?.(out.length, files.length)
  return out
}
