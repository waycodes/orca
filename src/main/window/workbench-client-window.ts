import { app, BrowserWindow, dialog, nativeTheme, type BaseWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { WEB_CLIENT_INDEX_FILENAME } from '../../shared/web-client/bundled-web-client-root'
import { translateMain } from '../i18n/main-i18n'
import type { KeybindingService } from '../keybindings/keybinding-service'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import {
  isBackgroundLaunch,
  showWindowWithoutStealingFocus
} from './activation/foreground-activation-policy'
import { desktopRendererHtmlPath } from './desktop-bundle-paths'
import { MIN_WIDTH, MIN_HEIGHT } from './main-window/main-window-visual-lifecycle'
import { installPrivilegedWindowNavigationPolicy } from './security/privileged-window-navigation'
import { resolveMainBundleDir } from '../worker-threads/worker-thread-entry-path'
import { trackWorkbenchDocument } from './workbench-window-document'

const clients = new Set<BrowserWindow>()
let retainedHost: BrowserWindow | null = null

export function getWorkbenchClientWindows(): BrowserWindow[] {
  return [...clients]
}

export function isWorkbenchClientWindow(window: BaseWindow): boolean {
  return window instanceof BrowserWindow && clients.has(window)
}

export function cancelRetainedWorkbenchHostClose(): void {
  retainedHost?.off('show', cancelRetainedWorkbenchHostClose)
  retainedHost?.off('closed', cancelRetainedWorkbenchHostClose)
  retainedHost = null
}

export function retainWorkbenchHostOnClose(host: BrowserWindow): boolean {
  if (!clients.size) {
    return false
  }
  if (retainedHost !== host) {
    cancelRetainedWorkbenchHostClose()
    retainedHost = host
    host.once('show', cancelRetainedWorkbenchHostClose)
    host.once('closed', cancelRetainedWorkbenchHostClose)
  }
  host.hide()
  return true
}

function releaseHostAfterLastClient(): void {
  const host = retainedHost
  if (clients.size || !host) {
    return
  }
  cancelRetainedWorkbenchHostClose()
  if (!host.isDestroyed()) {
    // The ordinary close may ask about unsaved work in the original window.
    showWindowWithoutStealingFocus(host)
    host.close()
  }
}

function localWindowAccess(rpc: OrcaRuntimeRpcServer) {
  const offer = rpc.createWorkbenchWindowOffer()
  if (!offer.available) {
    throw new Error(offer.guidance)
  }

  return {
    pairingUrl: offer.pairingUrl,
    dispose: (): void => {
      try {
        rpc.revokeRuntimeAccess(offer.deviceId)
      } catch {
        // Startup drops window-owned credentials if the registry was unwritable during close.
        console.warn('[window] Could not retire the closed workbench window’s runtime access.')
      }
    }
  }
}

export async function createWorkbenchClientWindow(
  rpc: OrcaRuntimeRpcServer,
  keybindings: KeybindingService,
  onKeybindingsChanged: () => void,
  zoomLevel: number,
  environmentId: string | null = null,
  initialWorkspace?: { worktreeId: string; repoId: string }
): Promise<BrowserWindow> {
  const [
    { installWorkbenchWindowCatalog, requireWorkbenchEnvironment },
    { installWorkbenchWindowKeybindings },
    { installWorkbenchWindowCommands }
  ] = await Promise.all([
    import('./workbench-window-catalog'),
    import('./workbench-window-keybindings'),
    import('./workbench-window-commands')
  ])
  if (environmentId !== null) {
    await requireWorkbenchEnvironment(environmentId)
  }
  const access = localWindowAccess(rpc)
  let window: BrowserWindow | undefined
  try {
    window = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
      show: false,
      title: app.name,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0a0a' : '#ffffff',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        partition: `orca-workbench-${randomUUID()}`,
        preload: join(resolveMainBundleDir(__dirname), 'workbench-host-preload.js')
      }
    })
    const client = window
    clients.add(client)
    client.once('closed', () => {
      clients.delete(client)
      access.dispose()
      releaseHostAfterLastClient()
    })
    const contents = client.webContents
    installPrivilegedWindowNavigationPolicy(contents)
    contents.session.setPermissionCheckHandler(() => false)
    contents.session.setPermissionRequestHandler((_sender, _permission, callback) =>
      callback(false)
    )
    contents.once('dom-ready', () => contents.setZoomLevel(zoomLevel))
    contents.on('will-prevent-unload', (event) => {
      if (isBackgroundLaunch()) {
        return
      }
      const choice = dialog.showMessageBoxSync(client, {
        type: 'warning',
        message: translateMain(
          'menu.workbenchLeave',
          'Leave this window? Unsaved changes may be lost.'
        ),
        buttons: [
          translateMain('menu.workbenchStay', 'Stay'),
          translateMain('menu.workbenchLeaveButton', 'Leave')
        ],
        defaultId: 0,
        cancelId: 0
      })
      if (choice === 1) {
        event.preventDefault()
      }
    })
    client.once('ready-to-show', () => showWindowWithoutStealingFocus(client))

    // The fragment never reaches an HTTP server; the bundled client clears it after pairing.
    const url =
      !app.isPackaged && process.env.ELECTRON_RENDERER_URL
        ? new URL(WEB_CLIENT_INDEX_FILENAME, process.env.ELECTRON_RENDERER_URL)
        : pathToFileURL(desktopRendererHtmlPath(WEB_CLIENT_INDEX_FILENAME))
    url.searchParams.set('nativeWindow', '1')
    if (environmentId !== null) {
      url.searchParams.set('initialEnvironmentId', environmentId)
    }
    if (initialWorkspace) {
      url.searchParams.set('worktreeId', initialWorkspace.worktreeId)
      url.searchParams.set('repoId', initialWorkspace.repoId)
    }
    trackWorkbenchDocument(contents, url)
    installWorkbenchWindowCatalog(client)
    installWorkbenchWindowKeybindings(client, keybindings, onKeybindingsChanged)
    installWorkbenchWindowCommands(client)
    url.hash = new URLSearchParams({ pairing: access.pairingUrl }).toString()
    await client.loadURL(url.href)
    return client
  } catch {
    if (!window) {
      access.dispose()
    } else if (!window.isDestroyed()) {
      window.destroy()
    }
    // Electron load errors can contain the pairing fragment.
    throw new Error(
      translateMain('menu.workbenchOpenFailed', 'Could not open another Orca window.')
    )
  }
}
