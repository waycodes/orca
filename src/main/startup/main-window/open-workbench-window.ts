import { dialog } from 'electron'
import { translateMain } from '../../i18n/main-i18n'
import { installWorkbenchClientMenu } from '../../menu/workbench-client-menu'
import { isQuittingForUpdate } from '../../updater/updater-service-slot'
import {
  isBackgroundLaunch,
  isOrcadSidecarLaunch
} from '../../window/activation/foreground-activation-policy'
import { getWindowCloseInFlight } from '../../window/renderer-relays/native-unload-coordinator'
import { createWorkbenchClientWindow } from '../../window/workbench-client-window'
import { mainProcessState as state } from '../main-process-state'
import { quitTeardownStartGate } from '../quit/quit-teardown-start-gate'
import { isBlockingInstallDirAclRepairInFlight } from '../windows-install-permissions/windows-install-dir-acl-recovery'
import { openMainWindow } from './main-window-controller'
import { isWorkbenchClientQuitPending } from './workbench-client-quit'

function quitPending(): boolean {
  return (
    state.isQuitting ||
    isWorkbenchClientQuitPending() ||
    isQuittingForUpdate() ||
    quitTeardownStartGate.hasStarted()
  )
}

export async function openWorkbenchWindowFromMenu(): Promise<void> {
  if (quitPending() || isOrcadSidecarLaunch()) {
    return
  }
  try {
    if (
      state.desktopActivationGate?.getState() !== 'ready' ||
      isBlockingInstallDirAclRepairInFlight()
    ) {
      throw new Error('Desktop activation unavailable')
    }
    const owner = state.mainWindow
    if (!owner || owner.isDestroyed()) {
      // macOS keeps the application menu after the last window closes.
      await openMainWindow()
      return
    }
    if (getWindowCloseInFlight(owner.webContents)) {
      return
    }
    const rpc = state.core.runtimeRpc
    if (!rpc) {
      throw new Error('Desktop runtime unavailable')
    }
    const client = await createWorkbenchClientWindow(
      rpc,
      state.nativeSettings?.getUI().uiZoomLevel ?? 0
    )
    if (owner.isDestroyed() || state.mainWindow !== owner) {
      if (!client.isDestroyed()) {
        client.close()
      }
      return
    }
    installWorkbenchClientMenu(client)
  } catch {
    // A failed client load can put its private connection URL in Electron's error.
    if (quitPending()) {
      return
    }
    const message = translateMain('menu.workbenchOpenFailed', 'Could not open another Orca window.')
    if (isBackgroundLaunch()) {
      console.warn('[window]', message)
    } else {
      dialog.showErrorBox(translateMain('menu.newWindow', 'New Window'), message)
    }
  }
}
