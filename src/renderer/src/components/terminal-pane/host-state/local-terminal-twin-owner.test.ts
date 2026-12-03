// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { createHostTwinFixture } from '@/store/workspaces/host-isolation/host-twin.test-fixture'
import { resolveTerminalWorktreeRoute } from '@/lib/workspace/ownership/terminal-worktree-route'
import { resolveTerminalPaneOwnerContext } from './terminal-pane-owner-context'

it('keeps a new terminal on the local copy when a paired server lists the same checkout', async () => {
  const { store, projectId, workspaceKey } = createHostTwinFixture('local+runtime')
  const rows = store.getState().worktreesByRepo[projectId]
  store.setState({
    activeWorktreeId: workspaceKey,
    activeWorkspaceExecutionHostId: 'local',
    worktreesByRepo: { [projectId]: rows.toReversed() }
  })
  await store.getState().openNewTerminalTabInActiveWorkspace('twin-tab-group')
  const state = store.getState()
  const tabId = state.activeTabId
  expect.assert(tabId)
  const route = resolveTerminalWorktreeRoute(state, workspaceKey)
  const pane = resolveTerminalPaneOwnerContext(state, workspaceKey, tabId, route)
  expect(pane.connectionId).toBeNull()
  expect(pane.worktree?.hostId).toBe('local')
  store.setState({ activeWorkspaceExecutionHostId: 'runtime:env-b' })
  const next = store.getState()
  const rebound = resolveTerminalPaneOwnerContext(
    next,
    workspaceKey,
    tabId,
    resolveTerminalWorktreeRoute(next, workspaceKey)
  )
  expect(rebound.runtimeEnvironmentId).toBeNull()
  expect(rebound.worktree?.hostId).toBe('local')
})
