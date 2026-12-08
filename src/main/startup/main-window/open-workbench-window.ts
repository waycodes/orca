import { app, dialog, type BrowserWindow } from 'electron'
import { pathToFileURL } from 'node:url'
import { WEB_CLIENT_INDEX_FILENAME } from '../../../shared/web-client/bundled-web-client-root'
import {
  workbenchWindowSelectionSchema,
  type WorkbenchWindowSelection
} from '../../../shared/app-lifecycle/windows/workbench-window-selection'
import { electronDocumentEndpoint } from '../../backend-desktop/electron-document-endpoint'
import { translateMain } from '../../i18n/main-i18n'
import { getTrustedUIRendererWebContents } from '../../ipc/ui'
import { installWorkbenchClientMenu } from '../../menu/workbench-client-menu'
import { isQuittingForUpdate } from '../../updater/updater-service-slot'
import {
  isBackgroundLaunch,
  isOrcadSidecarLaunch
} from '../../window/activation/foreground-activation-policy'
import { getWindowCloseInFlight } from '../../window/renderer-relays/native-unload-coordinator'
import { requestRendererReply } from '../../window/renderer-relays/renderer-reply-request'
import { desktopRendererHtmlPath } from '../../window/desktop-bundle-paths'
import { isRendererDocumentNavigation } from '../../window/security/renderer-document-navigation'
import { committedWorkbenchDocument } from '../../window/workbench-window-document'
import {
  createWorkbenchClientWindow,
  isWorkbenchClientWindow
} from '../../window/workbench-client-window'
import { mainProcessState as state } from '../main-process-state'
import { quitTeardownStartGate } from '../quit/quit-teardown-start-gate'
import { isBlockingInstallDirAclRepairInFlight } from '../windows-install-permissions/windows-install-dir-acl-recovery'
import { isWorkbenchClientQuitPending } from './workbench-client-quit'

function quitPending(): boolean {
  return (
    state.isQuitting ||
    isWorkbenchClientQuitPending() ||
    isQuittingForUpdate() ||
    quitTeardownStartGate.hasStarted()
  )
}

async function getInvokingSelection(
  source: BrowserWindow,
  owner: BrowserWindow
): Promise<WorkbenchWindowSelection> {
  const sender = source.webContents
  const client = isWorkbenchClientWindow(source)
  if (!client && (source !== owner || getTrustedUIRendererWebContents() !== sender)) {
    throw new Error('Workbench host unavailable')
  }
  const frame = sender.mainFrame
  const clientDocument = client ? committedWorkbenchDocument(sender) : undefined
  if (client && !clientDocument) {
    throw new Error('Workbench selection unavailable')
  }
  const page = client ? WEB_CLIENT_INDEX_FILENAME : 'index.html'
  const devUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
  const expected = devUrl ? new URL(page, devUrl) : pathToFileURL(desktopRendererHtmlPath(page))
  const primaryDevPath = !client && devUrl ? new URL(devUrl).pathname : undefined
  const isExpectedDocument = (url: string): boolean => {
    if (!isRendererDocumentNavigation(expected.href, url)) {
      return false
    }
    const path = new URL(url).pathname
    return path === expected.pathname || path === primaryDevPath
  }
  if (!isExpectedDocument(frame.url)) {
    throw new Error('Workbench selection unavailable')
  }
  const document = electronDocumentEndpoint({ sender, senderFrame: frame })
  const { selection } = await requestRendererReply<{ requestId: string; selection: unknown }>(
    source,
    {
      requestChannel: 'ui:requestWorkbenchWindowSelection',
      replyChannel: 'ui:workbenchWindowSelectionReply',
      payload: {},
      timeoutMs: 3_000,
      timeoutError: 'Desktop selection timed out',
      acceptReply: (event) =>
        event.senderFrame === sender.mainFrame &&
        (!client || clientDocument === committedWorkbenchDocument(sender)) &&
        document.isCurrent() &&
        isExpectedDocument(event.senderFrame.url)
    }
  )
  return workbenchWindowSelectionSchema.parse(selection)
}

export async function openWorkbenchWindowFromMenu(
  sourceWindow?: BrowserWindow | null
): Promise<void> {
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
      if (!sourceWindow) {
        state.desktopActivationGate.requestActivation()
      }
      return
    }
    const source = sourceWindow ?? owner
    const canOpen = (): boolean =>
      !owner.isDestroyed() &&
      state.mainWindow === owner &&
      !source.isDestroyed() &&
      !getWindowCloseInFlight(owner.webContents) &&
      !quitPending()
    if (!canOpen()) {
      return
    }
    const rpc = state.core.runtimeRpc
    const keybindings = state.core.keybindings
    if (!rpc || !keybindings) {
      throw new Error('Desktop runtime unavailable')
    }
    const { environmentId, initialWorkspace } = await getInvokingSelection(source, owner)
    if (!canOpen()) {
      return
    }
    const client = await createWorkbenchClientWindow(
      rpc,
      keybindings,
      () => {
        void state.core.pluginService
          ?.reconcileActivationState()
          .catch((error) => console.error('[keybindings] Failed to reconcile plugins:', error))
      },
      state.nativeSettings?.getUI().uiZoomLevel ?? 0,
      environmentId,
      initialWorkspace
    )
    if (!canOpen()) {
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
