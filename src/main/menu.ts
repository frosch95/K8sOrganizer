import { type MenuAction, IpcEvent } from '@shared/ipc'

import { app, type BrowserWindow, Menu } from 'electron'

import { sendToWindow } from './k8s/safe-send'
import { buildMenuTemplate } from './menu-template'

/** Installs the application menu; app-specific items are forwarded to the renderer. */
export function registerMenu(getWindow: () => BrowserWindow | null): void {
  const send = (action: MenuAction) => sendToWindow(getWindow(), IpcEvent.MenuAction, action)
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(buildMenuTemplate(send, process.platform, app.name)),
  )
}
