// service.ts - the in-game map pack as the app runs it (shared/mapPack.ts has the why).
//
// The disk work is ./files.ts (Electron-free, temp-folder tested); this file adds what only a
// running app has: WHERE the game is (`effectiveEqRoot`, never a hard-coded path), whether it is
// RUNNING, whether the player ACCEPTED the notice (the store), and the data the labels come from.
//
// THE RULES (owner, 2026-11-15 and 2026-11-28): off by default, nothing written before the
// use-at-your-own-risk notice is accepted (main refuses, not only the card), never while an
// EverQuest client runs (the client can hold map files open), files only - no memory, no process.
//
// IN SLICES. Building the labels resolves every quest (~2.3 s, measured 2026-11-28) and planning
// reads ~125 base maps (~1.1 s); both are step generators, drained here a few milliseconds at a
// time so the main process (the log tail, the overlays) never stalls for seconds behind a card.

import { app } from 'electron'
import { logError, logInfo } from '../errorLog'
import { effectiveEqRoot } from '../log/config'
import { isEqRunning } from '../luclin/service'
import { getMapPackAccepted } from '../storeMapPack'
import mobsJson from '../../renderer/src/data/eqlegends/mobs.json'
import questsJson from '../../renderer/src/data/eqlegends/quests.json'
import { candidateSteps, type PackLabel } from '../../shared/mapPackLabels'
import { EMPTY_MAP_PACK_COUNTS, type MapPackRefusal, type MapPackResult, type MapPackState, type MapPackView } from '../../shared/mapPack'
import type { ZoneShort } from '../../shared/maps'
import type { MobData } from '../../shared/mobTypes'
import type { QuestData } from '../../shared/types'
import { ZONES } from '../../shared/zones'
import { hasMapsDir, inspectInstalled, installPack, mapsDirOf, planSteps, readManifest, removePack, type Manifest, type Plan } from './files'

const MESSAGES: Record<MapPackRefusal, string> = {
  'not-accepted': 'Accept the Use at your own risk notice first.',
  running: 'EverQuest is running. Close the game first: it can hold map files open.',
  'no-game': 'Could not find a maps folder in your EverQuest folder. Check the folder under Game.',
  'write-failed': 'Could not write to the maps folder. Check it is not read-only.',
  busy: 'The map pack is already being written.'
}

/** How long one slice may hold the main process before it yields. */
const SLICE_MS = 8

type Candidates = ReadonlyMap<ZoneShort, readonly PackLabel[]>

let candidates: Promise<Candidates> | null = null
let busy = false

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

/** Every label the app's data can place. The catalogs are immutable, so this is built once. */
function allCandidates(): Promise<Candidates> {
  candidates ??= drainSteps(
    candidateSteps({
      zones: ZONES,
      mobs: (mobsJson as unknown as MobData).mobs,
      quests: (questsJson as unknown as QuestData).quests
    })
  )
  return candidates
}

const userData = (): string => app.getPath('userData')

async function planFor(mapsDir: string, manifest: Manifest | null): Promise<Plan> {
  return drainSteps(planSteps(mapsDir, await allCandidates(), manifest))
}

function stateOf(plan: Plan, manifest: Manifest | null, seen: { missing: number; changed: number }): MapPackState {
  if (manifest === null || manifest.files.length === 0) return 'not-installed'
  if (seen.missing + seen.changed > 0) return 'needs-reapply'
  return manifest.packHash === plan.packHash ? 'installed' : 'outdated'
}

/** Where things stand, and what an install would write now. Reads, never writes. */
export async function mapPackView(): Promise<MapPackView> {
  const mapsDir = mapsDirOf(effectiveEqRoot())
  const eqRunning = await isEqRunning()
  const accepted = getMapPackAccepted()
  const manifest = readManifest(userData())
  const seen = manifest ? inspectInstalled(manifest) : { missing: 0, changed: 0 }
  const installedFiles = manifest?.files.length ?? 0
  const base = { accepted, eqRunning, installedFiles, missingFiles: seen.missing, changedFiles: seen.changed }
  const when = manifest ? { installedAt: manifest.installedAt } : {}
  if (!hasMapsDir(mapsDir)) return { ...base, ...when, state: 'no-game', planned: { ...EMPTY_MAP_PACK_COUNTS }, skippedZones: [] }
  const plan = await planFor(mapsDir, manifest)
  const state = stateOf(plan, manifest, seen)
  return { ...base, ...when, state, planned: plan.counts, skippedZones: plan.skippedZones }
}

async function refuse(reason: MapPackRefusal): Promise<MapPackResult> {
  return { ok: false, reason, message: MESSAGES[reason], view: await mapPackView() }
}

/** Run one disk change behind the acceptance, busy and running checks. */
async function guarded(needsAcceptance: boolean, run: () => Promise<string>): Promise<MapPackResult> {
  if (needsAcceptance && !getMapPackAccepted()) return refuse('not-accepted')
  if (busy) return refuse('busy')
  busy = true
  let outcome: { message: string } | { reason: MapPackRefusal }
  try {
    outcome = (await isEqRunning()) ? { reason: 'running' } : { message: await run() }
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
    const plan = await planFor(mapsDir, readManifest(userData()))
    const r = installPack(mapsDir, userData(), plan, new Date())
    logInfo(`[everquest-companion] map pack: ${String(r.written)} written, ${String(r.unchanged)} unchanged, ${String(r.retired)} retired`)
    return `Map labels installed: ${plan.counts.labels.toLocaleString('en-US')} labels in ${String(plan.counts.zones)} zones.`
  })
}

/** Take every file of ours back out. Needs no acceptance: removing is always allowed. */
export function removeMapPack(): Promise<MapPackResult> {
  return guarded(false, () => {
    const r = removePack(userData())
    logInfo(`[everquest-companion] map pack: ${String(r.removed)} removed, ${String(r.restored)} restored, ${String(r.kept)} kept`)
    const kept = r.kept > 0 ? ` ${String(r.kept)} file(s) changed since EQ Zera wrote them were left in place.` : ''
    return Promise.resolve(`Map labels removed.${kept}`)
  })
}
