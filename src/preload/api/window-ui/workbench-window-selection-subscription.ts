import { ipcRenderer } from 'electron'
import type { ReadWorkbenchWindowSelection } from '../../../shared/app-lifecycle/windows/workbench-window-selection'

export function onRequestWorkbenchWindowSelection(read: ReadWorkbenchWindowSelection): () => void {
  const listener = (_event: Electron.IpcRendererEvent, { requestId }: { requestId: string }) => {
    let selection: ReturnType<ReadWorkbenchWindowSelection>
    try {
      selection = read()
    } catch {
      // The window may be tearing down its renderer context; answer as unavailable.
    }
    ipcRenderer.send('ui:workbenchWindowSelectionReply', { requestId, selection })
  }
  ipcRenderer.on('ui:requestWorkbenchWindowSelection', listener)
  return () => ipcRenderer.removeListener('ui:requestWorkbenchWindowSelection', listener)
}
