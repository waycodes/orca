/** Only the paired window's public connection details cross the preload. */
export type WorkbenchHostConnection = {
  name: string
  endpoint: string
  hostPublicKeyB64: string
  deviceId: string
  devicePublicKeyB64: string
}

export type WorkbenchHostBridge = {
  bootstrap: () => Promise<WorkbenchHostConnection>
  signAuth: (transcriptHash: Uint8Array) => Promise<Uint8Array>
}

export const WORKBENCH_HOST_BOOTSTRAP = 'workbenchHost:bootstrap'
export const WORKBENCH_HOST_SIGN_AUTH = 'workbenchHost:signAuth'
export const WORKBENCH_PAIRED_HOST_ARGUMENT = '--orca-workbench-paired-host'
