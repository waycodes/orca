// @vitest-environment happy-dom

import { afterEach, expect, it } from 'vitest'
import { getDefaultWorkspaceSession } from '../../../../../shared/orca-profiles/constants'
import { writeStoredRuntimeEnvironment } from '../../testing/web-preload-api-test-harness'
import { webRuntimeState } from '../../runtime/client/web-runtime-session'
import { withFallback } from '../web-fallback-api'
import { createWebAppApi } from '../app/web-app-api'
import { createWebWorkspaceSessionApi } from './web-workspace-session-api'
import { AcknowledgedWorkspaceSessionEntries } from '../../../lib/workspace/persistence/workspace-session-acknowledged-entries'
import { patchHostSlice } from '../../../lib/workspace/persistence/workspace-session-host-entries-write'
import { buildHydratedEditorSessionState } from '../../../store/slices/editor/hydration/hydrated-editor-session-state'
import { importNativeWindowWorkspace } from './web-native-window-initial-workspace'
import { fetchWorkspaceSessionWithRuntimeHostOwners } from '../../../lib/workspace/persistence/workspace-session-host-hydration'
import { clearPairingInputFromAddressBar } from '../../pairing/web-pairing'

afterEach(() => {
  webRuntimeState.activeEnvironment = null
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

it.each([
  ['folder:notes', null],
  ['ssh:machine|project::/my checkout', 'project']
] as const)(
  'imports the native launch workspace %s only once, without host session handles',
  async (id, repoId) => {
    const params = new URLSearchParams({ nativeWindow: '1', worktreeId: id, repoId: repoId ?? '' })
    window.history.replaceState(null, '', `/web-index.html?${params}#pairing=local-offer`)
    clearPairingInputFromAddressBar()
    writeStoredRuntimeEnvironment(localStorage)
    importNativeWindowWorkspace('web-env-1')
    const api = createWebWorkspaceSessionApi().session!
    const hostId = 'runtime:web-env-1'
    const first = await fetchWorkspaceSessionWithRuntimeHostOwners(api, [], [hostId])
    const worktreeId = repoId ? 'project::/my checkout' : 'folder:notes'
    expect(first.session).toMatchObject({
      activeWorktreeId: worktreeId,
      activeRepoId: repoId,
      activeWorkspaceExecutionHostId: hostId,
      tabsByWorktree: {}
    })
    expect(first.runtimeHostIdByWorkspaceSessionKey[worktreeId]).toBe(hostId)
    await api.patch({ activeWorktreeId: 'folder:other', activeRepoId: null })
    importNativeWindowWorkspace('web-env-1')
    expect((await api.get()).activeWorktreeId).toBe('folder:other')
  }
)

it('restores a remote launch selection to its own host partition even when the window pairs locally', async () => {
  const params = new URLSearchParams({
    nativeWindow: '1',
    initialEnvironmentId: 'saved-peer',
    worktreeId: 'folder:notes'
  })
  window.history.replaceState(null, '', `/web-index.html?${params}#pairing=local-offer`)
  clearPairingInputFromAddressBar()
  importNativeWindowWorkspace('web-local')
  const api = createWebWorkspaceSessionApi().session!
  expect((await api.get()).activeWorkspaceExecutionHostId).toBe('runtime:saved-peer')
  expect(await api.listHostIds()).toEqual(['local', 'runtime:saved-peer'])
})

it('restores this native window’s workspace and owner across reload without replaying a PTY', async () => {
  window.history.replaceState(null, '', '/web-index.html?nativeWindow=1')
  writeStoredRuntimeEnvironment(localStorage)
  const selected = {
    activeWorktreeId: 'folder:notes',
    activeWorkspaceExecutionHostId: 'runtime:web-env-1' as const
  }
  const workspace = selected.activeWorktreeId
  const terminal = {
    id: 'old-tab',
    ptyId: 'old-pty',
    worktreeId: workspace,
    title: 'Shell',
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: 1
  }
  const file = (name: string) => ({
    filePath: `/${name}`,
    relativePath: name,
    worktreeId: workspace,
    language: 'markdown',
    runtimeEnvironmentId: 'web-env-1'
  })
  const activeFileId = 'editor:folder%3Anotes:web-env-1:%2Fsecond.md'
  createWebAppApi().app!.stageBeforeUnloadSync({
    sessions: [
      {
        state: {
          ...getDefaultWorkspaceSession(),
          ...selected,
          activeTabId: terminal.id,
          tabsByWorktree: { [workspace]: [terminal] },
          terminalLayoutsByTabId: {
            [terminal.id]: {
              root: { type: 'leaf', leafId: 'pane' },
              activeLeafId: 'pane',
              expandedLeafId: null,
              ptyIdsByLeafId: { pane: terminal.ptyId }
            }
          },
          remoteSessionIdsByTabId: { [terminal.id]: terminal.ptyId },
          activeWorktreeIdsOnShutdown: [workspace],
          openFilesByWorktree: { [workspace]: [file('first.md'), file('second.md')] },
          activeFileIdByWorktree: { [workspace]: activeFileId },
          activeTabTypeByWorktree: { [workspace]: 'editor' }
        }
      }
    ],
    ui: { lastActiveWorktreeId: 'folder:host' }
  })

  const session = withFallback(createWebWorkspaceSessionApi(), []).session!
  const restored = await session.get()
  expect(restored).toMatchObject({
    ...selected,
    activeTabId: null,
    tabsByWorktree: {},
    terminalLayoutsByTabId: {}
  })
  expect(restored.remoteSessionIdsByTabId).toBeUndefined()
  expect(restored.activeWorktreeIdsOnShutdown).toBeUndefined()
  const editor = buildHydratedEditorSessionState(restored, new Set([workspace]), workspace).state
  expect(editor.activeFileId).toBe(activeFileId)
  expect(editor.activeTabType).toBe('editor')
  await patchHostSlice(
    session,
    { activeWorktreeId: 'folder:second' },
    'local',
    new AcknowledgedWorkspaceSessionEntries()
  )
  expect(await session.get()).toMatchObject({ ...selected, activeWorktreeId: 'folder:second' })
})
