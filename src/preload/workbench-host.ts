import { contextBridge, ipcRenderer } from 'electron'
import { onRequestWorkbenchWindowSelection } from './api/window-ui/workbench-window-selection-subscription'
import {
  WORKBENCH_CATALOG_CONNECT,
  WORKBENCH_CATALOG_LIST,
  WORKBENCH_CATALOG_RETIRED,
  WORKBENCH_CATALOG_SIGN_AUTH,
  type WorkbenchCatalogBridge
} from '../shared/app-lifecycle/windows/workbench-host-bridge'
import { RUNTIME_ENVIRONMENT_CATALOG_CHANGED_CHANNEL } from '../shared/remote-runtime/host-catalog/runtime-environment-catalog-channel'

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('orcaWorkbenchSelection', onRequestWorkbenchWindowSelection)
  contextBridge.exposeInMainWorld('orcaWorkbenchCatalog', {
    list: () => ipcRenderer.invoke(WORKBENCH_CATALOG_LIST),
    connect: (id, revision, replaceDeviceId) =>
      ipcRenderer.invoke(WORKBENCH_CATALOG_CONNECT, id, revision, replaceDeviceId),
    signAuth: (id, revision, hash) =>
      ipcRenderer.invoke(WORKBENCH_CATALOG_SIGN_AUTH, id, revision, hash),
    onRetired: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, environmentId: string) =>
        callback(environmentId)
      ipcRenderer.on(WORKBENCH_CATALOG_RETIRED, listener)
      return () => ipcRenderer.removeListener(WORKBENCH_CATALOG_RETIRED, listener)
    },
    onCatalogChanged: (callback) => {
      const listener = () => callback()
      ipcRenderer.on(RUNTIME_ENVIRONMENT_CATALOG_CHANGED_CHANNEL, listener)
      return () => ipcRenderer.removeListener(RUNTIME_ENVIRONMENT_CATALOG_CHANGED_CHANNEL, listener)
    }
  } satisfies WorkbenchCatalogBridge)
}
