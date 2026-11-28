// service.ts - the in-game map pack as the app runs it (shared/mapPack.ts has the why).
//
// The disk work is ./files.ts and ./manifest.ts (Electron-free, temp-folder tested); this file adds
// what only a running app has: WHERE the game is (`effectiveEqRoot`, never a hard-coded path),
// whether it is RUNNING, what the player ACCEPTED and CHOSE (the store), and the label data.
//
// THE RULES (owner, 2026-11-15 and 2026-11-28): off by default, nothing written before the
// use-at-your-own-risk notice is accepted (main refuses, not only the card), never while an
// EverQuest client runs (the client can hold map files open), files only - no memory, no process.
//
// THE RUNNING CHECK IS CONSERVATIVE (review finding 4). It is the Luclin check's measurement
// (Windows refuses to open a running executable for writing: EBUSY) but answers THREE ways: clear,
// running, or "could not tell" (EACCES / EPERM / anything else), and only clear lets a write
// through. It is asked before planning and AGAIN right before the first byte is written, because
// planning takes seconds and the game can start in between.
//
// IN SLICES. Building the labels resolves every quest (~2 s, measured 2026-11-28) and planning
// reads ~125 base maps (~1 s); both are step generators, drained here a few milliseconds at a time
// so the main process (the log tail, the overlays) never stalls for seconds behind a card.

import { app } from 'electron'
import { closeSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { E2E } from '../e2e'
import { logError, logInfo } from '../errorLog'
import { effectiveEqRoot } from '../log/config'
import { getMapPackPrefs } from '../storeMapPack'
import mobsJson from '../../renderer/src/data/eqlegends/mobs.json'
import questsJson from '../../renderer/src/data/eqlegends/quests.json'
import { candidateSteps, type PackLabel } from '../../shared/mapPackLabels'
import { emptyMapPackCounts, type MapPackRefusal, type MapPackResult, type MapPackState, type MapPackView } from '../../shared/mapPack'
import type { ZoneShort } from '../../shared/maps'
import type { MobData } from '../../shared/mobTypes'
import type { QuestData } from '../../shared/types'
import { ZONES } from '../../shared/zones'
import { hasMapsDir, inspectInstalled, installPack, mapsDirOf, planSteps, removePack, type Plan } from './files'
import { readManifest, sameDir, type Manifest, type ManifestRead } from './manifest'

const MESSAGES: Record<MapPackRefusal, string> = {
  'not-accepted': 'Accept the Use at your own risk notice first.',
  running: 'EverQuest is running. Close the game first: it can hold map files open.',
  'cannot-check':
    'Could not check whether EverQuest is running (no permission to look at eqgame.exe), so nothing was changed. Close the game and try again.',
  'no-game': 'Could not find a maps folder in your EverQuest folder. Check the folder under Game.',
  'write-failed': 'Could not write to the maps folder. Check it is not read-only.',
  busy: 'The map pack is already being written.',
  'manifest-problem': "EQ Zera's record of the label files it wrote could not be used, so nothing was changed."
}

/** How long one slice may hold the main process before it yields. */
const SLICE_MS = 8

type Candidates = ReadonlyMap<ZoneShort, readonly PackLabel[]>
type RunState = 'clear' | 'running' | 'unknown'

let candidates: Promise<Candidates> | null = null
let busy = false

/** Is this install's EverQuest client running? Only 'clear' allows a write. */
function eqRunState(root: string): RunState {
  if (E2E) return process.env.EQ_LUCLIN_E2E_RUNNING === '1' ? 'running' : 'clear'
  if (process.platform !== 'win32') return 'clear'
  try {
    closeSync(openSync(join(root, 'eqgame.exe'), 'r+'))
    return 'clear'
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'EBUSY') return 'running'
    return code === 'ENOENT' ? 'clear' : 'unknown'
  }
}

/** Run a step generator to completion, yielding to the event loop every SLICE_MS. */
async function drainSteps<T>(steps: Generator<void, T>): Promise<T> {
  let sliceStart = Date.now()
  for (;;) {
    const r = steps.next()
    if (r.done === true) return r.value
    if (Date.now() - sliceStart >= SLICE_MS) {
      await new Promise<void>((resolve) => setImmediate(resolve))
      sliceStart = Date.now()
    }
  }
}

/** Every notable label the app's data can place. The catalogs are immutable: built once. */
function allCandidates(): Promise<Candidates> {
  candidates ??= drainSteps(
    candidateSteps({ zones: ZONES, mobs: (mobsJson as unknown as MobData).mobs, quests: (questsJson as unknown as QuestData).quests })
  )
  return candidates
}

const userData = (): string => app.getPath('userData')

async function planFor(mapsDir: string, manifest: Manifest | null): Promise<Plan> {
  return drainSteps(planSteps(mapsDir, await allCandidates(), manifest, getMapPackPrefs().categories))
}

/** Why the manifest cannot be acted on, in a sentence; null when it can. */
function manifestProblem(read: ManifestRead, mapsDir: string): string | null {
  if (read.kind === 'corrupt') return "EQ Zera's record of the label files it wrote is unreadable. Nothing will be changed until it is fixed."
  if (read.kind === 'none') return null
  if (read.invalid > 0) return `${String(read.invalid)} entries in EQ Zera's record of the label files could not be read and were left alone.`
  if (read.manifest.files.length > 0 && !sameDir(read.manifest.mapsDir, mapsDir)) {
    return 'The labels are installed in a different EverQuest folder. Switch the folder back under Game to update or remove them there.'
  }
  return null
}

function stateOf(plan: Plan, manifest: Manifest | null): MapPackState {
  if (manifest === null || manifest.files.length === 0) return 'not-installed'
  const seen = inspectInstalled(manifest)
  if (seen.missing + seen.changed > 0) return 'needs-reapply'
  return manifest.packHash === plan.packHash ? 'installed' : 'outdated'
}

/** Where things stand, and what an install would write now. Reads, never writes. */
export async function mapPackView(): Promise<MapPackView> {
  const root = effectiveEqRoot()
  const mapsDir = mapsDirOf(root)
  const prefs = getMapPackPrefs()
  const read = readManifest(userData())
  const manifest = read.kind === 'ok' ? read.manifest : null
  const seen = manifest ? inspectInstalled(manifest) : { missing: 0, changed: 0 }
  const problem = manifestProblem(read, mapsDir)
  const base = {
    accepted: prefs.accepted,
    categories: prefs.categories,
    eqRunning: eqRunState(root) === 'running',
    installedFiles: manifest?.files.length ?? 0,
    missingFiles: seen.missing,
    changedFiles: seen.changed,
    ...(manifest ? { installedAt: manifest.installedAt } : {}),
    ...(problem === null ? {} : { problem })
  }
  if (!hasMapsDir(mapsDir)) return { ...base, state: 'no-game', planned: emptyMapPackCounts(), skippedZones: [] }
  const plan = await planFor(mapsDir, manifest)
  const state: MapPackState = problem === null ? stateOf(plan, manifest) : 'manifest-problem'
  return { ...base, state, planned: plan.counts, skippedZones: plan.skippedZones }
}

async function refuse(reason: MapPackRefusal): Promise<MapPackResult> {
  return { ok: false, reason, message: MESSAGES[reason], view: await mapPackView() }
}

/** The running check as a refusal, or null when it is clear. */
function runRefusal(): MapPackRefusal | null {
  const s = eqRunState(effectiveEqRoot())
  if (s === 'clear') return null
  return s === 'running' ? 'running' : 'cannot-check'
}

type Outcome = { message: string } | { reason: MapPackRefusal }

/** Run one disk change behind the acceptance, busy and running checks. */
async function guarded(needsAcceptance: boolean, run: () => Promise<Outcome>): Promise<MapPackResult> {
  if (needsAcceptance && !getMapPackPrefs().accepted) return refuse('not-accepted')
  if (busy) return refuse('busy')
  const first = runRefusal()
  if (first !== null) return refuse(first)
  busy = true
  let outcome: Outcome
  try {
    outcome = await run()
  } catch (err) {
    logError('main:mapPack', err)
    outcome = { reason: 'write-failed' }
  } finally {
    busy = false
  }
  if ('reason' in outcome) return refuse(outcome.reason)
  return { ok: true, message: outcome.message, view: await mapPackView() }
}

/** Write (or bring up to date, or put back after a game patch) the pack. Idempotent. */
export function installMapPack(): Promise<MapPackResult> {
  const mapsDir = mapsDirOf(effectiveEqRoot())
  if (!hasMapsDir(mapsDir)) return refuse('no-game')
  return guarded(true, async () => {
    const read = readManifest(userData())
    if (manifestProblem(read, mapsDir) !== null) return { reason: 'manifest-problem' }
    const plan = await planFor(mapsDir, read.kind === 'ok' ? read.manifest : null)
    const late = runRefusal() // the game may have started while the plan was built
    if (late !== null) return { reason: late }
    const r = installPack(mapsDir, userData(), plan, { now: new Date() })
    logInfo(`[everquest-companion] map pack: ${String(r.written)} written, ${String(r.unchanged)} unchanged, ${String(r.retired)} retired`)
    return { message: `Map labels installed: ${plan.counts.labels.toLocaleString('en-US')} labels in ${String(plan.counts.zones)} zones.` }
  })
}

/** Take every file of ours back out. Needs no acceptance: removing is always allowed. */
export function removeMapPack(): Promise<MapPackResult> {
  const mapsDir = mapsDirOf(effectiveEqRoot())
  return guarded(false, () => {
    const r = removePack(userData(), mapsDir)
    logInfo(`[everquest-companion] map pack: ${String(r.removed)} removed, ${String(r.restored)} restored, ${String(r.kept)} kept, ${String(r.unresolved)} unresolved`)
    const kept = r.kept > 0 ? ` ${String(r.kept)} file(s) changed since EQ Zera wrote them were left in place.` : ''
    const open = r.unresolved > 0 ? ` ${String(r.unresolved)} could not be resolved and were left alone, with EQ Zera's record of them.` : ''
    return Promise.resolve({ message: `Map labels removed.${kept}${open}` })
  })
}
