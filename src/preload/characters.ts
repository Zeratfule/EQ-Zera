// preload/characters.ts - WHICH CHARACTER IS BEING READ, AND WHICH LOGS WITH IT, as one spread into
// `api`. A file of its own because preload/index.ts is at the 400-line ceiling, like ./awayAlerts.ts.

import { ipcRenderer } from 'electron'
import type { CombinedLogsView } from '../shared/combinedLogs'
import { IPC } from '../shared/ipc'
import type { CharacterRef } from '../shared/types'

export interface SetCharacterResult {
  ok: boolean
  error?: string
  character?: CharacterRef
}

export const charactersApi = {
  getCharacter: (): Promise<CharacterRef | null> => ipcRenderer.invoke(IPC.getCharacter),
  listCharacters: (): Promise<CharacterRef[]> => ipcRenderer.invoke(IPC.listCharacters),
  setCharacter: (logPath: string): Promise<SetCharacterResult> => ipcRenderer.invoke(IPC.setCharacter, logPath),
  /** The active character, and every other log with its switch (src/shared/combinedLogs.ts). */
  getCombinedLogs: (): Promise<CombinedLogsView> => ipcRenderer.invoke(IPC.getCombinedLogs),
  /** Move one switch. Main reads the logs again and answers with what it stored. */
  setCombinedLog: (logPath: string, on: boolean): Promise<CombinedLogsView> =>
    ipcRenderer.invoke(IPC.setCombinedLog, logPath, on)
}
