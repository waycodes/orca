import type { UIZoomDirection } from './ui-zoom-level'

export const WORKBENCH_FORCE_RELOAD = 'workbench:forceReload'
export const WORKBENCH_ZOOM = 'workbench:zoom'
export const WORKBENCH_OPEN_SETTINGS = 'workbench:openSettings'

export type WorkbenchWindowCommands = {
  forceReload(): Promise<void>
  zoom(direction: UIZoomDirection): Promise<void>
  onOpenSettings(callback: () => void): () => void
}
