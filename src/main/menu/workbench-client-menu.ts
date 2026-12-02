import { app, BrowserWindow, Menu } from 'electron'
import {
  getWorkbenchClientWindows,
  isWorkbenchClientWindow
} from '../window/workbench-client-window'

let menus: { host: Menu; client: () => Menu } | undefined

/** macOS has one application menu; Windows and Linux attach a menu to each client. */
function applyMenuForFocus(window: BrowserWindow | null): void {
  if (!menus) {
    return
  }
  const client = window && isWorkbenchClientWindow(window)
  if (process.platform === 'darwin') {
    const menu = client ? menus.client() : menus.host
    if (Menu.getApplicationMenu() !== menu) {
      Menu.setApplicationMenu(menu)
    }
  } else if (window && client) {
    window.setMenu(menus.client())
  }
}

export function installWorkbenchClientMenu(window: BrowserWindow): void {
  if (!window.isDestroyed() && (process.platform !== 'darwin' || window.isFocused())) {
    applyMenuForFocus(window)
  }
}

export function applyWorkbenchMenus(host: Menu, buildClient: () => Menu): void {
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
  let client: Menu | undefined
  menus = { host, client: () => (client ??= buildClient()) }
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
