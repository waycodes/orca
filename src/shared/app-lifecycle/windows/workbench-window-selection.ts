import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const workbenchWindowWorkspaceSchema = lazyZodSchema(() =>
  z.object({ worktreeId: z.string().min(1), repoId: z.string().min(1) })
)

export const workbenchWindowSelectionSchema = lazyZodSchema(() =>
  z.object({
    environmentId: z.string().regex(/\S/).nullable(),
    initialWorkspace: workbenchWindowWorkspaceSchema.optional()
  })
)

export type WorkbenchWindowWorkspace = z.infer<typeof workbenchWindowWorkspaceSchema>
export type WorkbenchWindowSelection = z.infer<typeof workbenchWindowSelectionSchema>
/** A secondary only reports its workspace; main already owns its runtime binding. */
export type ReadWorkbenchWindowSelection = () => Partial<WorkbenchWindowSelection> | undefined
