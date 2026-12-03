import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { PersistedUIState } from '../../../../../shared/orca-profiles/persisted-ui-state-types'
import { getDefaultWorkspaceSession } from '../../../../../shared/orca-profiles/constants'
import {
  normalizeWorkspaceSessionKeyToWorkspaceId,
  parseWorkspaceKey
} from '../../../../../shared/workspace/identity/workspace-scope'
import { composeWorktreeHostIdentity } from '../../../../../shared/worktree/host-qualified-identity'
import { splitWorktreeId } from '../../../../../shared/worktree/id'
import { SESSION_STORAGE_KEY, UI_STORAGE_KEY, readJson, writeJson } from '../web-storage'
import { sessionStorageKeyForHost } from './web-workspace-session-api'
import { sanitizeWebRuntimeWorkspaceSession } from './web-workspace-session'

const IMPORTED_KEY = 'orca.web.nativeWindow.initialWorkspaceImported.v1'

/** Seed only this window's initial selection. Its later navigation and reloads own these fields. */
export function importNativeWindowWorkspace(environmentId: string): void {
  const query = new URLSearchParams(window.location.search)
  const selected = query.get('worktreeId')
  if (!selected || window.localStorage.getItem(IMPORTED_KEY)) {
    return
  }
  const worktreeId = normalizeWorkspaceSessionKeyToWorkspaceId(selected)
  const repoId =
    parseWorkspaceKey(worktreeId)?.type === 'folder'
      ? null
      : query.get('repoId') || splitWorktreeId(worktreeId)?.repoId || null
  // Even SSH workspaces are reached through the server this window paired with.
  const hostId = toRuntimeExecutionHostId(environmentId)
  writeJson(UI_STORAGE_KEY, {
    ...readJson<Partial<PersistedUIState>>(UI_STORAGE_KEY, {}),
    lastActiveWorktreeId: worktreeId,
    lastActiveRepoId: repoId
  })
  writeJson(SESSION_STORAGE_KEY, {
    ...sanitizeWebRuntimeWorkspaceSession(
      readJson(SESSION_STORAGE_KEY, getDefaultWorkspaceSession())
    ),
    activeWorktreeId: worktreeId,
    activeRepoId: repoId,
    activeWorkspaceExecutionHostId: hostId
  })
  // Startup uses the visit's host partition to restore a selected checkout before its catalog loads.
  const hostKey = sessionStorageKeyForHost(hostId)
  const hostSession = sanitizeWebRuntimeWorkspaceSession(
    readJson(hostKey, getDefaultWorkspaceSession())
  )
  writeJson(hostKey, {
    ...hostSession,
    lastVisitedAtByWorktreeId: {
      ...hostSession.lastVisitedAtByWorktreeId,
      [composeWorktreeHostIdentity(hostId, worktreeId)]: Date.now()
    }
  })
  window.localStorage.setItem(IMPORTED_KEY, '1')
}
