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

afterEach(() => {
  webRuntimeState.activeEnvironment = null
  localStorage.clear()
  window.history.replaceState(null, '', '/')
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
