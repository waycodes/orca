import { expect, it } from 'vitest'
import { pairedRuntimeConnectionFromOffer } from '../../shared/remote-runtime/pairing/paired-runtime-connection'
import { takeWorkbenchWindowKey } from './workbench-window-key-slots'

it('keeps live window identities distinct and reuses an idle identity only for the same pairing', () => {
  const connection = pairedRuntimeConnectionFromOffer({
    endpoint: 'ws://127.0.0.1:12345',
    deviceToken: 'test-pairing',
    publicKeyB64: Buffer.alloc(32, 1).toString('base64')
  })
  const take = () => takeWorkbenchWindowKey(connection, 'host-a', 'installation')
  const a = take()
  const b = take()
  expect(a.key.publicKey).not.toEqual(b.key.publicKey)
  a.release()
  const c = take()
  expect(c.key.publicKey).toEqual(a.key.publicKey)
  a.release()
  const d = take()
  expect(d.key.publicKey).not.toEqual(c.key.publicKey)
  b.release()
  c.release()
  d.release()
  const repaired = takeWorkbenchWindowKey(
    { ...connection, credential: { kind: 'token', deviceToken: 'new-test-pairing' } },
    'host-a',
    'installation'
  )
  expect(repaired.key.publicKey).not.toEqual(a.key.publicKey)
  repaired.release()
})
