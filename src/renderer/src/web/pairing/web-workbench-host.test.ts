import nacl from 'tweetnacl'
import { expect, it } from 'vitest'
import { encodeDeviceProofMessage } from '../../../../shared/remote-runtime/pairing/device-key-proof'
import { createWorkbenchHostCredential } from './web-workbench-host'

it('only signs authentication proofs while the named window key is current', async () => {
  const device = nacl.sign.keyPair()
  let current = true
  const source = createWorkbenchHostCredential(
    {
      name: 'Remote',
      endpoint: 'wss://server.invalid',
      hostPublicKeyB64: 'unused',
      deviceId: 'window-device',
      devicePublicKeyB64: Buffer.from(device.publicKey).toString('base64')
    },
    {
      isCurrent: () => current,
      signAuth: async (hash) =>
        nacl.sign.detached(encodeDeviceProofMessage('auth', hash), device.secretKey),
      revoke: () => {
        current = false
      }
    }
  )
  const plan = await source.nextPlan(true)
  if (plan.kind !== 'device-key') {
    throw new Error('Expected keyed socket')
  }
  const hash = new Uint8Array(32).fill(1)
  const proof = encodeDeviceProofMessage('auth', hash)
  await expect(plan.key.sign(encodeDeviceProofMessage('register', hash))).rejects.toThrow()
  expect(await source.deviceRevoked('another-device')).toBe(false)
  expect(nacl.sign.detached.verify(proof, await plan.key.sign(proof), device.publicKey)).toBe(true)
  expect(await source.deviceRevoked('window-device')).toBe(true)
  await expect(plan.key.sign(proof)).rejects.toThrow()
  expect(() => source.nextPlan(false)).toThrow()
})
