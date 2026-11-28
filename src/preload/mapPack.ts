// preload/mapPack.ts — the in-game map pack card's bridge, as one spread into `api` (index.ts is at
// the factoring ceiling). No method takes or returns a path: main resolves the game folder itself.

import { ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { MapPackResult, MapPackView } from '../shared/mapPack'

export const mapPackBridge = {
  /** Installed? Put back by a game patch? What would an install write? */
  getMapPack: (): Promise<MapPackView> => ipcRenderer.invoke(IPC.mapPackStatus),
  /** Remember that the player accepted the use-at-your-own-risk notice. */
  acceptMapPack: (): Promise<MapPackView> => ipcRenderer.invoke(IPC.mapPackAccept),
  /** Write or update the label files (refused before acceptance and while EverQuest runs). */
  installMapPack: (): Promise<MapPackResult> => ipcRenderer.invoke(IPC.mapPackInstall),
  /** Take back exactly the files EQ Zera wrote. */
  removeMapPack: (): Promise<MapPackResult> => ipcRenderer.invoke(IPC.mapPackRemove)
}
