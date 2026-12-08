import type { BrowserWindow } from 'electron'
import {
  WORKBENCH_FORCE_RELOAD,
  WORKBENCH_OPEN_SETTINGS,
  WORKBENCH_ZOOM
} from '../../shared/app-lifecycle/windows/workbench-window-commands'
import { zoomCompanionWindow } from './companion-window-zoom'
import { reloadWithRendererCheckpoint } from './renderer-relays/native-unload-coordinator'
import { admitWorkbenchDocument, committedWorkbenchDocument } from './workbench-window-document'

export function installWorkbenchWindowCommands(client: BrowserWindow): void {
  const contents = client.webContents
  contents.ipc.handle(WORKBENCH_FORCE_RELOAD, (event) => {
    const assertDocument = admitWorkbenchDocument(contents, event)
    return reloadWithRendererCheckpoint(contents, true, assertDocument)
  })
  contents.ipc.handle(WORKBENCH_ZOOM, (event, direction: unknown) => {
    admitWorkbenchDocument(contents, event)
    if (direction !== 'in' && direction !== 'out' && direction !== 'reset') {
      throw new Error('Invalid zoom direction.')
    }
    zoomCompanionWindow(client, direction)
  })
}

export function openWorkbenchWindowSettings(client: BrowserWindow): void {
  if (!client.isDestroyed() && committedWorkbenchDocument(client.webContents)) {
    client.webContents.send(WORKBENCH_OPEN_SETTINGS)
  }
}
