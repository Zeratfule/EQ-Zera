import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs'
import { basename, join } from 'path'

/**
 * One-time userData seeding, kept free of Electron so it can be unit tested.
 *
 * EQ Zera's data folder moved from `%APPDATA%\everquest-companion` (shared with the upstream
 * EverQuest Companion app, which made the two fight over one single-instance lock and over
 * each other's engine checkpoints) to `%APPDATA%\eq-zera`. On the first launch after the
 * move, the new folder is filled by COPYING from the old one. The old folder is never
 * modified: it stays as a backup, and the upstream app may still be using it.
 */

/** Where to copy from, tried in order; the first one that exists wins. */
export interface SeedSource {
  dir: string
  /**
   * `all`: copy every top-level entry except Chromium's regenerable noise (SKIP_ENTRIES).
   * `allowlist`: copy only the listed entries, renaming any per `rename`.
   */
  mode: 'all' | 'allowlist'
  entries?: readonly string[]
  rename?: Readonly<Record<string, string>>
}

/**
 * Top-level entries never carried over: Chromium caches and process state that are rebuilt
 * on launch (a stale lockfile is actively harmful), plus this app's own per-run files.
 */
export const SKIP_ENTRIES: ReadonlySet<string> = new Set([
  'blob_storage',
  'Cache',
  'Code Cache',
  'Crashpad',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'DIPS',
  'DIPS-wal',
  'GPUCache',
  'GrShaderCache',
  'ShaderCache',
  'Local State',
  'Network',
  'Preferences',
  'Session Storage',
  'Shared Dictionary',
  'SharedStorage',
  'SharedStorage-wal',
  'lockfile',
  'SingletonLock',
  'SingletonCookie',
  'SingletonSocket',
  '.updaterId',
  'errors.log',
  'perf-startup.json',
  'image-cache',
  'migrated-from.json'
])

/** Marker written into a seeded dir: what came from where, and when. */
export const SEED_STAMP = 'migrated-from.json'

export interface SeedResult {
  from: string | null
  copied: string[]
  failed: string[]
}

/**
 * Seed `target` from the first existing source, exactly once: does nothing when `target`
 * already exists. Each entry is copied independently, so one file the other app holds open
 * (a LevelDB LOCK, say) costs only that entry, never the whole migration. Never throws.
 */
export function seedUserData(target: string, sources: readonly SeedSource[]): SeedResult {
  const result: SeedResult = { from: null, copied: [], failed: [] }
  if (existsSync(target)) return result
  const source = sources.find((s) => s.dir !== target && existsSync(s.dir))
  if (!source) return result
  result.from = source.dir
  try {
    mkdirSync(target, { recursive: true })
  } catch {
    return result
  }
  let names: string[]
  try {
    names =
      source.mode === 'all'
        ? readdirSync(source.dir).filter((n) => !SKIP_ENTRIES.has(n))
        : (source.entries ?? []).filter((n) => existsSync(join(source.dir, n)))
  } catch {
    names = []
  }
  for (const name of names) {
    const dest = source.rename?.[name] ?? name
    try {
      cpSync(join(source.dir, name), join(target, dest), {
        recursive: true,
        // LevelDB's LOCK is held open by a running app and is recreated on open anyway.
        filter: (src) => basename(src) !== 'LOCK'
      })
      result.copied.push(dest)
    } catch {
      result.failed.push(name)
    }
  }
  try {
    writeFileSync(
      join(target, SEED_STAMP),
      JSON.stringify({ ...result, at: new Date().toISOString() }, null, 2)
    )
  } catch {
    // The stamp is informational only.
  }
  return result
}
