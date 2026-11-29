// preload/mapPack.ts — the Brewall map pack card's bridge, as one spread into `api` (index.ts is at
// the factoring ceiling). No method takes or returns a path: main resolves the game folder itself.

import { ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { MapPackProgress, MapPackResult, MapPackView } from '../shared/mapPack'

export const mapPackBridge = {
  /** Installed release, newest known release, accepted, game running. Never touches the network. */
  getMapPack: (): Promise<MapPackView> => ipcRenderer.invoke(IPC.mapPackStatus),
  /** Remember that the player accepted the use-at-your-own-risk notice. */
  acceptMapPack: (): Promise<MapPackView> => ipcRenderer.invoke(IPC.mapPackAccept),
  /** Ask eqmaps.info for the newest release. */
  checkMapPack: (): Promise<MapPackResult> => ipcRenderer.invoke(IPC.mapPackCheck),
  /** Download and install (or update to) the newest release; refused before acceptance and while EverQuest runs. */
  installMapPack: (): Promise<MapPackResult> => ipcRenderer.invoke(IPC.mapPackInstall),
  /** Take back exactly the files EQ Zera wrote. */
  removeMapPack: (): Promise<MapPackResult> => ipcRenderer.invoke(IPC.mapPackRemove),
  /** Drop a record that cannot be acted on (another EQ folder, unreadable); no map file is touched. */
  forgetMapPack: (): Promise<MapPackResult> => ipcRenderer.invoke(IPC.mapPackForget),
  /** Progress pushes; returns the unsubscribe. */
  onMapPackProgress: (cb: (p: MapPackProgress) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, p: MapPackProgress): void => cb(p)
    ipcRenderer.on(IPC.onMapPackProgress, listener)
    return () => ipcRenderer.removeListener(IPC.onMapPackProgress, listener)
  }
}
