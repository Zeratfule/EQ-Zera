// IPC: the Brewall map pack (src/main/mapPack/, shared/mapPack.ts).
//
// NO PATH OR URL CROSSES THIS BOUNDARY. Every handler resolves `<EQ root>\maps\Brewall` from
// `effectiveEqRoot()`, the manifest from userData and the download from eqmaps.info's own index;
// the renderer can only ask for a status, a check, an install or a removal. Install is refused in
// main until the notice is accepted, so the card's confirm is not the only thing between a click
// and a write.

import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc'
import type { MapPackProgress } from '../../shared/mapPack'
import { mapPackService } from '../mapPack/service'
import { setMapPackAccepted } from '../storeMapPack'

const pushTo =
  (sender: Electron.WebContents) =>
  (p: MapPackProgress): void => {
    if (!sender.isDestroyed()) sender.send(IPC.onMapPackProgress, p)
  }

export function registerMapPackIpc(): void {
  ipcMain.handle(IPC.mapPackStatus, () => mapPackService().view())
  ipcMain.handle(IPC.mapPackAccept, () => {
    setMapPackAccepted()
    return mapPackService().view()
  })
  ipcMain.handle(IPC.mapPackCheck, (e) => mapPackService().check(pushTo(e.sender)))
  ipcMain.handle(IPC.mapPackInstall, (e) => mapPackService().install(pushTo(e.sender)))
  ipcMain.handle(IPC.mapPackRemove, (e) => mapPackService().remove(pushTo(e.sender)))
  ipcMain.handle(IPC.mapPackForget, () => mapPackService().forget())
}
