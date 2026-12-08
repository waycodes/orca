import { toast } from 'sonner'
import type { WorkbenchWindowCommands } from '../../../../shared/app-lifecycle/windows/workbench-window-commands'
import type { PhysicalModifierToken } from '../../../../shared/keybindings/types'
import { modifierFromKeyEvent } from '../../../../shared/keybindings/modifier-double-tap-detector'
import { textInputOwnsComposition } from '../../../../shared/keybindings/text-input-shortcut-policy'
import {
  getWindowShortcutActionId,
  matchesRecentTabSwitcherChord,
  resolveWindowShortcutAction,
  windowShortcutActionCapturesTerminal,
  type WindowShortcutAction
} from '../../../../shared/keybindings/window-shortcut-policy'
import { getKeybindingContext } from '@/lib/app-commands/app-command-handlers'
import { textFieldClaimsActionKey } from '@/lib/keyboard/text-field-shortcut-policy'
import { showTerminalShortcutCaptureNotification } from '@/lib/notifications/terminal-shortcut-capture-notification'
import { useAppStore } from '@/store'
import { openNewWorkspaceFromShortcut } from './new-workspace-command'
import { toggleAgentDashboardFromShortcut } from './agent-dashboard-command'
import { toggleWorktreePalette } from './settings-sidebar-ipc-bridge'
import { jumpToTabIndex, jumpToWorktreeIndex, openQuickOpen } from './workspace-shortcut-ipc-bridge'

function runWindowAction(action: WindowShortcutAction, commands: WorkbenchWindowCommands): boolean {
  const store = useAppStore.getState()
  switch (action.type) {
    case 'openSettings':
      store.openSettingsPage()
      return true
    case 'toggleWorktreePalette':
      toggleWorktreePalette()
      return true
    case 'openQuickOpen':
      return openQuickOpen()
    case 'openNewWorkspace':
      openNewWorkspaceFromShortcut(store)
      return true
    case 'jumpToWorktreeIndex':
      return jumpToWorktreeIndex(action.index)
    case 'jumpToTabIndex':
      return jumpToTabIndex(action.index)
    case 'toggleAgentDashboard':
      if (store.activeView === 'settings' || !store.settings?.experimentalAgentDashboardPopout) {
        return false
      }
      toggleAgentDashboardFromShortcut(store, () => {})
      return true
    case 'forceReload':
    case 'zoom': {
      const request =
        action.type === 'zoom' ? commands.zoom(action.direction) : commands.forceReload()
      void request.catch((error: Error) => toast.error(error.message))
      return true
    }
    case 'toggleFloatingTerminal':
    case 'toggleLeftSidebar':
    case 'toggleRightSidebar':
    case 'toggleQuickCommandsMenu':
    case 'openWorkspaceBoard':
    case 'openTasks':
    case 'switchRecentTab':
    case 'worktreeHistoryNavigate':
    case 'dictationKeyDown':
      return false
  }
}

function dispatchWorkbenchWindowShortcut(
  event: KeyboardEvent,
  commands: WorkbenchWindowCommands,
  held: Map<string, KeyboardEvent>,
  doubleTapModifier?: PhysicalModifierToken
): void {
  const { keybindingSnapshot, settings, activeModal } = useAppStore.getState()
  const key = event.code || event.key
  if (!event.repeat) {
    held.delete(key)
  }
  if (!keybindingSnapshot || event.defaultPrevented || textInputOwnsComposition(event)) {
    return
  }
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('[data-shortcut-recorder-active]')) {
    return
  }
  if (event.repeat) {
    const press = held.get(key)
    if (
      press &&
      press.target === event.target &&
      press.key === event.key &&
      ['Meta', 'Control', 'Alt', 'Shift'].every(
        (modifier) => press.getModifierState(modifier) === event.getModifierState(modifier)
      )
    ) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    return
  }
  const { platform, overrides } = keybindingSnapshot
  const primaryOnly =
    platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (
    primaryOnly &&
    !event.altKey &&
    !event.shiftKey &&
    (event.code === 'KeyB' || event.key.toLowerCase() === 'k') &&
    target?.closest('.rich-markdown-editor')
  ) {
    return
  }
  const context = getKeybindingContext(target)
  const options = { context, terminalShortcutPolicy: settings?.terminalShortcutPolicy }
  if (matchesRecentTabSwitcherChord(event, platform, overrides, options)) {
    return
  }
  const input = doubleTapModifier ? { doubleTapModifier, target } : event
  const action = resolveWindowShortcutAction(input, platform, overrides, options)
  if (!action) {
    return
  }
  const actionId = getWindowShortcutActionId(action)
  const paletteOwnsInput =
    activeModal === 'worktree-palette' &&
    target?.matches('[cmdk-input]') &&
    (action.type === 'toggleWorktreePalette' || action.type === 'jumpToWorktreeIndex')
  if (!paletteOwnsInput && textFieldClaimsActionKey(input, actionId ?? undefined)) {
    return
  }
  if (runWindowAction(action, commands)) {
    held.set(key, event)
    event.preventDefault()
    event.stopImmediatePropagation()
    if (context === 'terminal' && actionId && windowShortcutActionCapturesTerminal(action)) {
      showTerminalShortcutCaptureNotification({ actionId, platform, keybindings: overrides })
    }
  }
}

/** Window capture after the app router: focused chat zoom and browser reload get first refusal. */
export function registerWorkbenchWindowShortcuts(
  doubleTaps: WeakMap<KeyboardEvent, PhysicalModifierToken>
): (() => void) | undefined {
  const commands = window.orcaWorkbenchCommands
  if (!commands) {
    return undefined
  }
  const held = new Map<string, KeyboardEvent>()
  const clearClaims = () => held.clear()
  const onKeyDown = (event: KeyboardEvent) =>
    dispatchWorkbenchWindowShortcut(event, commands, held, doubleTaps.get(event))
  const onKeyUp = (event: KeyboardEvent) => {
    if (modifierFromKeyEvent(event.code, event.key)) {
      clearClaims()
    } else {
      held.delete(event.code || event.key)
    }
  }
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', clearClaims, true)
  return () => {
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', clearClaims, true)
  }
}
