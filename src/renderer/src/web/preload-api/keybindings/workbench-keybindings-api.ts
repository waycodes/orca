import type { KeybindingsApi } from '../../../../../preload/api/preferences/settings-api'
import type { WorkbenchWindowKeybindings } from '../../../../../shared/app-lifecycle/windows/workbench-window-keybindings'

export function createWorkbenchKeybindingsApi(bridge: WorkbenchWindowKeybindings): KeybindingsApi {
  const unavailable = () =>
    Promise.reject(new Error('This file action is unavailable in a workbench window.'))
  return {
    get: bridge.get,
    setAction: bridge.setAction,
    reload: bridge.reload,
    ensureFile: unavailable,
    openFile: unavailable,
    revealFile: unavailable,
    onChanged: (callback) => {
      let subscribed = true
      const unsubscribe = bridge.onInvalidated(() => {
        void bridge.get().then(
          (snapshot) => {
            if (subscribed) {
              callback(snapshot)
            }
          },
          (error: unknown) => {
            if (subscribed) {
              console.warn('Could not refresh desktop keybindings:', error)
            }
          }
        )
      })
      return () => {
        subscribed = false
        unsubscribe()
      }
    }
  }
}
