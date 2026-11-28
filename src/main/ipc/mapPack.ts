// IPC: the in-game map pack (src/main/mapPack/service.ts, shared/mapPack.ts).
//
// NO PATH CROSSES THIS BOUNDARY. Every handler resolves `<EQ root>\maps` from `effectiveEqRoot()`
// and the manifest from userData, and answers a view. The one thing the renderer sends is a
// category patch, re-validated through `mergeMapPackPrefs` (unknown keys and non-booleans dropped).
// Install is refused in main until the notice is accepted, so the card's confirm is not the only
// thing between a click and a write.

import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc'
import { installMapPack, mapPackView, removeMapPack } from '../mapPack/service'
import { setMapPackPrefs } from '../storeMapPack'

export function registerMapPackIpc(): void {
  ipcMain.handle(IPC.mapPackStatus, () => mapPackView())
  ipcMain.handle(IPC.mapPackAccept, () => {
    setMapPackPrefs({ accepted: true })
    return mapPackView()
  })
  ipcMain.handle(IPC.mapPackSetCategories, (_e, patch: unknown) => {
    setMapPackPrefs({ categories: patch })
    return mapPackView()
  })
  ipcMain.handle(IPC.mapPackInstall, () => installMapPack())
  ipcMain.handle(IPC.mapPackRemove, () => removeMapPack())
}
