// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { createHostTwinFixture } from '@/store/workspaces/host-isolation/host-twin.test-fixture'
import { selectFileListWorktree } from '@/store/workspaces/selection/known-worktree-selection'
import { getEditorFileOperationContext } from '@/lib/editor/file-operations/editor-file-operation-owner'
import { resolveTerminalWorktreeRoute } from '../ownership/terminal-worktree-route'
import { activateAndRevealWorktreeWithOutcome } from './worktree-activation'
import { resolveRuntimeFilePath } from '@/web/preload-api/workspaces/web-runtime-worktree-catalog'
import { writeStoredRuntimeEnvironment } from '@/web/testing/web-preload-api-test-harness'
import { webRuntimeState } from '@/web/runtime/client/web-runtime-session'
import { setWorkbenchLocalEnvironmentId } from '@/app-shell/platform/paired-web-client-host'

afterEach(() => {
  vi.unstubAllGlobals()
  delete window.orcaWorkbenchCatalog
  setWorkbenchLocalEnvironmentId(null)
  webRuntimeState.activeEnvironment = null
  webRuntimeState.cachedDetectedWorktrees = null
  localStorage.clear()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('keeps a re-open, editor operation and terminal on the selected Git twin and refuses an unqualified twin', () => {
  const { store, workspaceKey, remote } = createHostTwinFixture('local+runtime')
  Object.defineProperty(window, 'orcaWorkbenchCatalog', { configurable: true, value: {} })
  vi.stubGlobal('__ORCA_WEB_CLIENT__', true)
  setWorkbenchLocalEnvironmentId('primary-pairing')
  useAppStore.setState({
    repos: store.getState().repos,
    worktreesByRepo: store.getState().worktreesByRepo,
    activeWorktreeId: workspaceKey,
    activeWorkspaceExecutionHostId: remote.hostId
  })
  const reveal = () =>
    activateAndRevealWorktreeWithOutcome(workspaceKey, {
      notifyHostRuntime: false,
      providesInitialSurface: true,
      clearSidebarFilters: false,
      revealInSidebar: false
    })
  expect(reveal()).toHaveProperty('opened')
  const state = useAppStore.getState()
  expect(selectFileListWorktree(state, workspaceKey)?.hostId).toBe('runtime:env-b')
  expect(
    getEditorFileOperationContext(state, { worktreeId: workspaceKey }, '/work/twin').target
  ).toEqual({ kind: 'environment', environmentId: 'env-b' })
  expect(resolveTerminalWorktreeRoute(state, workspaceKey)).toEqual({
    runtimeEnvironmentId: 'env-b'
  })
  useAppStore.setState({ activeWorkspaceExecutionHostId: null })
  expect(reveal()).toHaveProperty('refused')
  expect(selectFileListWorktree(useAppStore.getState(), workspaceKey)).toBeNull()
  expect(resolveTerminalWorktreeRoute(useAppStore.getState(), workspaceKey)).toBeNull()
})

it('never resolves an ownerless file path against the primary pairing in a catalog window', async () => {
  const { store, projectId } = createHostTwinFixture('local+runtime')
  writeStoredRuntimeEnvironment(localStorage, 'primary-pairing')
  webRuntimeState.cachedDetectedWorktrees = {
    loadedAt: Date.now(),
    worktrees: store.getState().worktreesByRepo[projectId]
  }
  const primaryPath = '/work/twin/readme.md'
  Object.defineProperty(window, 'orcaWorkbenchCatalog', {
    configurable: true,
    value: { list: async () => [] }
  })
  await expect(resolveRuntimeFilePath(primaryPath)).resolves.toMatchObject({
    relativePath: 'readme.md'
  })
  Object.defineProperty(window, 'orcaWorkbenchCatalog', {
    configurable: true,
    value: { list: async () => [{ id: 'env-b' }] }
  })
  await expect(resolveRuntimeFilePath(primaryPath)).rejects.toThrow('workspace host is required')
})
