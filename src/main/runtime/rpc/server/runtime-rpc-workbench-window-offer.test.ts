import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { parsePairingCode } from '../../../../shared/remote-runtime/pairing/pairing'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrcaRuntimeRpcServer } from './runtime-rpc'

it('retiring windows, including after a crash, preserves other windows and user pairing links', async () => {
  const userDataPath = mkdtempSync(join(tmpdir(), 'orca-workbench-windows-'))
  const server = new OrcaRuntimeRpcServer({
    runtime: new OrcaRuntimeService(),
    userDataPath,
    enableWebSocket: true,
    wsPort: 0
  })
  try {
    await server.start()
    const tokenOf = (offer: ReturnType<typeof server.createPairingOffer>) => {
      if (!offer.available) {
        throw new Error(offer.guidance)
      }
      return { id: offer.deviceId, token: parsePairingCode(offer.pairingUrl)!.deviceToken }
    }
    const first = tokenOf(server.createWorkbenchWindowOffer())
    const second = tokenOf(server.createWorkbenchWindowOffer())
    const owner = tokenOf(
      server.createPairingOffer({ name: 'User link', scope: 'runtime', reach: 'this-computer' })
    )
    expect(server.getBoundWebSocketHost()).toBe('127.0.0.1')
    expect(server.revokeRuntimeAccess(first.id)).toBe(true)
    expect(server.getDeviceRegistry()!.validateToken(first.token)).toBeNull()
    expect(server.getDeviceRegistry()!.validateToken(second.token)?.deviceId).toBe(second.id)
    expect(server.getDeviceRegistry()!.validateToken(owner.token)?.deviceId).toBe(owner.id)

    await server.stop()
    await server.start()
    expect(server.getDeviceRegistry()!.validateToken(second.token)).toBeNull()
    expect(server.getDeviceRegistry()!.validateToken(owner.token)?.deviceId).toBe(owner.id)
  } finally {
    await server.stop()
    rmSync(userDataPath, { recursive: true, force: true })
  }
})
