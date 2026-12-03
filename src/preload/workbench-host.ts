import { contextBridge, ipcRenderer } from 'electron'
import { onRequestWorkbenchWindowSelection } from './api/window-ui/workbench-window-selection-subscription'
import {
  WORKBENCH_HOST_BOOTSTRAP,
  WORKBENCH_HOST_SIGN_AUTH,
  WORKBENCH_PAIRED_HOST_ARGUMENT,
  type WorkbenchHostBridge
} from '../shared/app-lifecycle/windows/workbench-host-bridge'

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('orcaWorkbenchSelection', onRequestWorkbenchWindowSelection)
}

if (process.isMainFrame && process.argv.includes(WORKBENCH_PAIRED_HOST_ARGUMENT)) {
  contextBridge.exposeInMainWorld('orcaWorkbenchHost', {
    bootstrap: () => ipcRenderer.invoke(WORKBENCH_HOST_BOOTSTRAP),
    signAuth: (transcriptHash) => ipcRenderer.invoke(WORKBENCH_HOST_SIGN_AUTH, transcriptHash)
  } satisfies WorkbenchHostBridge)
}
