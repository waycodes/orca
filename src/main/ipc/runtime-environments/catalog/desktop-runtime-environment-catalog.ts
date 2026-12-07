import {
  listEnvironments,
  resolveEnvironment
} from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { isGatedOffWslHost } from '../../../wsl/host-lifecycle/wsl-host-gate'
import { publicRuntimeEnvironmentWithHostKey } from './runtime-environment-host-key'

export async function listDesktopRuntimeEnvironments(userDataPath: string) {
  return (await listEnvironments(userDataPath))
    .filter((environment) => !isGatedOffWslHost(environment))
    .map(publicRuntimeEnvironmentWithHostKey)
}

export async function readDesktopRuntimeEnvironment(
  userDataPath: string,
  id: string,
  revision?: number
) {
  const environment = await resolveEnvironment(userDataPath, id)
  // The CLI also accepts display names. A workbench window may use only an exact, visible saved ID.
  if (
    environment.id !== id ||
    isGatedOffWslHost(environment) ||
    (revision !== undefined && revision !== (environment.pairingRevision ?? environment.createdAt))
  ) {
    throw new Error('The selected server pairing is unavailable.')
  }
  return environment
}
