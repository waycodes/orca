import { translateMain } from '../i18n/main-i18n'
import { labeledAppMenuRole } from './labeled-app-menu-role'

export function createAppWindowMenu(
  label: string,
  isMac: boolean,
  onNewWindow: (window?: Electron.BaseWindow) => void
): Electron.MenuItemConstructorOptions {
  return {
    label,
    submenu: [
      {
        id: 'new-window',
        label: translateMain('menu.newWindow', 'New Window'),
        click: (_item, window) => onNewWindow(window)
      },
      { type: 'separator' },
      {
        ...labeledAppMenuRole('minimize', 'menu.minimize', 'Minimize'),
        // Why: Electron's minimize role otherwise steals Ctrl+M from terminal apps.
        ...(isMac ? {} : { accelerator: '', registerAccelerator: false })
      },
      labeledAppMenuRole('zoom', 'menu.zoom', 'Zoom')
    ]
  }
}
