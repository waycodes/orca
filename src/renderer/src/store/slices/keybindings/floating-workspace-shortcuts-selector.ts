import type { AppState } from '../../types'
import { isWebClientLocation } from '../../../app-shell/platform/web-client-location'

/** Read from the keybinding snapshot, never settings, so the predicate always matches the live map. */
export function selectFloatingWorkspaceShortcutsActive(
  state: Pick<AppState, 'keybindingSnapshot'>
): boolean {
  return (
    state.keybindingSnapshot?.floatingWorkspaceShortcutsActive === true && !isWebClientLocation()
  )
}
