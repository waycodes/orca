import type { PersistedUIState } from '../../../shared/orca-profiles/persisted-ui-state-types'

export function isNativeWebWindow(): boolean {
  return (
    typeof window !== 'undefined' &&
    (Boolean(window.orcaWorkbenchCatalog) ||
      new URLSearchParams(window.location?.search).get('nativeWindow') === '1')
  )
}

const WINDOW_NAVIGATION_FIELDS = [
  'activeView',
  'lastActiveRepoId',
  'lastActiveWorktreeId',
  'sidebarWidth',
  'rightSidebarWidth',
  'sidebarBotsHeight',
  'sidebarProjectsFirst',
  'rightSidebarOpen',
  'rightSidebarTab',
  'rightSidebarExplorerView',
  'explorerDisplayRootByWorktree',
  'showDotfilesByWorktree',
  'collapsedGroups',
  'groupBy',
  'sortBy',
  'projectOrderBy',
  'workspaceHostScope',
  'visibleWorkspaceHostIds',
  'filterRepoIds',
  'hideSleepingWorkspaces',
  'hideDefaultBranchWorkspace',
  'hideAutomationGeneratedWorkspaces',
  'hideCliCreatedWorkspaces',
  'hideDetachedHeadWorkspaces',
  'alwaysShowDefaultBranchWorkspace',
  'gitGraphFiltersByWorktree',
  'taskResumeState'
] as const satisfies readonly (keyof PersistedUIState)[]

// ui.get and ui.set share one host profile. A native window keeps its navigation in its partition.
export function omitNativeWindowNavigation(
  state: Partial<PersistedUIState>
): Partial<PersistedUIState> {
  if (!isNativeWebWindow()) {
    return state
  }
  const shared = { ...state }
  for (const key of WINDOW_NAVIGATION_FIELDS) {
    delete shared[key]
  }
  return shared
}
