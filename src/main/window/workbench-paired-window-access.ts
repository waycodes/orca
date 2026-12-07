import type { KnownRuntimeEnvironment } from '../../shared/remote-runtime/host-catalog/runtime-environments'
import { getRuntimeEnvironmentCapabilityIncarnation } from '../ipc/runtime-environments/connections/runtime-environment-capability-evidence'
import {
  isRuntimeEnvironmentManuallyDisconnected,
  runtimeEnvironmentManualDisconnectCount
} from '../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import type { registerWorkbenchWindowKey } from './workbench-paired-host'

type WindowKey = Awaited<ReturnType<typeof registerWorkbenchWindowKey>>
type PairingFence = { revision: number; incarnation: number; disconnects: number }
type WindowHost = PairingFence & {
  controller: AbortController
  registration: Promise<WindowKey>
  deviceId?: string
}

/** Window-owned keys, including registrations still in flight when a pairing is retired. */
export class WorkbenchHostAccess {
  private readonly hosts = new Map<string, WindowHost>()
  private closed = false

  constructor(
    private readonly services: {
      read: (id: string, revision: number) => Promise<KnownRuntimeEnvironment>
      register: (environment: KnownRuntimeEnvironment, signal: AbortSignal) => Promise<WindowKey>
      closeConnections: (id: string, pairingRetired: boolean) => void
    }
  ) {}

  private current(id: string, fence: PairingFence): boolean {
    return (
      !this.closed &&
      !isRuntimeEnvironmentManuallyDisconnected(id) &&
      fence.incarnation === getRuntimeEnvironmentCapabilityIncarnation(id) &&
      fence.disconnects === runtimeEnvironmentManualDisconnectCount(id)
    )
  }

  private assertCurrent(id: string, fence: PairingFence): void {
    if (!this.current(id, fence)) {
      throw new Error('The selected server pairing was retired.')
    }
  }

  async connect(
    id: string,
    revision: number,
    assertDocument: () => void,
    replaceDeviceId?: string
  ) {
    const fence = {
      revision,
      incarnation: getRuntimeEnvironmentCapabilityIncarnation(id),
      disconnects: runtimeEnvironmentManualDisconnectCount(id)
    }
    this.assertCurrent(id, fence)
    const previous = this.hosts.get(id)
    const environment = await this.services.read(id, revision)
    assertDocument()
    this.assertCurrent(id, fence)
    let host = this.hosts.get(id)
    const replacing =
      !!host &&
      host === previous &&
      host.revision === revision &&
      this.current(id, host) &&
      replaceDeviceId !== undefined &&
      host.deviceId === replaceDeviceId
    if (host?.revision !== revision || !this.current(id, host) || replacing) {
      // A delayed lookup cannot displace a newer registration or resurrect a retired one.
      if (host !== previous) {
        throw new Error('The selected server pairing changed.')
      }
      if (host) {
        this.release(id, host)
        this.services.closeConnections(id, !replacing)
      }
      const controller = new AbortController()
      host = { ...fence, controller, registration: this.register(environment, fence, controller) }
      this.hosts.set(id, host)
    }
    const key = await host.registration.catch((error) => {
      if (this.hosts.get(id) === host) {
        this.hosts.delete(id)
      }
      throw error
    })
    this.assertCurrent(id, host)
    host.controller.signal.throwIfAborted()
    assertDocument()
    host.deviceId = key.details.deviceId
    return key.details
  }

  private async register(
    environment: KnownRuntimeEnvironment,
    fence: PairingFence,
    controller: AbortController
  ) {
    const key = await this.services.register(environment, controller.signal)
    try {
      await this.services.read(environment.id, fence.revision)
      this.assertCurrent(environment.id, fence)
      controller.signal.throwIfAborted()
      return key
    } catch (error) {
      key.dispose()
      throw error
    }
  }

  async signAuth(id: string, revision: number, hash: Uint8Array, assertDocument: () => void) {
    const host = this.hosts.get(id)
    if (!host || host.revision !== revision) {
      throw new Error('No window key for this pairing.')
    }
    const key = await host.registration
    try {
      await this.services.read(id, revision)
    } catch (error) {
      if (this.hosts.get(id) === host) {
        this.retire(id)
      }
      throw error
    }
    assertDocument()
    this.assertCurrent(id, host)
    host.controller.signal.throwIfAborted()
    return key.signAuth(hash)
  }

  private release(id: string, host: WindowHost): void {
    this.hosts.delete(id)
    host.controller.abort()
    // Even a retirement between registration resolving and its caller resuming releases the key.
    void host.registration.then(
      (key) => key.dispose(),
      () => {}
    )
  }

  retire(id: string): void {
    const host = this.hosts.get(id)
    if (host) {
      this.release(id, host)
      if (!this.closed) {
        this.services.closeConnections(id, true)
      }
    }
  }

  retireIfDisconnected(id: string): void {
    const host = this.hosts.get(id)
    if (host && !this.current(id, host)) {
      this.retire(id)
    }
  }

  async reconcile(
    list: () => Promise<{ id: string; pairingRevision?: number; createdAt: number }[]>
  ): Promise<void> {
    if (!this.hosts.size) {
      return
    }
    const captured = [...this.hosts]
    const revisions = new Map(
      (await list()).map((row) => [row.id, row.pairingRevision ?? row.createdAt])
    )
    for (const [id, host] of captured) {
      if (this.hosts.get(id) === host && revisions.get(id) !== host.revision) {
        this.retire(id)
      }
    }
  }

  close(): void {
    this.closed = true
    for (const id of this.hosts.keys()) {
      this.retire(id)
    }
  }
}
