// @vitest-environment happy-dom

import nacl from 'tweetnacl'
import { afterEach, expect, it } from 'vitest'
import { encodeDeviceProofMessage } from '../../../../shared/remote-runtime/pairing/device-key-proof'
import { webRuntimeCredentialFor } from '../runtime/client/web-runtime-credentials'
import { bootstrapWebWorkbenchHost } from './web-workbench-host'
import {
  clearStoredWebRuntimeEnvironment,
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment
} from './web-runtime-environment'

afterEach(() => {
  delete window.orcaWorkbenchHost
  clearStoredWebRuntimeEnvironment()
})

it('uses only the registered window key and retires captured signers on re-pair and revocation', async () => {
  const device = nacl.sign.keyPair()
  const host = {
    name: 'Remote',
    endpoint: 'wss://server.example',
    hostPublicKeyB64: Buffer.from(nacl.box.keyPair().publicKey).toString('base64'),
    deviceId: 'window-device',
    devicePublicKeyB64: Buffer.from(device.publicKey).toString('base64')
  }
  const bridge = {
    bootstrap: async () => host,
    signAuth: async (hash: Uint8Array) =>
      nacl.sign.detached(encodeDeviceProofMessage('auth', hash), device.secretKey)
  }
  window.orcaWorkbenchHost = bridge
  await bootstrapWebWorkbenchHost(bridge)
  const environment = readStoredWebRuntimeEnvironment()!
  const callbacks = {
    forgetStoredToken: () => {
      throw new Error('Unexpected migration')
    },
    forgetPairing: clearStoredWebRuntimeEnvironment
  }
  const source = webRuntimeCredentialFor(environment, callbacks)
  const plan = await source.nextPlan(true)
  expect(plan.kind).toBe('device-key')
  if (plan.kind !== 'device-key') {
    throw new Error('Expected keyed primary socket')
  }
  const hash = new Uint8Array(32).fill(1)
  const proof = encodeDeviceProofMessage('auth', hash)
  expect(nacl.sign.detached.verify(proof, await plan.key.sign(proof), device.publicKey)).toBe(true)
  await expect(plan.key.sign(encodeDeviceProofMessage('register', hash))).rejects.toThrow()
  source.migrationUnavailable()
  expect(await source.nextPlan(false)).toMatchObject({
    kind: 'device-key',
    deviceId: 'window-device'
  })
  for (const changed of [{ endpoint: 'wss://other.example' }, { publicKeyB64: 'other-key' }]) {
    const replaced = { ...environment, endpoints: [{ ...environment.endpoints[0], ...changed }] }
    expect(() => webRuntimeCredentialFor(replaced, callbacks)).toThrow()
    saveStoredWebRuntimeEnvironment(replaced)
    await expect(plan.key.sign(proof)).rejects.toThrow()
    saveStoredWebRuntimeEnvironment(environment)
  }
  await bootstrapWebWorkbenchHost(bridge)
  const reloaded = readStoredWebRuntimeEnvironment()!
  expect(reloaded.id).toBe(environment.id)
  await expect(plan.key.sign(proof)).rejects.toThrow()
  const renewed = webRuntimeCredentialFor(reloaded, callbacks)
  delete window.orcaWorkbenchHost
  expect(() => webRuntimeCredentialFor(reloaded, callbacks)).toThrow()
  window.orcaWorkbenchHost = bridge
  expect(await renewed.deviceRevoked('someone-else')).toBe(false)
  expect(await renewed.nextPlan(false)).toMatchObject({
    kind: 'device-key',
    deviceId: 'window-device'
  })
  expect(await renewed.deviceRevoked('window-device')).toBe(true)
  expect(readStoredWebRuntimeEnvironment()).toBeNull()
  expect(() => renewed.nextPlan(true)).toThrow()
})
