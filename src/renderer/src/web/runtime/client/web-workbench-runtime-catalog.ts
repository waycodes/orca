import type { PublicKnownRuntimeEnvironment } from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { WorkbenchCatalogBridge } from '../../../../../shared/app-lifecycle/windows/workbench-host-bridge'
import { WebWorkbenchRuntimeHost } from './web-workbench-runtime-host'
import {
  manuallyDisconnectedEnvironmentIds,
  requireActiveEnvironmentOrNull
} from './web-runtime-session'

class WebWorkbenchRuntimeCatalog {
  private hosts = new Map<string, WebWorkbenchRuntimeHost>()
  private loaded = false
  private loading?: Promise<void>
  private readonly listeners = new Set<() => void>()
  private readonly stopChanged: () => void
  private readonly stopRetired: () => void

  constructor(readonly bridge: WorkbenchCatalogBridge) {
    this.stopChanged = bridge.onCatalogChanged(() => this.invalidate())
    this.stopRetired = bridge.onRetired((id) => {
      this.hosts.get(id)?.retire()
      this.hosts.delete(id)
      this.invalidate()
    })
  }

  onChanged = (callback: () => void): (() => void) => {
    this.listeners.add(callback)
    return () => this.listeners.delete(callback)
  }

  private invalidate(): void {
    this.loaded = false
    this.loading = undefined
    for (const callback of this.listeners) {
      callback()
    }
  }

  dispose(): void {
    this.stopChanged()
    this.stopRetired()
    this.loading = undefined
    for (const host of this.hosts.values()) {
      host.retire()
    }
    this.hosts.clear()
    this.listeners.clear()
  }

  private refresh(): Promise<void> {
    if (this.loading) {
      return this.loading
    }
    const read = this.bridge
      .list()
      .then(async (rows) => {
        if (window.orcaWorkbenchCatalog !== this.bridge) {
          throw new Error('Workbench catalog changed.')
        }
        // A retirement or catalog notification supersedes every read started before it.
        if (this.loading !== read) {
          if (!this.loaded) {
            await this.refresh()
          }
          return
        }
        const localId = requireActiveEnvironmentOrNull()?.id
        const next = new Map<string, WebWorkbenchRuntimeHost>()
        for (const row of rows) {
          if (row.id === localId || row.id === 'active' || next.has(row.id)) {
            throw new Error(`Ambiguous Orca runtime environment: ${row.id}`)
          }
          const host = this.hosts.get(row.id)
          if (host?.revision === (row.pairingRevision ?? row.createdAt)) {
            host.environment = row
            next.set(row.id, host)
          } else {
            next.set(row.id, new WebWorkbenchRuntimeHost(row, this.bridge))
          }
        }
        for (const [id, host] of this.hosts) {
          if (next.get(id) !== host) {
            host.retire()
            manuallyDisconnectedEnvironmentIds.delete(id)
          }
        }
        this.hosts = next
        this.loaded = true
      })
      .finally(() => {
        if (this.loading === read) {
          this.loading = undefined
        }
      })
    this.loading = read
    return read
  }

  async list(): Promise<PublicKnownRuntimeEnvironment[]> {
    await this.refresh()
    return Array.from(this.hosts.values(), (host) => structuredClone(host.environment))
  }

  async resolve(id: string, reconnectRevoked = false): Promise<WebWorkbenchRuntimeHost> {
    if (!this.loaded) {
      await this.refresh()
    }
    const host = this.hosts.get(id)
    if (!host) {
      throw new Error(`Unknown Orca runtime environment: ${id}`)
    }
    if (reconnectRevoked && host.revokedDeviceId) {
      const replacement = new WebWorkbenchRuntimeHost(
        host.environment,
        this.bridge,
        host.revokedDeviceId
      )
      this.hosts.set(id, replacement)
      return replacement
    }
    return host
  }

  snapshots() {
    return Array.from(this.hosts.values()).flatMap((host) => host.snapshot ?? [])
  }

  disconnect(host: WebWorkbenchRuntimeHost): void {
    if (host.revokedDeviceId) {
      return
    }
    host.assertCurrent()
    host.retire()
    this.hosts.set(host.environment.id, new WebWorkbenchRuntimeHost(host.environment, this.bridge))
  }
}

let catalog: WebWorkbenchRuntimeCatalog | undefined

export function getWebWorkbenchCatalog() {
  const bridge = window.orcaWorkbenchCatalog
  if (catalog?.bridge !== bridge) {
    catalog?.dispose()
    catalog = bridge ? new WebWorkbenchRuntimeCatalog(bridge) : undefined
  }
  return catalog
}

export function workbenchCatalogForSelector(selector: string) {
  const native = getWebWorkbenchCatalog()
  if (!native || selector === 'active' || selector === requireActiveEnvironmentOrNull()?.id) {
    return undefined
  }
  return native
}
