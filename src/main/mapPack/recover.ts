// recover.ts - finish or undo a folder swap that a crash or a failed rename interrupted.
// Electron-free; the caller runs it only while EverQuest is known to be closed.
//
// An install moves through: stage (unpack into `.eqzera-brewall-new`) -> journal (manifest gets
// `pending`) -> rename `maps\Brewall` to `.eqzera-brewall-old` -> rename the stage to
// `maps\Brewall` -> commit (pending folded in) -> delete the old folder. Every stop in between
// leaves a combination of those three folders and the pending record, and this reads which one:
//
//   * pending, stage still there   -> the new set never went in: put the old folder back if it is
//                                     out, drop pending, delete the stage;
//   * pending, stage gone, Brewall  -> the new set IS in: commit, then delete the old folder;
//   * pending, stage gone, no Brewall, old there -> put the old folder back, drop pending;
//   * no pending                    -> delete a leftover stage; an old folder is deleted ONLY when
//                                     `maps\Brewall` exists (the committed set is complete),
//                                     otherwise it is put back.
//
// The old folder can hold the player's own files, so it is never deleted while it is the only copy.

import { existsSync } from 'node:fs'
import { rename as fsRename, rm } from 'node:fs/promises'
import { committed, readManifest, withoutPending, writeManifest, type Manifest } from './manifest'
import type { PackPaths } from './install'

/** The two disk operations a fault test needs to break. */
export interface SwapIo {
  rename: (from: string, to: string) => Promise<void>
  writeManifest: (userData: string, m: Manifest) => void
}

export const realIo: SwapIo = { rename: fsRename, writeManifest }

export type Recovery = 'clean' | 'rolled-back' | 'completed' | 'tidied'

/** Is there anything left over from an interrupted install? Reads only. */
export function interrupted(paths: PackPaths, m: Manifest | null): boolean {
  return m?.pending !== undefined || existsSync(paths.stageDir) || existsSync(paths.oldDir)
}

async function putOldBack(paths: PackPaths, io: SwapIo): Promise<void> {
  if (!existsSync(paths.packDir) && existsSync(paths.oldDir)) await io.rename(paths.oldDir, paths.packDir)
}

async function resolvePending(paths: PackPaths, m: Manifest, io: SwapIo): Promise<Recovery> {
  const pending = m.pending
  if (!pending) return 'clean'
  if (!existsSync(paths.stageDir) && existsSync(paths.packDir)) {
    io.writeManifest(paths.userData, committed(m, pending))
    await rm(paths.oldDir, { recursive: true, force: true })
    return 'completed'
  }
  await putOldBack(paths, io)
  io.writeManifest(paths.userData, withoutPending(m))
  await rm(paths.stageDir, { recursive: true, force: true })
  if (existsSync(paths.packDir)) await rm(paths.oldDir, { recursive: true, force: true })
  return 'rolled-back'
}

/** Bring the folders and the record back to one consistent state. Throws if a rename fails. */
export async function recover(paths: PackPaths, io: SwapIo = realIo): Promise<Recovery> {
  const read = readManifest(paths.userData)
  if (read.kind === 'ok' && read.manifest.pending) return resolvePending(paths, read.manifest, io)
  const hadStage = existsSync(paths.stageDir)
  const hadOld = existsSync(paths.oldDir)
  if (!hadStage && !hadOld) return 'clean'
  await rm(paths.stageDir, { recursive: true, force: true })
  if (hadOld) {
    if (existsSync(paths.packDir)) await rm(paths.oldDir, { recursive: true, force: true })
    else await putOldBack(paths, io)
  }
  return 'tidied'
}
