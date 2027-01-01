// storeCombinedLogs.ts - the persisted half of COMBINED LOGS (shared/combinedLogs.ts), plus the one
// question main asks of it: which files are read with this character's?
//
// Through the `settingsStore` door like its neighbours, because store.ts is at the 400-line ceiling.
// Additive and optional, so there is no schema bump: an absent key is one log, which is what every
// build before this one did. Re-validated on every read, like every key a person could hand-edit.

import { sanitizeCombinedLogs, withCombinedLog, type CombinedLogsView } from '../shared/combinedLogs'
import type { CharacterRef } from '../shared/types'
import { characterId, listCharacters, parseLogName } from './log/config'
import { settingsStore } from './store'

const KEY = 'combinedLogs'

/** Every other log in the folder, and whether it is switched on for `into`. */
export function combinedLogsView(into: CharacterRef | null): CombinedLogsView {
  if (!into) return { into: null, rows: [] }
  const id = characterId(into)
  const on = new Set(sanitizeCombinedLogs(settingsStore.get(KEY))[id] ?? [])
  const rows = listCharacters()
    .filter((c) => characterId(c) !== id)
    .map((log) => ({ log, on: on.has(characterId(log)) }))
  return { into, rows }
}

/** The files to read along with the log at `into`, in a stable order; ones no longer there are absent. */
export function combinedLogPaths(into: string): string[] {
  return combinedLogsView(parseLogName(into))
    .rows.filter((r) => r.on)
    .map((r) => r.log.logPath)
    .sort()
}

export function setCombinedLog(into: CharacterRef, other: CharacterRef, on: boolean): void {
  const map = sanitizeCombinedLogs(settingsStore.get(KEY))
  settingsStore.set(KEY, withCombinedLog(map, characterId(into), characterId(other), on))
}
