import { app, BrowserWindow, Menu } from 'electron'
import {
  getWorkbenchClientWindows,
  isWorkbenchClientWindow
} from '../window/workbench-client-window'

let menus: { host: Menu; client: (window: BrowserWindow) => Menu } | undefined

/** macOS has one application menu; Windows and Linux attach a menu to each client. */
function applyMenuForFocus(window: BrowserWindow | null): void {
  if (!menus) {
    return
  }
  const client = window && isWorkbenchClientWindow(window)
  if (process.platform === 'darwin') {
    const menu = client ? menus.client(window) : menus.host
    if (Menu.getApplicationMenu() !== menu) {
      Menu.setApplicationMenu(menu)
    }
  } else if (window && client) {
    window.setMenu(menus.client(window))
  }
}

export function installWorkbenchClientMenu(window: BrowserWindow): void {
  if (!window.isDestroyed() && (process.platform !== 'darwin' || window.isFocused())) {
    applyMenuForFocus(window)
  }
}

export function applyWorkbenchMenus(
  host: Menu,
  buildClient: (window: BrowserWindow) => Menu
): void {
  if (!menus) {
    app.on('browser-window-focus', (_event, window) => applyMenuForFocus(window))
    if (process.platform === 'darwin') {
      app.on('browser-window-blur', (_event, window) => {
        if (isWorkbenchClientWindow(window)) {
          applyMenuForFocus(BrowserWindow.getFocusedWindow())
        }
      })
    }
  }
  const clients = new WeakMap<BrowserWindow, Menu>()
  menus = {
    host,
    client(window) {
      let menu = clients.get(window)
      if (!menu) {
        menu = buildClient(window)
        clients.set(window, menu)
      }
      return menu
    }
  }
  if (process.platform === 'darwin') {
    applyMenuForFocus(BrowserWindow.getFocusedWindow())
    return
  }
  Menu.setApplicationMenu(host)
  // setApplicationMenu replaces every window's menu, including existing clients'.
  for (const window of getWorkbenchClientWindows()) {
    installWorkbenchClientMenu(window)
  }
}
