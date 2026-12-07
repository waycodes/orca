// @vitest-environment happy-dom
import nacl from 'tweetnacl'
import { afterEach, expect, it, vi } from 'vitest'
import type { WorkbenchHostConnection } from '../../../../../shared/app-lifecycle/windows/workbench-host-bridge'
import { encodeDeviceProofMessage } from '../../../../../shared/remote-runtime/pairing/device-key-proof'
import { DesktopMobileE2EEV2Session } from '../../../../../main/runtime/rpc/mobile/e2ee/mobile-e2ee-v2-desktop-session'
import {
  authenticateMobileE2EE,
  describeMobileE2EEAuthFailure
} from '../../../../../main/runtime/rpc/mobile/e2ee/mobile-e2ee-auth-validation'
import { createRuntimeEnvironmentsApi } from './web-runtime-environments-api'
import { webRuntimeState } from '../../runtime/client/web-runtime-session'
import { getWebWorkbenchCatalog } from '../../runtime/client/web-workbench-runtime-catalog'
import { writeStoredRuntimeEnvironment } from '../../testing/web-preload-api-test-harness'

function savedHost(id: string, pairingRevision: number) {
  const server = nacl.box.keyPair()
  const device = nacl.sign.keyPair()
  const endpoint = `wss://${id}.invalid`
  const details: WorkbenchHostConnection = {
    name: 'Same name',
    endpoint,
    hostPublicKeyB64: Buffer.from(server.publicKey).toString('base64'),
    deviceId: `device-${id}`,
    devicePublicKeyB64: Buffer.from(device.publicKey).toString('base64')
  }
  return {
    registered: true,
    server,
    device,
    details,
    row: {
      id,
      name: details.name,
      createdAt: 1,
      updatedAt: 1,
      lastUsedAt: null,
      runtimeId: null,
      pairingRevision,
      preferredEndpointId: 'ws',
      endpoints: [{ id: 'ws', kind: 'websocket' as const, label: 'ws', endpoint }]
    }
  }
}

// Use the real paired framing and proof verifier over an in-memory socket. No listener or network.
function installPeers(hosts: Map<string, ReturnType<typeof savedHost>>) {
  class MemorySocket {
    static OPEN = 1
    readyState = 1
    onopen?: () => void
    onmessage?: (event: { data: string }) => void
    private readonly host: ReturnType<typeof savedHost>
    private session?: DesktopMobileE2EEV2Session
    private authenticated = false

    constructor(url: string) {
      const host = hosts.get(new URL(url).hostname.split('.')[0])
      if (!host) {
        throw new Error(`Unexpected endpoint: ${url}`)
      }
      this.host = host
      queueMicrotask(() => this.onopen?.())
    }
    close(): void {
      this.readyState = 3
    }
    send(frame: string): void {
      let reply: string
      if (!this.session) {
        const session = DesktopMobileE2EEV2Session.create({
          hello: JSON.parse(frame),
          serverSecretKey: this.host.server.secretKey,
          expectedContext: { transport: 'direct' }
        })
        if (!session) {
          throw new Error('Expected keyed v2 connection')
        }
        this.session = session
        reply = JSON.stringify(session.ready)
      } else {
        const plaintext = this.session.openText(frame)
        if (!plaintext) {
          throw new Error('Invalid encrypted frame')
        }
        let result
        if (!this.authenticated) {
          const auth = authenticateMobileE2EE({
            plaintext,
            v2Session: this.session,
            resolveDevice: () => null,
            resolveDeviceKey: (id) =>
              this.host.registered && id === this.host.details.deviceId
                ? {
                    kind: 'found',
                    device: {},
                    devicePublicKeyB64: this.host.details.devicePublicKeyB64
                  }
                : { kind: 'unknown' }
          })
          this.authenticated = auth.ok
          result = auth.ok
            ? {
                type: 'e2ee_authenticated',
                v: 2,
                transcriptHashB64: this.session.transcriptHashB64
              }
            : describeMobileE2EEAuthFailure(auth).sealedError
        } else {
          const { id, method }: { id: string; method: string } = JSON.parse(plaintext)
          const runtimeId = `runtime-${this.host.row.id}`
          result = {
            id,
            ok: true,
            _meta: { runtimeId },
            result:
              method === 'status.get'
                ? { runtimeId }
                : method === 'repo.list'
                  ? { repos: [{ id: 'same-project', path: `/${this.host.row.id}/project` }] }
                  : { type: 'ready' }
          }
        }
        reply = this.session.sealText(JSON.stringify(result))
      }
      queueMicrotask(() => this.onmessage?.({ data: reply }))
    }
  }
  vi.stubGlobal('WebSocket', MemorySocket)
}

afterEach(() => {
  delete window.orcaWorkbenchCatalog
  getWebWorkbenchCatalog()
  webRuntimeState.activeEnvironment = null
  window.localStorage.clear()
  vi.unstubAllGlobals()
})

it('routes identical project IDs to independently authenticated hosts and fences retirement during registration', async () => {
  const alpha = savedHost('alpha', 11)
  const beta = savedHost('beta', 22)
  const hosts = new Map([
    ['alpha', alpha],
    ['beta', beta]
  ])
  installPeers(hosts)
  writeStoredRuntimeEnvironment(window.localStorage, 'web-local')
  const storedLocal = window.localStorage.getItem('orca.web.runtimeEnvironment.v1')
  let retired: (id: string) => void = () => {}
  let changed: () => void = () => {}
  const registering = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<WorkbenchHostConnection>()
  window.orcaWorkbenchCatalog = {
    list: async () => Array.from(hosts.values(), ({ row }) => row),
    connect: async (id, revision, replaceDeviceId) => {
      const host = hosts.get(id)
      if (!host || host.row.pairingRevision !== revision) {
        throw new Error('Unknown pairing')
      }
      if (id === 'alpha' && revision === 11) {
        registering.resolve()
        return pending.promise
      }
      if (replaceDeviceId === host.details.deviceId) {
        // Restart discarded the ephemeral registry. Re-registering may reuse the device ID.
        host.registered = true
      }
      return host.details
    },
    signAuth: async (id, revision, hash) => {
      const host = hosts.get(id)
      if (!host || host.row.pairingRevision !== revision) {
        throw new Error('Unknown pairing')
      }
      return nacl.sign.detached(encodeDeviceProofMessage('auth', hash), host.device.secretKey)
    },
    onRetired: (cb) => {
      retired = cb
      return () => {}
    },
    onCatalogChanged: (cb) => {
      changed = cb
      return () => {}
    }
  }
  const api = createRuntimeEnvironmentsApi()
  expect((await api.list()).map(({ id }) => id)).toEqual(['web-local', 'alpha', 'beta'])
  const copy = (selector: string, revision: number) =>
    api.call({
      selector,
      method: 'repo.list',
      expectedEnvironmentPairingRevision: revision,
      expectedEnvironmentRuntimeId: `runtime-${selector}`
    })
  const delayed = copy('alpha', 11)
  await registering.promise
  expect(await copy('beta', 22)).toMatchObject({
    ok: true,
    result: { repos: [{ id: 'same-project', path: '/beta/project' }] }
  })
  hosts.set('alpha', savedHost('alpha', 12))
  retired('alpha')
  changed()
  await expect(delayed).rejects.toThrow(/pairing changed/)
  pending.resolve(alpha.details)
  await expect(copy('alpha', 11)).rejects.toThrow(/pairing changed/)
  await expect(copy('Same name', 22)).rejects.toThrow(/Unknown/)
  expect(await copy('alpha', 12)).toMatchObject({
    ok: true,
    result: { repos: [{ id: 'same-project', path: '/alpha/project' }] }
  })
  const event = Promise.withResolvers<unknown>()
  const stream = await api.subscribe(
    {
      selector: 'beta',
      method: 'runtime.clientEvents.subscribe',
      expectedEnvironmentPairingRevision: 22,
      expectedEnvironmentRuntimeId: 'runtime-beta'
    },
    { onResponse: event.resolve }
  )
  expect(await event.promise).toMatchObject({
    ok: true,
    _meta: { runtimeId: 'runtime-beta' },
    result: { type: 'ready' }
  })
  stream.unsubscribe()
  beta.registered = false
  await expect(
    api.subscribe(
      { selector: 'beta', method: 'runtime.clientEvents.subscribe' },
      { onResponse: () => {} }
    )
  ).rejects.toThrow()
  await expect(copy('beta', 22)).rejects.toThrow(/revoked/)
  expect(await copy('alpha', 12)).toMatchObject({ ok: true, _meta: { runtimeId: 'runtime-alpha' } })
  expect(await api.connect({ selector: 'beta' })).toMatchObject({
    ok: true,
    _meta: { runtimeId: 'runtime-beta' }
  })
  expect(await api.getStatus({ selector: 'beta', observeOnly: true })).toMatchObject({
    ok: true,
    result: { runtimeId: 'runtime-beta' }
  })
  expect((await api.getStatusSnapshots()).map((row) => row.environmentId).sort()).toEqual([
    'alpha',
    'beta'
  ])
  const closed = Promise.withResolvers<void>()
  await api.subscribe(
    { selector: 'beta', method: 'runtime.clientEvents.subscribe' },
    { onResponse: () => {}, onClose: closed.resolve }
  )
  hosts.delete('beta')
  retired('beta')
  await closed.promise
  await expect(copy('beta', 22)).rejects.toThrow(/Unknown/)
  expect((await api.getStatusSnapshots()).map(({ environmentId }) => environmentId)).toEqual([
    'alpha'
  ])
  expect((await api.resolve({ selector: 'active' })).id).toBe('web-local')
  expect(window.localStorage.getItem('orca.web.runtimeEnvironment.v1')).toBe(storedLocal)
})
