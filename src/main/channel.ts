import { app } from 'electron'
import { mkdirSync, mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { E2E } from './e2e'
import { seedUserData } from './userDataSeed'
// Console-only sinks. `logError` is deliberately NOT used in this module (it writes into the
// userData dir this module is still deciding); these three just forward to `console.*`
// verbatim, resolve nothing, and have no module-scope side effects — so importing them here
// cannot disturb the first-import law that puts channel.ts ahead of electron-store.
import { logConsoleError, logInfo } from './errorLog'

/**
 * CHANNEL ISOLATION (Task #58) — the FIRST module index.ts imports.
 *
 * Three builds of this app can be alive on one machine at the same time: the installed
 * release, the `npm run dev` watcher, and a headless `npm run test:e2e` run. They used to
 * share ONE `userData` dir (`%APPDATA%\eq-tools`), which meant they shared the store, the
 * learned message overlay, errors.log, the soundpacks dir — and, because Electron's
 * single-instance lock lives IN `userData`, they also fought over the lock: launching the
 * installed app while the dev app ran just focused the dev window.
 *
 * So `userData` is chosen here, per channel, BEFORE anything else runs (electron-store is
 * constructed at module scope, and `errorLogPath()`/soundpacks/caches all resolve through
 * `app.getPath('userData')` — nothing in the codebase hardcodes a path, so redirecting the
 * root redirects every consumer):
 *
 *   prod (app.isPackaged)  → %APPDATA%\eq-zera            (everquest-companion before 1.31.19)
 *   dev  (!isPackaged)     → %APPDATA%\eq-zera-dev        (everquest-companion-dev before 1.31.19)
 *   e2e  (EQ_E2E=1)        → a throwaway temp dir (wiped per run by the harness)
 *
 * Distinct dirs ⇒ distinct single-instance locks (Chromium's ProcessSingleton keys its
 * lockfile + message window off the user-data dir), so dev and the installed app now run
 * side by side. Verified empirically: two Electron processes with different `userData`
 * both win `requestSingleInstanceLock()`; with the same dir the second one loses.
 *
 * ONE-TIME SEED (both non-e2e channels): the first launch on a channel whose dir does not
 * exist yet COPIES state in from the previous dir (everquest-companion[-dev]: everything but
 * Chromium's regenerable caches, see userDataSeed.ts), else from the pre-rename `eq-tools`
 * dir (an allowlist). Never a move: the old dir is left untouched as a backup, and the
 * upstream EverQuest Companion may still be using it.
 */

export type AppChannel = 'prod' | 'dev' | 'e2e'

/** userData dir names, relative to `app.getPath('appData')` (%APPDATA% on Windows). */
const PROD_DIR_NAME = 'eq-zera'
const DEV_DIR_NAME = 'eq-zera-dev'
/**
 * Previous dir names (1.31.18 and earlier). The prod one is ALSO the upstream EverQuest
 * Companion's dir, which is why EQ Zera moved out: sharing it meant sharing Chromium's
 * single-instance lock (launching one app silently focused the other) and the engine's
 * checkpoints (each app invalidated the other's, so every launch re-read the whole log).
 */
const PREV_PROD_DIR_NAME = 'everquest-companion'
const PREV_DEV_DIR_NAME = 'everquest-companion-dev'
/** Pre-rename shared dir (product was "eq-tools"); last-resort seed source. */
const LEGACY_DIR_NAME = 'eq-tools'

/** electron-store file base name → `<userData>/everquest-companion-progress.json`. */
export const STORE_NAME = 'everquest-companion-progress'
const LEGACY_STORE_FILE = 'eq-tools-progress.json'

/** What the eq-tools dir contributes (allowlist; everything else there is regenerable). */
const LEGACY_SEED_ENTRIES = [
  LEGACY_STORE_FILE, // → `${STORE_NAME}.json` (renamed with the product)
  'message-overlay.json', // learned cast-message overlay (expensive to relearn)
  'item-knowledge-cache.json', // wiki item cache (incl. negative caching)
  'registry-cache.json', // sound-pack registry index
  'soundpacks' // packs the user installed from the registry browser
]

export const CHANNEL: AppChannel = E2E ? 'e2e' : app.isPackaged ? 'prod' : 'dev'

/** Resolve this channel's userData dir, seeding it from an older dir on first launch. */
function resolveUserData(): string {
  if (E2E) {
    // The harness passes EQ_E2E_USER_DATA (a fixed path it wipes per run, so runs don't
    // litter temp); a bare `EQ_E2E=1` launch gets its own throwaway dir. No seeding ever —
    // a test run must start from nothing and can never read the user's real state.
    const given = process.env.EQ_E2E_USER_DATA
    if (given) {
      mkdirSync(given, { recursive: true })
      return given
    }
    return mkdtempSync(join(tmpdir(), 'eq-zera-e2e-'))
  }
  const base = app.getPath('appData')
  const prod = CHANNEL === 'prod'
  const target = join(base, prod ? PROD_DIR_NAME : DEV_DIR_NAME)
  const seed = seedUserData(target, [
    {
      dir: join(base, prod ? PREV_PROD_DIR_NAME : PREV_DEV_DIR_NAME),
      mode: 'all'
    },
    {
      dir: join(base, LEGACY_DIR_NAME),
      mode: 'allowlist',
      entries: LEGACY_SEED_ENTRIES,
      rename: { [LEGACY_STORE_FILE]: `${STORE_NAME}.json` }
    }
  ])
  if (seed.from) {
    logInfo(
      `[eq-zera] First launch with the '${CHANNEL}' data folder: copied ${seed.copied.length} entries from ${seed.from} → ${target} (${seed.copied.join(', ')}). The old folder is left untouched.`
    )
    if (seed.failed.length > 0) {
      // errorLog.ts's FILE sink can't be used here (it resolves userData, which we're still
      // deciding) — only its console passthrough.
      logConsoleError(`[eq-zera] userData seed could not copy: ${seed.failed.join(', ')}`)
    }
  }
  return target
}

/** This process's userData dir. Set before electron-store (or anything else) reads it. */
export const USER_DATA = resolveUserData()

app.setPath('userData', USER_DATA)
logInfo(`[eq-zera] channel=${CHANNEL} userData=${USER_DATA}`)
