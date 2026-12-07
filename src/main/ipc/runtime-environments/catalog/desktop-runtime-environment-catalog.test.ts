import '../../../../shared/remote-runtime/host-store/environment-store-worker-test-fixture'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { removeTempDirs } from '../../../../shared/testing/remove-temp-dirs.test-support'
import { getEnvironmentStorePath } from '../../../../shared/remote-runtime/host-store/runtime-environment-store-records'
import {
  listDesktopRuntimeEnvironments,
  readDesktopRuntimeEnvironment
} from './desktop-runtime-environment-catalog'

it('lists a legacy saved pairing without its credential and admits only its exact ID and revision', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-workbench-catalog-'))
  const row = {
    id: 'saved-a',
    name: 'My Server',
    createdAt: 10,
    updatedAt: 20,
    lastUsedAt: null,
    runtimeId: null,
    preferredEndpointId: 'ws',
    endpoints: [
      {
        id: 'ws',
        kind: 'websocket',
        label: 'WebSocket',
        endpoint: 'ws://127.0.0.1:12345',
        deviceToken: 'private-test-token',
        publicKeyB64: Buffer.alloc(32, 1).toString('base64')
      }
    ]
  }
  try {
    writeFileSync(
      getEnvironmentStorePath(root),
      JSON.stringify({ version: 1, environments: [row] })
    )
    const rows = await listDesktopRuntimeEnvironments(root)
    expect(rows.map((item) => item.id)).toEqual(['saved-a'])
    expect(rows[0]!.endpoints).toEqual([
      { id: 'ws', kind: 'websocket', label: 'WebSocket', endpoint: 'ws://127.0.0.1:12345' }
    ])
    await expect(readDesktopRuntimeEnvironment(root, 'saved-a', 10)).resolves.toMatchObject({
      id: 'saved-a'
    })
    await expect(readDesktopRuntimeEnvironment(root, 'My Server', 10)).rejects.toThrow()
    await expect(readDesktopRuntimeEnvironment(root, 'saved-a', 20)).rejects.toThrow()
  } finally {
    await removeTempDirs([root])
  }
})
