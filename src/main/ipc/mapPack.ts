// IPC: the in-game map pack (src/main/mapPack/service.ts, shared/mapPack.ts).
//
// NO PATH CROSSES THIS BOUNDARY, and nothing the renderer sends is used: every handler takes no
// arguments, resolves `<EQ root>\maps` from `effectiveEqRoot()` and the manifest from userData, and
// answers a view. Install is refused in main until the notice is accepted, so the card's confirm
// is not the only thing between a click and a write.

import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc'
import { installMapPack, mapPackView, removeMapPack } from '../mapPack/service'
import { setMapPackAccepted } from '../storeMapPack'

export function registerMapPackIpc(): void {
  ipcMain.handle(IPC.mapPackStatus, () => mapPackView())
  ipcMain.handle(IPC.mapPackAccept, () => {
    setMapPackAccepted()
    return mapPackView()
  })
  ipcMain.handle(IPC.mapPackInstall, () => installMapPack())
  ipcMain.handle(IPC.mapPackRemove, () => removeMapPack())
}
