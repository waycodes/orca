import { getPairedWebClientEnvironmentId } from '@/app-shell/platform/paired-web-client-host'
import { useAppStore } from '@/store'
import { isRuntimeOwnedSshTargetId } from '../../../../shared/execution-host/execution-host'
import {
  getOrcadSshDeployment,
  isEphemeralVmRuntimeEnvironment
} from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  RECIPE_VM_OPEN_HOLD_MS,
  RECIPE_VM_WAKE_METHOD
} from '../../../../shared/remote-runtime/recipe-vm-wake'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import {
  refreshRuntimeEnvironmentCatalogWithResult,
  runtimeEnvironmentPairingChangedError
} from '../rpc/environment-revisions/runtime-environment-pairing-refresh'
import { resolveContinuedRuntimeEnvironmentRevision } from '../rpc/environment-revisions/runtime-environment-revision'

/** Only a user opening this VM asks its desktop owner to wake it before dialing its server. */
export async function prepareWorkbenchRecipeVmOpen(
  environmentId: string,
  pairingRevision: number | undefined
): Promise<number | undefined> {
  const state = useAppStore.getState()
  const desktop = getPairedWebClientEnvironmentId(state)
  if (desktop === environmentId) {
    return pairingRevision
  }
  const environment = state.runtimeEnvironments.find((row) => row.id === environmentId)
  if (!environment) {
    throw runtimeEnvironmentPairingChangedError()
  }
  const revision = environment.pairingRevision ?? environment.createdAt
  if (pairingRevision !== undefined && revision !== pairingRevision) {
    throw runtimeEnvironmentPairingChangedError()
  }
  if (
    !isEphemeralVmRuntimeEnvironment(environment) &&
    !isRuntimeOwnedSshTargetId(getOrcadSshDeployment(environment)?.sshTargetId)
  ) {
    return revision
  }
  if (!desktop) {
    throw new Error('The desktop that owns this VM is unavailable.')
  }
  const result = await callRuntimeRpc<{ opening: string }>(
    { kind: 'environment', environmentId: desktop },
    RECIPE_VM_WAKE_METHOD,
    { environment: environmentId },
    { timeoutMs: RECIPE_VM_OPEN_HOLD_MS + 30_000 }
  )
  if (result?.opening !== 'up') {
    throw new Error('The workspace VM did not wake.')
  }
  // Resuming may rotate this pairing; never continue the open on a replacement machine.
  const registrations = await refreshRuntimeEnvironmentCatalogWithResult()
  const refreshedRevision = registrations?.get(environmentId)?.revision
  if (
    refreshedRevision === undefined ||
    refreshedRevision !== resolveContinuedRuntimeEnvironmentRevision(environmentId, revision)
  ) {
    throw runtimeEnvironmentPairingChangedError()
  }
  return refreshedRevision
}
