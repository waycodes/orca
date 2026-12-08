import { TOGGLE_QUICK_COMMANDS_MENU_EVENT } from '@/lib/terminal/quick-commands/quick-commands-menu-events'
import { TOGGLE_WORKSPACE_BOARD_EVENT } from '@/components/sidebar/workspace-board/surface/useWorkspaceBoardPanel'
import { activateTabNumberShortcut } from '@/lib/keyboard/tab-number-shortcuts'
import { emitCmdJRowIndexJump } from '@/lib/workspace/search/palette/cmd-j-row-index-jump'
import { getVisibleWorktreeShortcutTargets } from '@/components/sidebar/worktree-list/listing/visible-worktrees'
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import { isGitRepoKind } from '../../../../shared/repository/repo-kind'
import { runBuiltInOrReplacement } from '@/lib/plugins/commands/plugin-command-replacements'
import { useAppStore } from '../../store/index'
import { showWorkspaceListThen } from '../../components/app-rail/app-rail-navigation'
import { toggleAgentDashboardFromShortcut } from './agent-dashboard-command'
import { openNewWorkspaceFromShortcut } from './new-workspace-command'
import { canNavigateWorktreeHistory } from '../../app-shell/chrome/titlebar-worktree-history-controls'

export function openQuickOpen(): boolean {
  const store = useAppStore.getState()
  if (store.activeView !== 'terminal' || store.activeWorktreeId === null) {
    return false
  }
  store.openModal('quick-open')
  return true
}

export function jumpToWorktreeIndex(index: number): boolean {
  const store = useAppStore.getState()
  if (store.activeModal === 'worktree-palette') {
    emitCmdJRowIndexJump(index)
    return true
  }
  if (store.activeView !== 'terminal') {
    return false
  }
  const target = getVisibleWorktreeShortcutTargets()[index]
  if (!target) {
    return false
  }
  activateAndRevealWorkspace(target.id, {
    navigationIntent: 'user-open',
    showWorkspaceList: true,
    ...(target.executionHostId ? { executionHostId: target.executionHostId } : {})
  })
  return true
}

export function jumpToTabIndex(index: number): boolean {
  return (
    useAppStore.getState().activeModal !== 'worktree-palette' && activateTabNumberShortcut(index)
  )
}

export function registerWorkspaceShortcutIpcBridge(unsubs: (() => void)[]): void {
  unsubs.push(window.api.ui.onOpenQuickOpen(openQuickOpen))

  unsubs.push(
    window.api.ui.onToggleQuickCommandsMenu(() => {
      window.dispatchEvent(new CustomEvent(TOGGLE_QUICK_COMMANDS_MENU_EVENT))
    })
  )

  unsubs.push(
    window.api.ui.onOpenNewWorkspace(() => {
      const store = useAppStore.getState()
      openNewWorkspaceFromShortcut(store)
    })
  )

  if (window.api.ui.onOpenWorkspaceBoard) {
    unsubs.push(
      window.api.ui.onOpenWorkspaceBoard(() => {
        const store = useAppStore.getState()
        if (store.activeView === 'settings') {
          return
        }
        runBuiltInOrReplacement('workspace.openBoard', () => {
          const toggleBoard = (): void => {
            window.dispatchEvent(new CustomEvent(TOGGLE_WORKSPACE_BOARD_EVENT))
          }
          if (showWorkspaceListThen(useAppStore, toggleBoard)) {
            return
          }
          store.setSidebarOpen(true)
          toggleBoard()
        })
      })
    )
  }

  if (window.api.ui.onToggleAgentDashboard) {
    unsubs.push(
      window.api.ui.onToggleAgentDashboard(() => {
        toggleAgentDashboardFromShortcut(useAppStore.getState(), () => {
          void window.api.dashboard.openPopout()
        })
      })
    )
  }

  unsubs.push(
    window.api.ui.onOpenTasks(() => {
      const store = useAppStore.getState()
      if (store.activeView === 'settings' || !store.repos.some((repo) => isGitRepoKind(repo))) {
        return
      }
      runBuiltInOrReplacement('view.tasks', () => store.openTaskPage())
    })
  )

  unsubs.push(window.api.ui.onJumpToWorktreeIndex(jumpToWorktreeIndex))
  unsubs.push(window.api.ui.onJumpToTabIndex(jumpToTabIndex))

  unsubs.push(
    window.api.ui.onWorktreeHistoryNavigate((direction) => {
      const store = useAppStore.getState()
      // Why: mirror button visibility — worktree history nav is only meaningful in the terminal view, so no-op elsewhere.
      if (store.activeView !== 'terminal' || !canNavigateWorktreeHistory(store)) {
        return
      }
      if (direction === 'back') {
        runBuiltInOrReplacement('worktree.history.back', () => store.goBackWorktree())
      } else {
        runBuiltInOrReplacement('worktree.history.forward', () => store.goForwardWorktree())
      }
    })
  )

  unsubs.push(
    window.api.ui.onToggleStatusBar(() => {
      const store = useAppStore.getState()
      store.setStatusBarVisible(!store.statusBarVisible)
    })
  )
}
