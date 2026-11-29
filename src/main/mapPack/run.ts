// run.ts - the map pack as a sequence of guarded steps: check, install / update, remove, forget.
// Electron-free: ./service.ts supplies the real roots, `net.fetch`, the store and the running
// check; tests/mapPack.test.mts supplies temp folders and a fake fetch.
//
// THE RULES (owner, 2026-11-15, for anything that writes EverQuest Legends files): off by default;
// nothing is written before the use-at-your-own-risk notice is accepted (refused HERE, not only on
// the card); never while an EverQuest client runs. The running check answers three ways (clear /
// running / could-not-tell), only 'clear' lets a write through, and it is asked again right before
// the folder swap because a download takes seconds and the game can start in between.
//
// AN INTERRUPTED SWAP IS FINISHED OR UNDONE (./recover.ts) before anything else touches the folder,
// and whenever the card looks while the game is closed.

import type { MapPackProgress, MapPackRefusal, MapPackResult, MapPackSource, MapPackView } from '../../shared/mapPack'
import { forgetPack, inspect, installPack, PackRefusal, removePack, requireClosed, type Inspection, type PackPaths, type RunState } from './install'
import { realIo, recover, type SwapIo } from './recover'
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
  /** Fault-injection seam for the folder swap (tests). */
  io?: SwapIo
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
  'write-failed': 'Could not write to the maps folder. Check it is not read-only and no other program has it open.'
}

const EXDEV =
  'Could not move the map folder into place because the maps folder is on a different drive than your EverQuest folder (a linked folder?). Nothing was changed.'

export type Progress = (p: MapPackProgress) => void

export interface MapPackService {
  view: () => Promise<MapPackView>
  check: (onProgress?: Progress) => Promise<MapPackResult>
  install: (onProgress?: Progress) => Promise<MapPackResult>
  remove: (onProgress?: Progress) => Promise<MapPackResult>
  forget: () => Promise<MapPackResult>
}

const n = (x: number): string => x.toLocaleString('en-US')

const errCode = (err: unknown): string => (err as NodeJS.ErrnoException | null)?.code ?? ''

function installedOf(seen: Inspection): MapPackView['installed'] {
  const m = seen.manifest
  if (!m) return undefined
  return { version: m.release.version, date: m.release.date, files: m.files.length, installedAt: m.installedAt, missing: seen.missing, changed: seen.changed }
}

function installMessage(date: string, r: { written: number; kept: number; links: number }): string {
  const kept = r.kept > 0 ? ` ${n(r.kept)} file(s) you changed or added in the Brewall folder were kept as they were.` : ''
  const links = r.links > 0 ? ` ${n(r.links)} linked folder(s) or file(s) in it were not carried over.` : ''
  return `Brewall map pack ${date} installed: ${n(r.written)} map files.${kept}${links}`
}

/** A failure as the sentence the card shows. The original error is logged, never replaced. */
function failureMessage(deps: MapPackDeps, err: unknown): string {
  if (err instanceof PackRefusal) return `${MESSAGES[err.reason]}${err.message !== err.reason ? ` (${err.message})` : ''}`
  if (err instanceof SourceError) return err.message
  deps.log?.(`map pack failed: ${err instanceof Error ? err.message : String(err)}`)
  return errCode(err) === 'EXDEV' ? EXDEV : MESSAGES['write-failed']
}

/** Finish or undo an interrupted swap. Only ever called with the game known closed. */
async function tidy(deps: MapPackDeps, io: SwapIo, paths: PackPaths): Promise<void> {
  const r = await recover(paths, io)
  if (r !== 'clean') {
    deps.log?.(`map pack: an interrupted install was ${r}`)
    deps.changed?.()
  }
}

interface Session {
  latest: MapPackSource | null
  checkError: string | null
  busy: boolean
}

async function buildView(deps: MapPackDeps, io: SwapIo, s: Session): Promise<MapPackView> {
  const paths = deps.paths()
  const run = deps.runState()
  if (!s.busy && run === 'clear') await tidy(deps, io, paths).catch((err: unknown) => deps.log?.(`map pack recovery failed: ${String(err)}`))
  const seen = await inspect(paths)
  const installed = installedOf(seen)
  const latest = s.latest
  return {
    state: seen.state,
    accepted: deps.accepted(),
    eqRunning: run !== 'clear',
    busy: s.busy,
    updateAvailable: installed !== undefined && latest !== null && latest.version > installed.version,
    ...(installed ? { installed } : {}),
    ...(latest ? { latest: { version: latest.version, date: latest.date, fileName: latest.fileName, size: latest.size } } : {}),
    ...(s.checkError === null ? {} : { checkError: s.checkError }),
    ...(seen.problem === null ? {} : { problem: seen.problem })
  }
}

export function createMapPackService(deps: MapPackDeps): MapPackService {
  const s: Session = { latest: null, checkError: null, busy: false }
  const io = deps.io ?? realIo
  const view = (): Promise<MapPackView> => buildView(deps, io, s)
  const answer = async (ok: boolean, message: string): Promise<MapPackResult> => ({ ok, message, view: await view() })

  /** One change behind the busy flag, with every failure said as a sentence. */
  async function guarded(run: () => Promise<string>): Promise<MapPackResult> {
    if (s.busy) return answer(false, MESSAGES.busy)
    s.busy = true
    try {
      const message = await run()
      s.busy = false
      return await answer(true, message)
    } catch (err) {
      s.busy = false
      return answer(false, failureMessage(deps, err))
    }
  }

  async function refreshLatest(onProgress?: Progress): Promise<MapPackSource> {
    onProgress?.({ phase: 'checking', done: 0, total: 0 })
    try {
      const latest = await fetchLatest(deps.source())
      s.latest = latest
      s.checkError = null
      return latest
    } catch (err) {
      s.checkError = err instanceof Error ? err.message : String(err)
      throw err
    }
  }

  function check(onProgress?: Progress): Promise<MapPackResult> {
    return guarded(async () => {
      const r = await refreshLatest(onProgress)
      return `Latest Brewall map pack: ${r.date}.`
    })
  }

  /** The closed-game check, then recovery, then where things stand. */
  async function ready(): Promise<{ paths: PackPaths; seen: Inspection }> {
    requireClosed(deps.runState())
    const paths = deps.paths()
    await tidy(deps, io, paths)
    return { paths, seen: await inspect(paths) }
  }

  function install(onProgress?: Progress): Promise<MapPackResult> {
    return guarded(async () => {
      if (!deps.accepted()) throw new PackRefusal('not-accepted')
      const { paths, seen } = await ready()
      if (seen.state === 'no-game' || seen.state === 'folder-taken' || seen.state === 'manifest-problem') throw new PackRefusal(seen.state, seen.problem ?? '')
      const release = await refreshLatest(onProgress)
      const zip = await downloadRelease(deps.source(), release, (got, total) => onProgress?.({ phase: 'downloading', done: got, total: total || (release.size ?? 0) }))
      onProgress?.({ phase: 'verifying', done: 0, total: 0 })
      const r = await installPack(paths, zip, release, {
        runState: deps.runState,
        now: deps.now,
        io,
        onFile: (done, total) => onProgress?.({ phase: 'installing', done, total })
      })
      deps.log?.(`map pack ${release.version}: ${String(r.written)} written, ${String(r.kept)} kept, ${String(r.links)} links left out`)
      deps.changed?.()
      return installMessage(release.date, r)
    })
  }

  function remove(onProgress?: Progress): Promise<MapPackResult> {
    return guarded(async () => {
      const { paths } = await ready()
      onProgress?.({ phase: 'removing', done: 0, total: 0 })
      const r = await removePack(paths)
      deps.log?.(`map pack removed: ${String(r.removed)} removed, ${String(r.kept)} kept`)
      deps.changed?.()
      const kept = r.kept > 0 ? ` ${n(r.kept)} file(s) you changed since were left in maps\\Brewall.` : ''
      return `Brewall map pack removed: ${n(r.removed)} files.${kept}`
    })
  }

  /** Drop a record that cannot be acted on. Writes no map file, so the game may be running. */
  function forget(): Promise<MapPackResult> {
    return guarded(async () => {
      const paths = deps.paths()
      if ((await inspect(paths)).state !== 'manifest-problem') throw new PackRefusal('manifest-problem', 'there is nothing to forget')
      forgetPack(paths)
      deps.log?.('map pack: record forgotten')
      return "EQ Zera forgot its record of that install. Map files it wrote there were left in place: delete that folder's Brewall folder by hand if you no longer want it."
    })
  }

  return { view, check, install, remove, forget }
}
