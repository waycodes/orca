import { BrowserWindow } from 'electron'
import { WORKBENCH_KEYBINDINGS_INVALIDATED } from '../../shared/app-lifecycle/windows/workbench-window-keybindings'
import type { KeybindingFileSnapshot } from '../../shared/keybindings/types'
import { refreshGrabShortcutPolicies } from '../browser/guest-lifecycle/input/shortcuts/browser-guest-grab-shortcuts'
import { rebuildAppMenu } from '../menu/register-app-menu'
import { getWorkbenchClientWindows } from '../window/workbench-client-window'
import { committedWorkbenchDocument } from '../window/workbench-window-document'

export function createKeybindingPublisher(onChanged?: () => void) {
  return (snapshot: KeybindingFileSnapshot): KeybindingFileSnapshot => {
    broadcastKeybindingsChanged(snapshot)
    onChanged?.()
    return snapshot
  }
}

export function broadcastKeybindingsChanged(snapshot: KeybindingFileSnapshot): void {
  const clients = getWorkbenchClientWindows()
  for (const window of BrowserWindow.getAllWindows()) {
    // A window torn down mid-loop must not keep the others on a stale map.
    try {
      if (window.isDestroyed() || window.webContents.isDestroyed()) {
        continue
      }
      if (clients.includes(window)) {
        if (committedWorkbenchDocument(window.webContents)) {
          window.webContents.send(WORKBENCH_KEYBINDINGS_INVALIDATED)
        }
      } else {
        window.webContents.send('keybindings:changed', snapshot)
      }
    } catch (error) {
      console.error('[keybindings] Failed to send keybindings to a window:', error)
    }
  }
  // Each consumer refreshes on its own, so one failing cannot leave the other stale.
  try {
    refreshGrabShortcutPolicies()
  } catch (error) {
    console.error('[keybindings] Failed to refresh grab shortcut policies:', error)
  }
  try {
    rebuildAppMenu()
  } catch (error) {
    console.error('[keybindings] Failed to rebuild the app menu:', error)
  }
}
