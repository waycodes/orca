import { hkdfSync } from 'node:crypto'
import nacl from 'tweetnacl'
import type { PairedRuntimeConnection } from '../../shared/remote-runtime/pairing/paired-runtime-connection'

const occupiedByPairing = new Map<string, Set<number>>()

/** Stock hosts limit key forks per pairing. Reuse a closed window's slot, never a live one's. */
export function takeWorkbenchWindowKey(
  connection: PairedRuntimeConnection,
  environmentId: string,
  installationId: string
) {
  const pairing = JSON.stringify([connection.hostPublicKeyB64, environmentId, installationId])
  const occupied = occupiedByPairing.get(pairing) ?? new Set<number>()
  let slot = 0
  while (occupied.has(slot)) {
    slot++
  }
  const seed = new Uint8Array(
    hkdfSync(
      'sha256',
      connection.credential.deviceToken,
      Buffer.from(connection.hostPublicKeyB64, 'base64'),
      JSON.stringify(['orca-workbench-window-key/v1', installationId, environmentId, slot]),
      nacl.sign.seedLength
    )
  )
  const key = nacl.sign.keyPair.fromSeed(seed)
  seed.fill(0)
  occupied.add(slot)
  occupiedByPairing.set(pairing, occupied)
  let released = false
  return {
    key,
    release: () => {
      if (released) {
        return
      }
      released = true
      key.secretKey.fill(0)
      occupied.delete(slot)
      if (occupied.size === 0) {
        occupiedByPairing.delete(pairing)
      }
    }
  }
}
