import nacl from 'tweetnacl'
import type { WorkbenchHostConnection } from '../../shared/app-lifecycle/windows/workbench-host-bridge'
import { encodeDeviceProofMessage } from '../../shared/remote-runtime/pairing/device-key-proof'
import {
  DEVICE_KEY_EPHEMERAL_RUNTIME_CAPABILITY,
  REGISTER_DEVICE_KEY_METHOD
} from '../../shared/remote-runtime/pairing/device-key-capability'
import type { RegisterDeviceKeyResult } from '../../shared/remote-runtime/pairing/device-key-registration-contract'
import {
  getPreferredPairedRuntimeConnection,
  type KnownRuntimeEnvironment
} from '../../shared/remote-runtime/host-catalog/runtime-environments'
import { sendRemoteRuntimeRequestOnSocket } from '../../shared/remote-runtime/requests/remote-runtime-request-socket'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import { takeWorkbenchWindowKey } from './workbench-window-key-slots'

/** A different device ID per live window keeps the server's tab selection private to that window. */
export async function registerWorkbenchWindowKey(
  environment: KnownRuntimeEnvironment,
  installationId: string,
  signal: AbortSignal
) {
  const connection = getPreferredPairedRuntimeConnection(environment)
  const { key, release } = takeWorkbenchWindowKey(connection, environment.id, installationId)
  const devicePublicKeyB64 = Buffer.from(key.publicKey).toString('base64')
  const sign = (purpose: 'auth' | 'register', hash: Uint8Array) =>
    nacl.sign.detached(encodeDeviceProofMessage(purpose, hash), key.secretKey)
  try {
    const response = await sendRemoteRuntimeRequestOnSocket<RegisterDeviceKeyResult>(
      connection,
      REGISTER_DEVICE_KEY_METHOD,
      undefined,
      15_000,
      undefined,
      (status) => {
        if (
          !status.ok ||
          !status.result.capabilities?.includes(DEVICE_KEY_EPHEMERAL_RUNTIME_CAPABILITY)
        ) {
          throw new Error('The paired server does not support temporary window identities.')
        }
      },
      signal,
      ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES,
      {
        paramsForStatus: (_status, transcriptHashB64) => {
          if (!transcriptHashB64) {
            throw new Error('A window identity requires an authenticated v2 connection.')
          }
          return {
            devicePublicKeyB64,
            deviceProofB64: Buffer.from(
              sign('register', Buffer.from(transcriptHashB64, 'base64'))
            ).toString('base64'),
            deviceLabel: 'Orca Window',
            ephemeral: true
          }
        }
      }
    )
    if (
      !response.ok ||
      typeof response.result?.deviceId !== 'string' ||
      !response.result.deviceId
    ) {
      throw new Error('The paired server did not register this window.')
    }
    const details: WorkbenchHostConnection = {
      name: environment.name,
      endpoint: connection.endpoint,
      hostPublicKeyB64: connection.hostPublicKeyB64,
      deviceId: response.result.deviceId,
      devicePublicKeyB64
    }
    return {
      details,
      signAuth: (hash: Uint8Array) => sign('auth', hash),
      dispose: release
    }
  } catch (error) {
    release()
    throw error
  }
}
