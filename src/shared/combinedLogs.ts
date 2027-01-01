// combinedLogs.ts - WHICH LOGS ARE READ TOGETHER AS ONE CHARACTER (Discord request, 2026-12-30).
//
// An EQ Legends alias writes a log of its own, so one character's drops, quests and AAs end up in
// two files. The player switches the other logs on for a character, and the engine merges them in
// time order (engine/crates/zengine/src/sources.rs). Nothing about any file is changed.
//
// KEYED BY THE CHARACTER THEY ARE READ INTO, so the choice belongs to the log you picked in the
// title bar: picking the alias itself still shows the alias alone. Ids are `name_server`
// (log/config.ts `characterId`), never paths, so moving the EverQuest folder loses nothing.

import type { CharacterRef } from './types'

/** Character id -> the ids of the other logs read into it. An absent key is one log, as ever. */
export type CombinedLogs = Record<string, string[]>

/** One switch on the panel: another log in the folder, and whether it is read with the active one. */
export interface CombinedLogRow {
  log: CharacterRef
  on: boolean
}

/** What the panel draws. `into` is the active character, or null when no log is being read. */
export interface CombinedLogsView {
  into: CharacterRef | null
  rows: CombinedLogRow[]
}

/** Whatever was on disk, as a valid map: string ids only, no repeats, never a character into itself. */
export function sanitizeCombinedLogs(raw: unknown): CombinedLogs {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: CombinedLogs = {}
  for (const [into, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue
    const ids = [...new Set(list.filter((id): id is string => typeof id === 'string' && id !== '' && id !== into))]
    if (ids.length > 0) out[into] = ids
  }
  return out
}

/** The map with one switch moved. */
export function withCombinedLog(map: CombinedLogs, into: string, other: string, on: boolean): CombinedLogs {
  const rest = (map[into] ?? []).filter((id) => id !== other)
  return sanitizeCombinedLogs({ ...map, [into]: on ? [...rest, other] : rest })
}
