import type {
  WorkspaceSleepOutcome,
  WorkspaceSleepTarget
} from '../../../../../shared/workspace/lifecycle/workspace-sleep'
import { callRuntimeRpc } from '../../../runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../../runtime/rpc/targets/runtime-worktree-selector'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { emitWebWorkspaceSleep } from './web-workspace-sleep-notices'

// Past the host's two-minute chat stop, so a slow stop answers rather than timing out.
const WEB_WORKSPACE_SLEEP_TIMEOUT_MS = 150_000

export async function sleepWebWorkspace(
  { worktreeId, terminalHost, chatHosts }: WorkspaceSleepTarget,
  markChatsAsleep: boolean
): Promise<WorkspaceSleepOutcome> {
  const catalog = globalThis.window?.orcaWorkbenchCatalog
  if (
    catalog &&
    (terminalHost.kind !== 'environment' ||
      chatHosts.some(
        (host) => host.kind !== 'environment' || host.environmentId !== terminalHost.environmentId
      ))
  ) {
    // A sleep notice carries only the workspace id; it cannot retire two hosts' copies separately.
    return { worktreeId, failure: 'ambiguous_terminal_owner', chatFailed: false, receipts: [] }
  }
  emitWebWorkspaceSleep({ worktreeId, phase: 'started' })
  const ended = (slept: boolean): void =>
    emitWebWorkspaceSleep({ worktreeId, phase: 'ended', slept, stoppedPtyIds: null, records: null })
  try {
    const params = { worktree: toRuntimeWorktreeSelector(worktreeId), markChatsAsleep }
    const reply =
      catalog && terminalHost.kind === 'environment'
        ? await callRuntimeRpc<Partial<WorkspaceSleepOutcome>>(
            terminalHost,
            'worktree.sleep',
            params,
            { timeoutMs: WEB_WORKSPACE_SLEEP_TIMEOUT_MS }
          )
        : await callRuntimeResult<Partial<WorkspaceSleepOutcome>>(
            'worktree.sleep',
            params,
            WEB_WORKSPACE_SLEEP_TIMEOUT_MS
          )
    ended(true)
    return {
      worktreeId,
      chatFailed: reply?.chatFailed === true,
      receipts: Array.isArray(reply?.receipts) ? reply.receipts : []
    }
  } catch (error) {
    ended(false)
    const failure = error instanceof Error ? error.message : String(error)
    return { worktreeId, failure, chatFailed: false, receipts: [] }
  }
}
