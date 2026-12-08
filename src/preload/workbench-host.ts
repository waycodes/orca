import { contextBridge, ipcRenderer } from 'electron'
import { workbenchWindowCommandsApi } from './api/window-ui/workbench-window-commands-bridge'
import { onRequestWorkbenchWindowSelection } from './api/window-ui/workbench-window-selection-subscription'
import {
  WORKBENCH_CATALOG_CONNECT,
  WORKBENCH_CATALOG_LIST,
  WORKBENCH_CATALOG_RETIRED,
  WORKBENCH_CATALOG_SIGN_AUTH,
  type WorkbenchCatalogBridge
} from '../shared/app-lifecycle/windows/workbench-host-bridge'
import { RUNTIME_ENVIRONMENT_CATALOG_CHANGED_CHANNEL } from '../shared/remote-runtime/host-catalog/runtime-environment-catalog-channel'
import {
  WORKBENCH_KEYBINDINGS_GET,
  WORKBENCH_KEYBINDINGS_INVALIDATED,
  WORKBENCH_KEYBINDINGS_OPEN_IN_VSCODE,
  WORKBENCH_KEYBINDINGS_RELOAD,
  WORKBENCH_KEYBINDINGS_SET_ACTION,
  type WorkbenchWindowKeybindings
} from '../shared/app-lifecycle/windows/workbench-window-keybindings'

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('orcaWorkbenchCommands', workbenchWindowCommandsApi)
  contextBridge.exposeInMainWorld('orcaWorkbenchKeybindings', {
    get: () => ipcRenderer.invoke(WORKBENCH_KEYBINDINGS_GET),
    setAction: (args) => ipcRenderer.invoke(WORKBENCH_KEYBINDINGS_SET_ACTION, args),
    reload: () => ipcRenderer.invoke(WORKBENCH_KEYBINDINGS_RELOAD),
    openInVSCode: () => ipcRenderer.invoke(WORKBENCH_KEYBINDINGS_OPEN_IN_VSCODE),
    onInvalidated: (callback) => {
      const listener = () => callback()
      ipcRenderer.on(WORKBENCH_KEYBINDINGS_INVALIDATED, listener)
      return () => ipcRenderer.removeListener(WORKBENCH_KEYBINDINGS_INVALIDATED, listener)
    }
  } satisfies WorkbenchWindowKeybindings)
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
