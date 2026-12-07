import { waitForPromiseWithSignal } from '../../../../../shared/concurrency/abort-signal-reason'
import type { WorkbenchCatalogBridge } from '../../../../../shared/app-lifecycle/windows/workbench-host-bridge'
import type { PublicKnownRuntimeEnvironment } from '../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { RuntimeHostStatusResponse } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { pairedRuntimeConnectionFromOffer } from '../../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { RuntimeConnectionChangedBeforeSendError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { createWorkbenchHostCredential } from '../../pairing/web-workbench-host'
import { MIGRATED_DEVICE_TOKEN_PREFIX } from '../security/web-runtime-credential-source'
import { WebRuntimeClient } from './web-runtime-client'
import { publishWebRuntimeStatus, readTransientWebRuntimeStatus } from './web-runtime-session'

/** One immutable transport identity for a saved desktop pairing in this window. */
export class WebWorkbenchRuntimeHost {
  readonly revision: number
  revokedDeviceId?: string
  private readonly lifetime = new AbortController()
  private registration?: ReturnType<WorkbenchCatalogBridge['connect']>
  private primary?: WebRuntimeClient
  private readonly transient = new Set<WebRuntimeClient>()

  constructor(
    public environment: PublicKnownRuntimeEnvironment,
    private readonly bridge: WorkbenchCatalogBridge,
    private readonly replaceDeviceId?: string
  ) {
    this.revision = environment.pairingRevision ?? environment.createdAt
  }

  private isCurrent = (): boolean =>
    window.orcaWorkbenchCatalog === this.bridge && !this.lifetime.signal.aborted

  assertCurrent = (expectedRevision?: number): void => {
    if (this.revokedDeviceId) {
      throw new Error('This window’s server credential was revoked. Reconnect to the server.')
    }
    if (!this.isCurrent()) {
      // A retired connection may have already sent the operation. Don't classify it as unsent.
      throw new Error('Runtime environment pairing changed; refresh and try again')
    }
    if (expectedRevision !== undefined && this.revision !== expectedRevision) {
      throw new RuntimeConnectionChangedBeforeSendError(
        'Runtime environment pairing changed; refresh and try again'
      )
    }
  }

  retire(): void {
    this.lifetime.abort(new Error('Runtime environment pairing changed; refresh and try again'))
    this.primary?.close()
    this.primary = undefined
    for (const client of this.transient) {
      client.close()
    }
    this.transient.clear()
  }

  get snapshot() {
    return this.primary?.statusOwner?.read()
  }

  private async register() {
    this.assertCurrent()
    const id = this.environment.id
    this.registration ??= this.bridge
      .connect(id, this.revision, this.replaceDeviceId)
      .catch((error: unknown) => {
        this.registration = undefined
        if (this.replaceDeviceId) {
          this.revokedDeviceId = this.replaceDeviceId
          this.retire()
        }
        throw error
      })
    const host = await waitForPromiseWithSignal(this.registration, this.lifetime.signal)
    this.assertCurrent()
    const connection = pairedRuntimeConnectionFromOffer({
      endpoint: host.endpoint,
      publicKeyB64: host.hostPublicKeyB64,
      pairedDeviceId: host.deviceId,
      deviceToken: `${MIGRATED_DEVICE_TOKEN_PREFIX}${host.deviceId}`
    })
    const credential = createWorkbenchHostCredential(host, {
      isCurrent: this.isCurrent,
      signAuth: (hash) => this.bridge.signAuth(id, this.revision, hash),
      revoke: () => {
        this.revokedDeviceId = host.deviceId
        this.retire()
      }
    })
    return { connection, credential }
  }

  async client(): Promise<WebRuntimeClient> {
    this.assertCurrent()
    if (this.primary) {
      return this.primary
    }
    const { connection, credential } = await this.register()
    this.assertCurrent()
    return (this.primary ??= new WebRuntimeClient(connection, {
      credential,
      assertCurrent: this.assertCurrent,
      status: {
        environmentId: this.environment.id,
        pairingRevision: this.revision,
        publish: publishWebRuntimeStatus,
        // Main owns the saved host row. Verified runtime status travels in its own snapshot.
        verified: () => {}
      }
    }))
  }

  async observe(timeoutMs?: number, force?: true): Promise<RuntimeHostStatusResponse> {
    const { connection, credential } = await this.register()
    this.assertCurrent()
    if (this.primary?.statusOwner) {
      return this.primary.statusOwner.refresh({ timeoutMs, observeOnly: true, force })
    }
    const client = new WebRuntimeClient(connection, {
      credential,
      reconnect: false,
      assertCurrent: this.assertCurrent
    })
    this.transient.add(client)
    try {
      return await readTransientWebRuntimeStatus(client, timeoutMs)
    } finally {
      this.transient.delete(client)
      client.close()
    }
  }
}
