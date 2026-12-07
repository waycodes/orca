// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { setWorkbenchLocalEnvironmentId } from '@/app-shell/platform/paired-web-client-host'
import { publicRuntimeEnvironment } from '../rpc/testing/paired-runtime-environment-test-fixture'
import { setRuntimeEnvironmentCatalogSource } from '../rpc/environment-revisions/runtime-environment-pairing-refresh'
import {
  installRuntimeFileClientEnvironment,
  runtimeEnvironmentCall
} from '../files/runtime-file-client-test-harness'
import { prepareWorkbenchRecipeVmOpen } from './workbench-recipe-vm-open'

installRuntimeFileClientEnvironment()
afterEach(() => {
  setRuntimeEnvironmentCatalogSource(null)
  setWorkbenchLocalEnvironmentId(null)
  useAppStore.setState(useAppStore.getInitialState(), true)
  vi.unstubAllGlobals()
})

it.each([true, false])(
  'continues a VM wake after a pairing rotation only for the same host (same key: %s)',
  async (sameKey) => {
    vi.stubGlobal('__ORCA_WEB_CLIENT__', true)
    Object.defineProperty(window, 'orcaWorkbenchCatalog', { configurable: true, value: {} })
    const primary = publicRuntimeEnvironment({ id: 'primary-pairing' })
    const vm = publicRuntimeEnvironment({
      id: 'vm-b',
      source: 'ephemeral-vm',
      pairingRevision: 1,
      hostKeyFingerprint: 'original'
    })
    let current = vm
    setWorkbenchLocalEnvironmentId(primary.id)
    const publish = useAppStore.getState().setRuntimeEnvironments
    publish([primary, vm])
    setRuntimeEnvironmentCatalogSource({
      list: async () => [primary, current],
      publish: (rows) => publish([...rows])
    })
    runtimeEnvironmentCall.mockImplementation(({ selector, method, params }) => {
      if (selector !== primary.id || method !== 'runtimeEnvironment.wakeRecipeVm') {
        throw new Error('Only the desktop can wake its VM')
      }
      expect(params).toEqual({ environment: vm.id })
      current = {
        ...vm,
        pairingRevision: 2,
        hostKeyFingerprint: sameKey ? 'original' : 'replacement'
      }
      return { ok: true, result: { opening: 'up' } }
    })
    const open = prepareWorkbenchRecipeVmOpen(vm.id, 1)
    await (sameKey
      ? expect(open).resolves.toBe(2)
      : expect(open).rejects.toThrow('pairing changed'))
  }
)
