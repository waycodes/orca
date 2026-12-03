import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import {
  WORKBENCH_HOST_BOOTSTRAP,
  WORKBENCH_HOST_SIGN_AUTH
} from '../../shared/app-lifecycle/windows/workbench-host-bridge'
import {
  getRuntimeEnvironmentRegistryRoot,
  readRegisteredPairingRevision
} from '../ipc/runtime-environments/catalog/runtime-environment-registry-root'
import {
  isRuntimeEnvironmentManuallyDisconnected,
  runtimeEnvironmentManualDisconnectCount
} from '../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { getRuntimeEnvironmentCapabilityIncarnation } from '../ipc/runtime-environments/connections/runtime-environment-capability-evidence'
import { onRuntimeEnvironmentTransportGenerationRetired } from '../ipc/runtime-environments/connections/runtime-environment-transport-generation'
import { resolveManagedRuntimeEnvironment } from '../ipc/runtime-environments/managed-orcad/runtime-environment-managed-tunnel'
import { registerWorkbenchWindowKey } from './workbench-paired-host'
import { pairedDesktopInstanceId } from '../ipc/runtime-environments/connections/paired-desktop-instance-id'
import { onRuntimeEnvironmentRemoved } from '../ipc/runtime-environments/catalog/runtime-environment-removal-hooks'

export async function createPairedWindowAccess(environmentId: string) {
  const epoch = getRuntimeEnvironmentCapabilityIncarnation(environmentId)
  const disconnectCount = runtimeEnvironmentManualDisconnectCount(environmentId)
  let retired = false
  const isCurrent = () =>
    !retired &&
    !isRuntimeEnvironmentManuallyDisconnected(environmentId) &&
    epoch === getRuntimeEnvironmentCapabilityIncarnation(environmentId) &&
    disconnectCount === runtimeEnvironmentManualDisconnectCount(environmentId)
  if (!isCurrent()) {
    throw new Error('The selected server is disconnected.')
  }
  const environment = await resolveManagedRuntimeEnvironment(
    getRuntimeEnvironmentRegistryRoot(),
    environmentId
  )
  if (environment.id !== environmentId || !isCurrent()) {
    throw new Error('The selected pairing changed.')
  }
  const key = await registerWorkbenchWindowKey(
    environment,
    await pairedDesktopInstanceId(getRuntimeEnvironmentRegistryRoot())
  )
  try {
    const revision = await readRegisteredPairingRevision(environmentId)
    if (revision !== (environment.pairingRevision ?? environment.createdAt) || !isCurrent()) {
      throw new Error('The selected pairing changed.')
    }
    return {
      dispose: key.dispose,
      install(client: BrowserWindow, document: URL): void {
        const contents = client.webContents
        if (!isCurrent()) {
          throw new Error('The selected pairing changed.')
        }
        const admit = (event: IpcMainInvokeEvent) => {
          const frame = event.senderFrame
          if (!isCurrent() || event.sender !== contents || !frame || frame !== contents.mainFrame) {
            throw new Error('This window cannot use the selected pairing.')
          }
          const url = new URL(frame.url)
          if (
            url.protocol !== document.protocol ||
            url.host !== document.host ||
            url.pathname !== document.pathname
          ) {
            throw new Error('This document cannot use the selected pairing.')
          }
        }
        contents.ipc.handle(WORKBENCH_HOST_BOOTSTRAP, (event) => {
          admit(event)
          return key.details
        })
        contents.ipc.handle(WORKBENCH_HOST_SIGN_AUTH, (event, hash: unknown) => {
          admit(event)
          if (!(hash instanceof Uint8Array) || hash.byteLength !== 32) {
            throw new Error('Invalid handshake transcript.')
          }
          return key.signAuth(hash)
        })
        // Discard active sockets when the user disconnects, forgets or replaces the pairing.
        const retire = (id: string) => {
          if (id === environmentId && !retired && !client.isDestroyed()) {
            retired = true
            // Unload the authenticated document without bypassing its unsaved-file guard.
            void contents.session.closeAllConnections().catch(() => {})
            client.close()
          }
        }
        const stopRemoved = onRuntimeEnvironmentRemoved(retire)
        const stopTransport = onRuntimeEnvironmentTransportGenerationRetired((id) => {
          if (!isCurrent()) {
            retire(id)
          }
        })
        client.once('closed', () => {
          stopRemoved()
          stopTransport()
        })
      }
    }
  } catch (error) {
    key.dispose()
    throw error
  }
}
