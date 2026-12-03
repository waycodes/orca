import type {
  WorkbenchHostBridge,
  WorkbenchHostConnection
} from '../../../../shared/app-lifecycle/windows/workbench-host-bridge'
import { encodeDeviceProofMessage } from '../../../../shared/remote-runtime/pairing/device-key-proof'
import {
  MIGRATED_DEVICE_TOKEN_PREFIX,
  type WebRuntimeCredentialSource
} from '../runtime/security/web-runtime-credential-source'
import {
  createStoredWebRuntimeEnvironment,
  getPreferredWebRuntimeConnection,
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment,
  type StoredWebRuntimeEnvironment
} from './web-runtime-environment'

let pairing: {
  bridge: WorkbenchHostBridge
  host: WorkbenchHostConnection
  environment: StoredWebRuntimeEnvironment
} | null = null

export async function bootstrapWebWorkbenchHost(
  bridge: WorkbenchHostBridge,
  isCurrent: () => boolean = () => true
): Promise<void> {
  const host = await bridge.bootstrap()
  if (!isCurrent()) {
    return
  }
  const environment: StoredWebRuntimeEnvironment = {
    workbenchHostKey: true,
    ...createStoredWebRuntimeEnvironment({
      name: host.name,
      previousEnvironment: readStoredWebRuntimeEnvironment(),
      offer: {
        v: 2,
        endpoint: host.endpoint,
        publicKeyB64: host.hostPublicKeyB64,
        pairedDeviceId: host.deviceId,
        // Existing web storage uses this public placeholder for a key-only connection.
        deviceToken: `${MIGRATED_DEVICE_TOKEN_PREFIX}${host.deviceId}`
      }
    })
  }
  saveStoredWebRuntimeEnvironment(environment)
  pairing = { bridge, host, environment }
}

export function workbenchHostCredentialFor(
  environment: StoredWebRuntimeEnvironment,
  forgetPairing: () => void
): WebRuntimeCredentialSource {
  const pinned = pairing
  const matches = (candidate: StoredWebRuntimeEnvironment | null): boolean => {
    if (!pinned || !candidate || candidate.id !== pinned.environment.id) {
      return false
    }
    const connection = getPreferredWebRuntimeConnection(candidate)
    return (
      window.orcaWorkbenchHost === pinned.bridge &&
      pairing === pinned &&
      candidate.pairingRevision === pinned.environment.pairingRevision &&
      candidate.createdAt === pinned.environment.createdAt &&
      connection.endpoint === pinned.host.endpoint &&
      connection.hostPublicKeyB64 === pinned.host.hostPublicKeyB64 &&
      connection.pairedDeviceId === pinned.host.deviceId
    )
  }
  if (!pinned || !matches(environment)) {
    throw new Error('This server does not own the workbench window credential.')
  }
  const assertCurrent = (): void => {
    if (!matches(readStoredWebRuntimeEnvironment())) {
      throw new Error('The workbench window pairing changed.')
    }
  }
  const key = {
    publicKeyB64: pinned.host.devicePublicKeyB64,
    sign: async (message: Uint8Array) => {
      assertCurrent()
      const hash = message.slice(-32)
      const proof = encodeDeviceProofMessage('auth', hash)
      if (message.length !== proof.length || !proof.every((byte, i) => byte === message[i])) {
        throw new Error('The workbench window can only sign a connection authentication proof.')
      }
      return pinned.bridge.signAuth(hash)
    }
  }
  return {
    nextPlan: () => {
      assertCurrent()
      return { kind: 'device-key', deviceId: pinned.host.deviceId, key }
    },
    migrated: async () => {},
    migrationUnavailable: () => {},
    deviceRevoked: async (id) => {
      if (id !== pinned.host.deviceId || !matches(readStoredWebRuntimeEnvironment())) {
        return false
      }
      pairing = null
      forgetPairing()
      return true
    }
  }
}
