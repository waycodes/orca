import type {
  WorkbenchWindowSelection,
  WorkbenchWindowWorkspace
} from '../../../../../shared/app-lifecycle/windows/workbench-window-selection'
import { getActiveSidebarWorkspaceId } from '../../../../../shared/workspace/identity/workspace-scope'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import {
  runtimeTargetForWorkspaceOwner,
  type WorkspaceOwnerRef
} from '@/lib/workspace/ownership/resolve-owner'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type { AppState } from '../../types'
import { selectKnownWorktreeById } from './known-worktree-selection'

function selectedWorkspaceRef(state: AppState): WorkspaceOwnerRef | undefined {
  const workspaceId = getActiveSidebarWorkspaceId(state.activeWorkspaceKey, state.activeWorktreeId)
  if (!workspaceId) {
    return undefined
  }
  // Local catalog rows can arrive before a restored workspace's paired host publishes its copy.
  const hostId =
    state.activeWorkspaceExecutionHostId ??
    state.restoredRuntimeHostIdByWorkspaceSessionKey[workspaceId]
  return { workspaceId, hostId }
}

function getWorkbenchWindowWorkspace(
  state: AppState,
  ref: WorkspaceOwnerRef | undefined
): WorkbenchWindowWorkspace | undefined {
  const row = ref && selectKnownWorktreeById(state, ref.workspaceId, ref.hostId)
  return row ? { worktreeId: row.id, repoId: row.repoId } : undefined
}

export function getWorkbenchWindowSelection(
  state: AppState
): Partial<WorkbenchWindowSelection> | undefined {
  if (!state.workspaceSessionReady) {
    return undefined
  }
  const ref = selectedWorkspaceRef(state)
  if (isPairedWebClientWindow()) {
    return { initialWorkspace: getWorkbenchWindowWorkspace(state, ref) }
  }
  if (!ref) {
    return state.hydrationSucceeded ? { environmentId: null } : undefined
  }
  const target = runtimeTargetForWorkspaceOwner(state, ref)
  if (!target) {
    return undefined
  }
  return {
    environmentId: runtimeTargetEnvironmentId(target),
    initialWorkspace: getWorkbenchWindowWorkspace(state, ref)
  }
}
