import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import {
  WORKBENCH_CATALOG_CONNECT,
  WORKBENCH_CATALOG_LIST,
  WORKBENCH_CATALOG_RETIRED,
  WORKBENCH_CATALOG_SIGN_AUTH
} from '../../shared/app-lifecycle/windows/workbench-host-bridge'
import { RUNTIME_ENVIRONMENT_CATALOG_CHANGED_CHANNEL } from '../../shared/remote-runtime/host-catalog/runtime-environment-catalog-channel'
import { electronDocumentEndpoint } from '../backend-desktop/electron-document-endpoint'
import {
  listDesktopRuntimeEnvironments,
  readDesktopRuntimeEnvironment
} from '../ipc/runtime-environments/catalog/desktop-runtime-environment-catalog'
import { onDesktopRuntimeEnvironmentCatalogChanged } from '../ipc/runtime-environments/catalog/runtime-environment-catalog-broadcast'
import { getRuntimeEnvironmentRegistryRoot } from '../ipc/runtime-environments/catalog/runtime-environment-registry-root'
import { onRuntimeEnvironmentRemoved } from '../ipc/runtime-environments/catalog/runtime-environment-removal-hooks'
import { onRuntimeEnvironmentManualDisconnectChanged } from '../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { onRuntimeEnvironmentTransportGenerationRetired } from '../ipc/runtime-environments/connections/runtime-environment-transport-generation'
import { pairedDesktopInstanceId } from '../ipc/runtime-environments/connections/paired-desktop-instance-id'
import { trackWorkbenchDocument, committedWorkbenchDocument } from './workbench-window-document'
import { WorkbenchHostAccess } from './workbench-paired-window-access'

export async function requireWorkbenchEnvironment(id: string): Promise<void> {
  await readDesktopRuntimeEnvironment(getRuntimeEnvironmentRegistryRoot(), id)
}

export function installWorkbenchWindowCatalog(client: BrowserWindow, expected: URL): void {
  const contents = client.webContents
  const session = contents.session
  const closeWindowConnections = () => {
    void session.closeAllConnections().catch(() => {
      console.warn('[window] Could not close the workbench window’s connections.')
    })
  }
  const root = getRuntimeEnvironmentRegistryRoot()
  const list = () => listDesktopRuntimeEnvironments(root)
  trackWorkbenchDocument(contents, expected)
  const admit = (event: IpcMainInvokeEvent) => {
    const endpoint = electronDocumentEndpoint(event)
    const committed = committedWorkbenchDocument(contents)
    const assertDocument = () => {
      if (
        event.sender !== contents ||
        event.senderFrame !== contents.mainFrame ||
        !endpoint.isCurrent() ||
        !committed ||
        committedWorkbenchDocument(contents) !== committed
      ) {
        throw new Error('This document cannot use the workbench catalog.')
      }
    }
    assertDocument()
    return assertDocument
  }
  const send = (channel: string, ...args: string[]) => {
    try {
      if (committedWorkbenchDocument(contents)) {
        contents.send(channel, ...args)
      }
    } catch {
      // The renderer may already be gone during teardown.
    }
  }
  const access = new WorkbenchHostAccess({
    read: (id, revision) => readDesktopRuntimeEnvironment(root, id, revision),
    register: async (environment, signal) => {
      const [{ resolveManagedRuntimeEnvironment }, { registerWorkbenchWindowKey }, installationId] =
        await Promise.all([
          import('../ipc/runtime-environments/managed-orcad/runtime-environment-managed-tunnel'),
          import('./workbench-paired-host'),
          pairedDesktopInstanceId(root)
        ])
      signal.throwIfAborted()
      const prepared = await resolveManagedRuntimeEnvironment(
        root,
        environment.id,
        { registeredPairingRevision: environment.pairingRevision ?? environment.createdAt },
        undefined,
        signal
      )
      signal.throwIfAborted()
      return registerWorkbenchWindowKey(prepared, installationId, signal)
    },
    closeConnections: (id, pairingRetired) => {
      // An already authenticated socket remains usable without the signer. Enforce this in main.
      closeWindowConnections()
      if (pairingRetired) {
        send(WORKBENCH_CATALOG_RETIRED, id)
      }
    }
  })
  contents.ipc.handle(WORKBENCH_CATALOG_LIST, async (event) => {
    const assertDocument = admit(event)
    const rows = await list().catch(() => {
      throw new Error('Could not read the desktop server catalog.')
    })
    assertDocument()
    return rows
  })
  contents.ipc.handle(
    WORKBENCH_CATALOG_CONNECT,
    async (event, id: unknown, revision: unknown, replaceDeviceId: unknown) => {
      const assertDocument = admit(event)
      if (
        typeof id !== 'string' ||
        typeof revision !== 'number' ||
        !Number.isFinite(revision) ||
        (replaceDeviceId !== undefined && typeof replaceDeviceId !== 'string')
      ) {
        throw new Error('Invalid server pairing.')
      }
      // Managed connection errors may contain private registry or handshake data.
      try {
        return await access.connect(id, revision, assertDocument, replaceDeviceId)
      } catch {
        throw new Error('Could not connect this window to the selected server pairing.')
      }
    }
  )
  contents.ipc.handle(
    WORKBENCH_CATALOG_SIGN_AUTH,
    async (event, id: unknown, revision: unknown, hash: unknown) => {
      const assertDocument = admit(event)
      if (
        typeof id !== 'string' ||
        typeof revision !== 'number' ||
        !(hash instanceof Uint8Array) ||
        hash.byteLength !== 32
      ) {
        throw new Error('Invalid server handshake.')
      }
      try {
        return await access.signAuth(id, revision, hash, assertDocument)
      } catch {
        throw new Error('This window cannot authenticate to the selected server pairing.')
      }
    }
  )
  const stopRemoved = onRuntimeEnvironmentRemoved((id) => access.retire(id))
  const stopTransport = onRuntimeEnvironmentTransportGenerationRetired((id) =>
    access.retireIfDisconnected(id)
  )
  const stopDisconnect = onRuntimeEnvironmentManualDisconnectChanged((id) => {
    access.retireIfDisconnected(id)
    send(RUNTIME_ENVIRONMENT_CATALOG_CHANGED_CHANNEL)
  })
  const stopCatalog = onDesktopRuntimeEnvironmentCatalogChanged(() => {
    void access.reconcile(list).catch(() => {})
  })
  client.once('closed', () => {
    access.close()
    closeWindowConnections()
    stopRemoved()
    stopTransport()
    stopDisconnect()
    stopCatalog()
  })
}
