import type { WorkbenchHostConnection } from '../../../../shared/app-lifecycle/windows/workbench-host-bridge'
import { encodeDeviceProofMessage } from '../../../../shared/remote-runtime/pairing/device-key-proof'
import type { WebRuntimeCredentialSource } from '../runtime/security/web-runtime-credential-source'

export function createWorkbenchHostCredential(
  host: WorkbenchHostConnection,
  owner: {
    isCurrent: () => boolean
    signAuth: (hash: Uint8Array) => Promise<Uint8Array>
    revoke: () => void
  }
): WebRuntimeCredentialSource {
  const assertCurrent = (): void => {
    if (!owner.isCurrent()) {
      throw new Error('The workbench window pairing changed.')
    }
  }
  const key = {
    publicKeyB64: host.devicePublicKeyB64,
    sign: async (message: Uint8Array) => {
      assertCurrent()
      const hash = message.slice(-32)
      const proof = encodeDeviceProofMessage('auth', hash)
      if (message.length !== proof.length || !proof.every((byte, i) => byte === message[i])) {
        throw new Error('The workbench window can only sign a connection authentication proof.')
      }
      const signature = await owner.signAuth(hash)
      assertCurrent()
      return signature
    }
  }
  return {
    nextPlan: () => {
      assertCurrent()
      return { kind: 'device-key', deviceId: host.deviceId, key }
    },
    migrated: async () => {},
    migrationUnavailable: () => {},
    deviceRevoked: async (id) => {
      if (id !== host.deviceId || !owner.isCurrent()) {
        return false
      }
      owner.revoke()
      return true
    }
  }
}
