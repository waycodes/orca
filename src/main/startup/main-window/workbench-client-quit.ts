import { app, powerMonitor, type BrowserWindow } from 'electron'
import { QUIT_RENDERER_ACK_TIMEOUT_MS } from '../../../shared/app-lifecycle/shutdown/quit-teardown-deadline'
import { isSystemSessionEnding } from '../../crash-reporting/process-exits/expected-teardown-state'
import { isNativeUpdateInstallUnderWay } from '../../updater/updater-service-slot'
import { safelyRevealWindow } from '../../window/activation/focus-existing-window'
import { isBackgroundLaunch } from '../../window/activation/foreground-activation-policy'
import {
  cancelRetainedWorkbenchHostClose,
  getWorkbenchClientWindows
} from '../../window/workbench-client-window'
import { mainProcessState as state } from '../main-process-state'
import { isProcessQuitRequested, markProcessQuitRequested } from '../quit/process-quit-request'

let closingClients = false

export function isWorkbenchClientQuitPending(): boolean {
  return closingClients
}

function closeClient(window: BrowserWindow): Promise<boolean> {
  if (window.isDestroyed()) {
    return Promise.resolve(true)
  }
  const contents = window.webContents
  return new Promise((resolve) => {
    const finish = (closed: boolean): void => {
      clearTimeout(deadline)
      contents.off('will-prevent-unload', onVeto)
      window.off('closed', onClosed)
      resolve(closed)
    }
    const onClosed = (): void => finish(true)
    // The client's earlier listener prevents the event when the user chooses Leave.
    const onVeto = (event: Electron.Event): void => {
      if (!event.defaultPrevented) {
        finish(false)
      }
    }
    const deadline = setTimeout(() => {
      if (!window.isDestroyed()) {
        console.warn('[window] Workbench client did not respond to Quit; closing it.')
        window.destroy()
      }
      finish(true)
    }, QUIT_RENDERER_ACK_TIMEOUT_MS)
    deadline.unref()
    contents.on('will-prevent-unload', onVeto)
    window.once('closed', onClosed)
    try {
      window.close()
    } catch {
      finish(window.isDestroyed())
    }
  })
}

async function closeClientsThenQuit(
  clients: BrowserWindow[],
  continueQuit: () => void
): Promise<void> {
  try {
    cancelRetainedWorkbenchHostClose()
    const host = state.mainWindow
    if (host && !host.isDestroyed() && !host.isVisible() && !isBackgroundLaunch()) {
      safelyRevealWindow(host)
    }
    for (const client of clients) {
      if (!(await closeClient(client))) {
        return
      }
    }
  } catch {
    console.warn('[window] Could not finish closing workbench clients.')
    return
  } finally {
    closingClients = false
  }
  continueQuit()
}

/** A client that chooses Stay must keep the desktop renderer that serves its requests. */
export function deferQuitForWorkbenchClients(continueQuit: () => void): boolean {
  if (closingClients) {
    return true
  }
  const clients = getWorkbenchClientWindows()
  if (!clients.length) {
    return false
  }
  closingClients = true
  // Let before-quit's veto take effect before closing any window.
  queueMicrotask(() => void closeClientsThenQuit(clients, continueQuit))
  return true
}

export function installWorkbenchClientQuitGuard(): void {
  if (!state.isServeMode && (process.platform === 'darwin' || process.platform === 'linux')) {
    powerMonitor.on('shutdown', markProcessQuitRequested)
  }
  app.prependListener('before-quit', (event) => {
    if (event.defaultPrevented) {
      return
    }
    if (isSystemSessionEnding() || isProcessQuitRequested() || isNativeUpdateInstallUnderWay()) {
      cancelRetainedWorkbenchHostClose()
      return
    }
    if (!state.isServeMode && deferQuitForWorkbenchClients(() => app.quit())) {
      event.preventDefault()
      state.isQuitting = false
    }
  })
}
