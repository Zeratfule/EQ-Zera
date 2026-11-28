// service.ts - the Brewall map pack as the app runs it (./run.ts has the rules, shared/mapPack.ts
// the why). This file supplies only what a running app has: WHERE the game is (`effectiveEqRoot`,
// never a hard-coded path), whether it is RUNNING, what the player ACCEPTED (the store), the
// userData folder, and Chromium's network stack (`net.fetch`, which sends the browser User-Agent
// eqmaps.info requires).

import { app, net } from 'electron'
import { closeSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { E2E } from '../e2e'
import { logInfo } from '../errorLog'
import { effectiveEqRoot } from '../log/config'
import { resetMapLibrary } from '../maps'
import { getMapPackAccepted } from '../storeMapPack'
import { packPaths, type RunState } from './install'
import { createMapPackService, type MapPackService } from './run'
import { E2E_ORIGIN_ENV, originFor } from './source'

/** Under the harness the spec says instead: '1' running, 'unknown' could not tell. */
export const E2E_RUNNING_ENV = 'EQ_E2E_MAP_PACK_RUNNING'

/**
 * Is this install's EverQuest client running? Windows refuses to open a running executable for
 * writing (EBUSY; the Luclin check's measurement). The open writes nothing. Unlike the Luclin
 * check this one fails CLOSED: no permission or any other surprise is 'unknown', and only 'clear'
 * lets a write through.
 */
function eqRunState(): RunState {
  if (E2E) {
    const v = process.env[E2E_RUNNING_ENV]
    return v === '1' ? 'running' : v === 'unknown' ? 'unknown' : 'clear'
  }
  if (process.platform !== 'win32') return 'clear'
  try {
    closeSync(openSync(join(effectiveEqRoot(), 'eqgame.exe'), 'r+'))
    return 'clear'
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'EBUSY') return 'running'
    return code === 'ENOENT' ? 'clear' : 'unknown'
  }
}

let service: MapPackService | null = null

export function mapPackService(): MapPackService {
  service ??= createMapPackService({
    paths: () => packPaths(effectiveEqRoot(), app.getPath('userData')),
    source: () => ({ fetch: (url, init) => net.fetch(url, init), origin: originFor(E2E, process.env[E2E_ORIGIN_ENV]) }),
    runState: eqRunState,
    accepted: getMapPackAccepted,
    now: () => new Date(),
    log: (line) => {
      logInfo(`[everquest-companion] ${line}`)
    },
    // The Maps tab reads maps\Brewall as a pack: rescan after the folder changed.
    changed: resetMapLibrary
  })
  return service
}
