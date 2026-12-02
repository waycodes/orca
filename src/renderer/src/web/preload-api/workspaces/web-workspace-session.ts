import { getDefaultWorkspaceSession } from '../../../../../shared/orca-profiles/constants'
import type { WorkspaceSessionState } from '../../../../../shared/workspace-session/workspace-session-state-types'
import { ownedEditorFileId } from '../../../../../shared/workspace-session/workspace-session-pane-ownership'
import { isNativeWebWindow } from '../../web-native-window-navigation'

// Unlike hosted tabs, selecting an editor file does not send a session.tabs.activate request.
function selectedEditorFiles(session: WorkspaceSessionState) {
  const openFilesByWorktree: NonNullable<WorkspaceSessionState['openFilesByWorktree']> = {}
  const activeFileIdByWorktree: Record<string, string> = {}
  const activeTabTypeByWorktree: Record<string, 'editor'> = {}
  for (const [worktreeId, fileId] of Object.entries(session.activeFileIdByWorktree ?? {})) {
    if (!fileId || session.activeTabTypeByWorktree?.[worktreeId] !== 'editor') {
      continue
    }
    const selected = session.openFilesByWorktree?.[worktreeId]?.find(
      (file) =>
        file.filePath === fileId ||
        ownedEditorFileId(file.filePath, worktreeId, file.runtimeEnvironmentId) === fileId
    )
    if (selected) {
      openFilesByWorktree[worktreeId] = [selected]
      activeFileIdByWorktree[worktreeId] = fileId
      activeTabTypeByWorktree[worktreeId] = 'editor'
    }
  }
  return { openFilesByWorktree, activeFileIdByWorktree, activeTabTypeByWorktree }
}

export function sanitizeWebRuntimeWorkspaceSession(
  session: WorkspaceSessionState
): WorkspaceSessionState {
  const defaults = getDefaultWorkspaceSession()
  return {
    ...defaults,
    // Host supplies live tabs; browser-persisted handles replay stale selectors after re-pair or host restart.
    activeRepoId: session.activeRepoId ?? null,
    activeWorktreeId: session.activeWorktreeId ?? null,
    activeWorkspaceExecutionHostId: session.activeWorkspaceExecutionHostId,
    ...(isNativeWebWindow() ? selectedEditorFiles(session) : {}),
    browserUrlHistory: session.browserUrlHistory ?? defaults.browserUrlHistory,
    lastVisitedAtByWorktreeId: session.lastVisitedAtByWorktreeId
  }
}
