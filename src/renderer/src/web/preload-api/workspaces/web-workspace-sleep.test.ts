import { afterEach, expect, it, vi } from 'vitest'
import { createWorktreesApi } from './web-worktrees-api'
import {
  installRuntimeFileClientEnvironment,
  runtimeEnvironmentCall
} from '../../../runtime/files/runtime-file-client-test-harness'

installRuntimeFileClientEnvironment()
afterEach(() => vi.unstubAllGlobals())

it('sleeps the named runtime only and refuses to sleep a workspace across hosts', async () => {
  Object.defineProperty(window, 'orcaWorkbenchCatalog', { configurable: true, value: {} })
  const awake = new Set(['primary-pairing', 'env-b'])
  runtimeEnvironmentCall.mockImplementation(({ selector, method }) => {
    if (!selector || method !== 'worktree.sleep' || !awake.delete(selector)) {
      throw new Error('Unexpected host operation')
    }
    return { ok: true, result: { receipts: [] } }
  })
  const primary = { kind: 'environment', environmentId: 'primary-pairing' } as const
  const remote = { kind: 'environment', environmentId: 'env-b' } as const
  const target = {
    worktreeId: 'repo::/work/twin',
    terminalHost: remote,
    chatHosts: [remote, primary]
  }
  const api = createWorktreesApi()
  expect(await api.sleep({ targets: [target] })).toMatchObject([
    { failure: 'ambiguous_terminal_owner' }
  ])
  expect([...awake]).toEqual(['primary-pairing', 'env-b'])
  expect(await api.sleep({ targets: [{ ...target, chatHosts: [remote] }] })).toEqual([
    { worktreeId: 'repo::/work/twin', chatFailed: false, receipts: [] }
  ])
  expect([...awake]).toEqual(['primary-pairing'])
})
