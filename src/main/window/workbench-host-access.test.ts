import { expect, it } from 'vitest'
import { createEnvironmentFromPairingOffer } from '../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  markRuntimeEnvironmentManuallyDisconnected,
  clearRuntimeEnvironmentManualDisconnect
} from '../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import { WorkbenchHostAccess } from './workbench-paired-window-access'

function savedHost(id: string) {
  return createEnvironmentFromPairingOffer({
    id,
    name: id,
    now: 1,
    offer: {
      v: 2,
      endpoint: 'ws://127.0.0.1:12345',
      publicKeyB64: Buffer.alloc(32, 1).toString('base64'),
      deviceToken: 'test-token'
    }
  })
}

it('shares one registration per window and host, and fences a late key across disconnect and reconnect', async () => {
  const a = savedHost('a')
  const b = savedHost('b')
  const registeringA = Promise.withResolvers<void>()
  const deliverA = Promise.withResolvers<void>()
  const retired: string[] = []
  const released: string[] = []
  let sequence = 0
  const access = new WorkbenchHostAccess({
    read: async (id, revision) => {
      const row = [a, b].find((host) => host.id === id && host.pairingRevision === revision)
      if (!row) {
        throw new Error('No matching host')
      }
      return row
    },
    register: async (environment) => {
      const deviceId = `window-key-${++sequence}`
      if (environment.id === a.id) {
        registeringA.resolve()
        await deliverA.promise
      }
      return {
        details: {
          name: environment.name,
          endpoint: environment.endpoints[0]!.endpoint,
          hostPublicKeyB64: '',
          devicePublicKeyB64: '',
          deviceId
        },
        signAuth: (hash: Uint8Array) => hash.slice(),
        dispose: () => {
          released.push(deviceId)
        }
      }
    },
    closeConnections: (id, pairingRetired) => {
      if (pairingRetired) {
        retired.push(id)
      }
    }
  })
  const currentDocument = () => {}
  const first = access.connect(a.id, 1, currentDocument)
  await registeringA.promise
  const second = access.connect(a.id, 1, currentDocument)
  const kept = await access.connect(b.id, 1, currentDocument)
  expect(kept.deviceId).toBe('window-key-2')
  markRuntimeEnvironmentManuallyDisconnected(a.id)
  try {
    access.retireIfDisconnected(a.id)
    clearRuntimeEnvironmentManualDisconnect(a.id)
    deliverA.resolve()
    await expect(first).rejects.toThrow('The selected server pairing was retired.')
    await expect(second).rejects.toThrow('The selected server pairing was retired.')
    expect(retired).toEqual(['a'])
    expect(released).toEqual(['window-key-1'])
    expect((await access.connect(b.id, 1, currentDocument)).deviceId).toBe('window-key-2')
    const replacement = await access.connect(a.id, 1, currentDocument)
    expect(replacement.deviceId).toBe('window-key-3')
    a.pairingRevision = 2
    await access.reconcile(async () => [a, b])
    await expect(access.signAuth(a.id, 1, new Uint8Array(32), currentDocument)).rejects.toThrow(
      'No window key for this pairing.'
    )
    await expect(
      access.signAuth(b.id, 1, new Uint8Array(32), currentDocument)
    ).resolves.toHaveLength(32)
    expect(released).toEqual(['window-key-1', 'window-key-3'])
    const refreshed = await Promise.all([
      access.connect(b.id, 1, currentDocument, kept.deviceId),
      access.connect(b.id, 1, currentDocument, kept.deviceId)
    ])
    expect(refreshed.map((host) => host.deviceId)).toEqual(['window-key-4', 'window-key-4'])
    expect((await access.connect(b.id, 1, currentDocument, kept.deviceId)).deviceId).toBe(
      'window-key-4'
    )
    expect(retired).toEqual(['a', 'a'])
  } finally {
    clearRuntimeEnvironmentManualDisconnect(a.id)
    access.close()
  }
  await expect(access.connect(b.id, 1, currentDocument)).rejects.toThrow(
    'The selected server pairing was retired.'
  )
  expect(released).toEqual(['window-key-1', 'window-key-3', 'window-key-2', 'window-key-4'])
})
