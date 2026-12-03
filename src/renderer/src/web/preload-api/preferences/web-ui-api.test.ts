// @vitest-environment happy-dom

import { afterEach, expect, it, vi } from 'vitest'
import type * as WebRuntimeCalls from '../../runtime/client/web-runtime-calls'

const { callRuntimeResult } = vi.hoisted(() => ({ callRuntimeResult: vi.fn() }))
vi.mock('../../runtime/client/web-runtime-calls', async (importOriginal) => ({
  ...(await importOriginal<typeof WebRuntimeCalls>()),
  callRuntimeResult
}))

import { createWebUiApi } from './web-ui-api'
import type { PersistedUIState } from '../../../../../shared/orca-profiles/persisted-ui-state-types'

afterEach(() => {
  callRuntimeResult.mockReset()
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
})

it("keeps a paired browser's UI zoom in the browser", async () => {
  // An older host still echoes its own zoom on ui.get.
  callRuntimeResult.mockResolvedValue({ ui: { uiZoomLevel: 0 } })
  const ui = createWebUiApi()

  await ui.set({ uiZoomLevel: 2, editorFontZoomLevel: 1 })
  expect(callRuntimeResult).toHaveBeenCalledWith('ui.set', { editorFontZoomLevel: 1 }, 15_000)

  await ui.get()
  expect(ui.getZoomLevel()).toBe(2)
})

it('restores native window navigation without changing the paired host’s selection', async () => {
  window.history.replaceState(null, '', '/web-index.html?nativeWindow=1')
  const host: Partial<PersistedUIState> = {
    activeView: 'terminal',
    rightSidebarTab: 'explorer',
    rightSidebarWidth: 280,
    explorerDisplayRootByWorktree: { same: '/src' },
    filterRepoIds: ['host-project']
  }
  callRuntimeResult.mockImplementation((method, updates) => {
    if (method === 'ui.set') {
      Object.assign(host, updates)
    }
    return Promise.resolve({ ui: host })
  })

  const ui = createWebUiApi()
  await ui.set({ activeView: 'tasks' })
  await ui.setWithAck!({
    rightSidebarTab: 'checks',
    rightSidebarWidth: 400,
    explorerDisplayRootByWorktree: { same: '/docs' },
    filterRepoIds: ['window-project'],
    editorFontZoomLevel: 1
  })

  expect(host).toEqual({
    activeView: 'terminal',
    rightSidebarTab: 'explorer',
    rightSidebarWidth: 280,
    explorerDisplayRootByWorktree: { same: '/src' },
    filterRepoIds: ['host-project'],
    editorFontZoomLevel: 1
  })
  expect(await createWebUiApi().get()).toMatchObject({
    activeView: 'tasks',
    rightSidebarTab: 'checks',
    rightSidebarWidth: 400,
    explorerDisplayRootByWorktree: { same: '/docs' },
    filterRepoIds: ['window-project']
  })
})
