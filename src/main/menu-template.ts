import type { MenuAction } from '@shared/ipc'
import type { MenuItemConstructorOptions } from 'electron'

/**
 * Pure menu template (no Electron runtime imports, so it is unit-testable).
 * `send` forwards app-specific actions to the renderer via IPC; everything
 * else uses Electron roles. Labels are English, matching the native menu
 * convention.
 */
export function buildMenuTemplate(
  send: (action: MenuAction) => void,
  platform: string,
  appName: string,
): MenuItemConstructorOptions[] {
  const isMac = platform === 'darwin'
  const template: MenuItemConstructorOptions[] = []

  if (isMac) {
    template.push({
      label: appName,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    })
  }

  template.push({
    label: 'File',
    submenu: [
      { label: 'Disconnect', accelerator: 'CmdOrCtrl+D', click: () => send('disconnect') },
      { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit' },
    ],
  })

  template.push({
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ],
  })

  template.push({
    label: 'View',
    submenu: [
      {
        label: 'Command Palette',
        accelerator: 'CmdOrCtrl+K',
        click: () => send('command-palette'),
      },
      { label: 'Toggle Theme', accelerator: 'CmdOrCtrl+T', click: () => send('toggle-theme') },
      { label: 'Toggle Language', accelerator: 'CmdOrCtrl+L', click: () => send('toggle-locale') },
      { type: 'separator' },
      { role: 'reload' },
      { role: 'toggleDevTools' },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  })

  template.push({
    label: 'Window',
    submenu: [
      { role: 'minimize' },
      { role: 'zoom' },
      ...(isMac ? [{ role: 'front' as const }] : [{ role: 'close' as const }]),
    ],
  })

  template.push({
    label: 'Help',
    submenu: [{ label: 'Check for Updates...', click: () => send('check-for-updates') }],
  })

  return template
}
