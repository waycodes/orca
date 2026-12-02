import { useEffect } from 'react'
import { resolveWorktreeDisplayName } from '@/lib/workspace/display/worktree-default-display-name'
import { useAppStore } from '@/store'
import { selectRepoByIdForActiveWorkspace } from '@/store/repos/active-workspace-repository'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'

export default function NativeWebWindowTitle(): null {
  const title = useAppStore((state) => {
    const worktree = selectKnownWorktreeById(state, state.activeWorktreeId)
    return (
      (worktree && resolveWorktreeDisplayName(worktree)) ||
      selectRepoByIdForActiveWorkspace(state, state.activeRepoId)?.displayName?.trim() ||
      'Orca'
    )
  })
  useEffect(() => {
    document.title = title
  }, [title])
  return null
}
