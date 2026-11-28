// run.ts - the map pack as a sequence of guarded steps: check, install / update, remove.
// Electron-free: ./service.ts supplies the real roots, `net.fetch`, the store and the running
// check; tests/mapPack.test.mts supplies temp folders and a fake fetch.
//
// THE RULES (owner, 2026-11-15, for anything that writes EverQuest Legends files): off by default;
// nothing is written before the use-at-your-own-risk notice is accepted (refused HERE, not only on
// the card); never while an EverQuest client runs. The running check answers three ways (clear /
// running / could-not-tell), only 'clear' lets a write through, and it is asked again right before
// the folder swap because a download takes seconds and the game can start in between.

import type { MapPackProgress, MapPackRefusal, MapPackResult, MapPackSource, MapPackView } from '../../shared/mapPack'
import { inspect, installPack, PackRefusal, removePack, requireClosed, type PackPaths, type RunState } from './install'
import { downloadRelease, fetchLatest, SourceError, type SourceDeps } from './source'

export interface MapPackDeps {
  paths: () => PackPaths
  source: () => SourceDeps
  runState: () => RunState
  accepted: () => boolean
  now: () => Date
  log?: (line: string) => void
  /** The pack folder changed (the Maps tab rescans). */
  changed?: () => void
}

export const MESSAGES: Record<MapPackRefusal, string> = {
  'not-accepted': 'Accept the Use at your own risk notice first.',
  running: 'EverQuest is running. Close the game first: it reads the map files while it runs.',
  'cannot-check': 'Could not check whether EverQuest is running, so nothing was changed. Close the game and try again.',
  'no-game': 'Could not find a maps folder in your EverQuest folder. Check the folder above.',
  busy: 'The map pack is already being changed.',
  'folder-taken':
    'Your maps folder already has a Brewall folder that EQ Zera did not put there (probably a copy installed by hand). EQ Zera does not change files it did not write: rename or delete that folder, then press Install.',
  'manifest-problem': "EQ Zera's record of the map files it wrote could not be used, so nothing was changed.",
  network: 'Could not download the map pack.',
  'bad-pack': 'The download did not look like a Brewall map pack, so nothing was installed.',
  'write-failed': 'Could not write to the maps folder. Check it is not read-only.'
}

export type Progress = (p: MapPackProgress) => void

export interface MapPackService {
  view: () => Promise<MapPackView>
  check: (onProgress?: Progress) => Promise<MapPackResult>
  install: (onProgress?: Progress) => Promise<MapPackResult>
  remove: (onProgress?: Progress) => Promise<MapPackResult>
}

const n = (x: number): string => x.toLocaleString('en-US')

export function createMapPackService(deps: MapPackDeps): MapPackService {
  let latest: MapPackSource | null = null
  let checkError: string | null = null
  let busy = false

  async function view(): Promise<MapPackView> {
    const seen = await inspect(deps.paths())
    const m = seen.manifest
    const installed = m
      ? { version: m.release.version, date: m.release.date, files: m.files.length, installedAt: m.installedAt, missing: seen.missing, changed: seen.changed }
      : undefined
    return {
      state: seen.state,
      accepted: deps.accepted(),
      eqRunning: deps.runState() !== 'clear',
      busy,
      updateAvailable: installed !== undefined && latest !== null && latest.version > installed.version,
      ...(installed ? { installed } : {}),
      ...(latest ? { latest: { version: latest.version, date: latest.date, fileName: latest.fileName, size: latest.size } } : {}),
      ...(checkError === null ? {} : { checkError }),
      ...(seen.problem === null ? {} : { problem: seen.problem })
    }
  }

  async function answer(ok: boolean, message: string): Promise<MapPackResult> {
    return { ok, message, view: await view() }
  }

  async function refine(err: unknown): Promise<MapPackResult> {
    if (err instanceof PackRefusal) {
      const extra = err.message !== err.reason ? ` (${err.message})` : ''
      return answer(false, `${MESSAGES[err.reason]}${extra}`)
    }
    if (err instanceof SourceError) return answer(false, err.message)
    deps.log?.(`map pack failed: ${err instanceof Error ? err.message : String(err)}`)
    return answer(false, MESSAGES['write-failed'])
  }

  /** One change behind the busy flag, with every failure said as a sentence. */
  async function guarded(run: () => Promise<string>): Promise<MapPackResult> {
    if (busy) return answer(false, MESSAGES.busy)
    busy = true
    try {
      const message = await run()
      busy = false
      return await answer(true, message)
    } catch (err) {
      busy = false
      return refine(err)
    }
  }

  async function refreshLatest(onProgress?: Progress): Promise<MapPackSource> {
    onProgress?.({ phase: 'checking', done: 0, total: 0 })
    try {
      latest = await fetchLatest(deps.source())
      checkError = null
      return latest
    } catch (err) {
      checkError = err instanceof Error ? err.message : String(err)
      throw err
    }
  }

  function check(onProgress?: Progress): Promise<MapPackResult> {
    return guarded(async () => {
      const r = await refreshLatest(onProgress)
      return `Latest Brewall map pack: ${r.date}.`
    })
  }

  function install(onProgress?: Progress): Promise<MapPackResult> {
    return guarded(async () => {
      if (!deps.accepted()) throw new PackRefusal('not-accepted')
      const paths = deps.paths()
      const seen = await inspect(paths)
      if (seen.state === 'no-game' || seen.state === 'folder-taken' || seen.state === 'manifest-problem') throw new PackRefusal(seen.state, seen.problem ?? '')
      requireClosed(deps.runState())
      const release = await refreshLatest(onProgress)
      const zip = await downloadRelease(deps.source(), release, (got, total) => onProgress?.({ phase: 'downloading', done: got, total: total || (release.size ?? 0) }))
      onProgress?.({ phase: 'verifying', done: 0, total: 0 })
      const r = await installPack(paths, zip, release, {
        runState: deps.runState,
        now: deps.now,
        onFile: (done, total) => onProgress?.({ phase: 'installing', done, total })
      })
      deps.log?.(`map pack ${release.version}: ${String(r.written)} written, ${String(r.kept)} kept`)
      deps.changed?.()
      const kept = r.kept > 0 ? ` ${n(r.kept)} file(s) you changed or added in the Brewall folder were kept as they were.` : ''
      return `Brewall map pack ${release.date} installed: ${n(r.written)} map files.${kept}`
    })
  }

  function remove(onProgress?: Progress): Promise<MapPackResult> {
    return guarded(async () => {
      requireClosed(deps.runState())
      onProgress?.({ phase: 'removing', done: 0, total: 0 })
      const r = await removePack(deps.paths())
      deps.log?.(`map pack removed: ${String(r.removed)} removed, ${String(r.kept)} kept`)
      deps.changed?.()
      const kept = r.kept > 0 ? ` ${n(r.kept)} file(s) you changed since were left in maps\\Brewall.` : ''
      return `Brewall map pack removed: ${n(r.removed)} files.${kept}`
    })
  }

  return { view, check, install, remove }
}
