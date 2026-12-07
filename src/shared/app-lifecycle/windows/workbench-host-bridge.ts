import type { PublicKnownRuntimeEnvironment } from '../../remote-runtime/host-catalog/runtime-environments'

/** Only public connection details for the window's temporary key cross the preload. */
export type WorkbenchHostConnection = {
  name: string
  endpoint: string
  hostPublicKeyB64: string
  deviceId: string
  devicePublicKeyB64: string
}

export type WorkbenchCatalogBridge = {
  list: () => Promise<PublicKnownRuntimeEnvironment[]>
  connect: (
    environmentId: string,
    pairingRevision: number,
    replaceDeviceId?: string
  ) => Promise<WorkbenchHostConnection>
  signAuth: (
    environmentId: string,
    pairingRevision: number,
    transcriptHash: Uint8Array
  ) => Promise<Uint8Array>
  onRetired: (callback: (environmentId: string) => void) => () => void
  onCatalogChanged: (callback: () => void) => () => void
}

export const WORKBENCH_CATALOG_LIST = 'workbenchCatalog:list'
export const WORKBENCH_CATALOG_CONNECT = 'workbenchCatalog:connect'
export const WORKBENCH_CATALOG_SIGN_AUTH = 'workbenchCatalog:signAuth'
export const WORKBENCH_CATALOG_RETIRED = 'workbenchCatalog:retired'
