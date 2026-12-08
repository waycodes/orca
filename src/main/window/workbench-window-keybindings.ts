import type { BrowserWindow } from 'electron'
import { z } from 'zod'
import {
  WORKBENCH_KEYBINDINGS_GET,
  WORKBENCH_KEYBINDINGS_OPEN_IN_VSCODE,
  WORKBENCH_KEYBINDINGS_RELOAD,
  WORKBENCH_KEYBINDINGS_SET_ACTION
} from '../../shared/app-lifecycle/windows/workbench-window-keybindings'
import { BUILT_IN_EDITOR_COMMANDS } from '../../shared/editor/launch/open-in-applications'
import { isKeybindingActionId } from '../../shared/keybindings/definitions'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import {
  launchExternalEditor,
  resolveExternalEditorLaunchSpec
} from '../external-editors/external-editor-launch'
import type { KeybindingService } from '../keybindings/keybinding-service'
import { createKeybindingPublisher } from '../keybindings/keybindings-broadcast'
import { admitWorkbenchDocument } from './workbench-window-document'

const editSchema = lazyZodSchema(() =>
  z.object({
    actionId: z.string().refine(isKeybindingActionId, 'Unknown keybinding action.'),
    bindings: z.array(z.string()).nullable()
  })
)

export function installWorkbenchWindowKeybindings(
  client: BrowserWindow,
  service: KeybindingService,
  onChanged: () => void
): void {
  const contents = client.webContents
  const publish = createKeybindingPublisher(onChanged)
  contents.ipc.handle(WORKBENCH_KEYBINDINGS_GET, (event) => {
    admitWorkbenchDocument(contents, event)
    return service.getSnapshot()
  })
  contents.ipc.handle(WORKBENCH_KEYBINDINGS_SET_ACTION, (event, args: unknown) => {
    admitWorkbenchDocument(contents, event)
    const { actionId, bindings } = editSchema.parse(args)
    return publish(service.setActionBindings(actionId, bindings))
  })
  contents.ipc.handle(WORKBENCH_KEYBINDINGS_RELOAD, (event) => {
    admitWorkbenchDocument(contents, event)
    return publish(service.reload())
  })
  contents.ipc.handle(WORKBENCH_KEYBINDINGS_OPEN_IN_VSCODE, async (event) => {
    const assertDocument = admitWorkbenchDocument(contents, event)
    const snapshot = publish(service.ensureFile())
    try {
      await launchExternalEditor(
        resolveExternalEditorLaunchSpec(BUILT_IN_EDITOR_COMMANDS.vscode, snapshot.path)
      )
    } finally {
      assertDocument()
    }
  })
}
