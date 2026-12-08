import type { KeybindingActionId, KeybindingFileSnapshot } from '../../keybindings/types'

export type WorkbenchWindowKeybindings = {
  get: () => Promise<KeybindingFileSnapshot>
  setAction: (args: {
    actionId: KeybindingActionId
    bindings: string[] | null
  }) => Promise<KeybindingFileSnapshot>
  reload: () => Promise<KeybindingFileSnapshot>
  onInvalidated: (callback: () => void) => () => void
  openInVSCode: () => Promise<void>
}

export const WORKBENCH_KEYBINDINGS_GET = 'workbenchKeybindings:get'
export const WORKBENCH_KEYBINDINGS_SET_ACTION = 'workbenchKeybindings:setAction'
export const WORKBENCH_KEYBINDINGS_RELOAD = 'workbenchKeybindings:reload'
export const WORKBENCH_KEYBINDINGS_INVALIDATED = 'workbenchKeybindings:invalidated'
export const WORKBENCH_KEYBINDINGS_OPEN_IN_VSCODE = 'workbenchKeybindings:openInVSCode'
