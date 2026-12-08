import { ipcRenderer } from 'electron'
import {
  WORKBENCH_FORCE_RELOAD,
  WORKBENCH_OPEN_SETTINGS,
  WORKBENCH_ZOOM,
  type WorkbenchWindowCommands
} from '../../../shared/app-lifecycle/windows/workbench-window-commands'

export const workbenchWindowCommandsApi: WorkbenchWindowCommands = {
  forceReload: () => ipcRenderer.invoke(WORKBENCH_FORCE_RELOAD),
  zoom: (direction) => ipcRenderer.invoke(WORKBENCH_ZOOM, direction),
  onOpenSettings: (callback) => {
    const listener = () => callback()
    ipcRenderer.on(WORKBENCH_OPEN_SETTINGS, listener)
    return () => ipcRenderer.removeListener(WORKBENCH_OPEN_SETTINGS, listener)
  }
}
