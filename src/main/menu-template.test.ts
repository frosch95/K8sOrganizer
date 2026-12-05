import type { MenuAction } from '@shared/ipc'

import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'

import { buildMenuTemplate } from './menu-template'

function submenuOf(template: MenuItemConstructorOptions[], label: string) {
  const menu = template.find((m) => m.label === label)
  if (!menu || !Array.isArray(menu.submenu)) throw new Error(`menu ${label} not found`)
  return menu.submenu as MenuItemConstructorOptions[]
}

function clickItem(items: MenuItemConstructorOptions[], label: string) {
  const item = items.find((i) => i.label === label)
  if (!item?.click) throw new Error(`item ${label} not found or not clickable`)
  item.click({} as never, undefined, {} as never)
}

describe('buildMenuTemplate', () => {
  it('starts with the app menu on macOS, with File on other platforms', () => {
    const mac = buildMenuTemplate(() => {}, 'darwin', 'k8sorganizer')
    expect(mac[0].label).toBe('k8sorganizer')
    expect(submenuOf(mac, 'k8sorganizer').map((i) => i.role)).toContain('quit')

    const linux = buildMenuTemplate(() => {}, 'linux', 'k8sorganizer')
    expect(linux[0].label).toBe('File')
    expect(submenuOf(linux, 'File').map((i) => i.role)).toContain('quit')
  })

  it('has an Edit menu with the standard editing roles', () => {
    const roles = submenuOf(
      buildMenuTemplate(() => {}, 'linux', 'app'),
      'Edit',
    ).map((i) => i.role)
    expect(roles).toEqual(['undo', 'redo', undefined, 'cut', 'copy', 'paste', 'selectAll'])
  })

  it('View menu wires app actions to send() with accelerators', () => {
    const send = vi.fn<(action: MenuAction) => void>()
    const view = submenuOf(buildMenuTemplate(send, 'win32', 'app'), 'View')

    const palette = view.find((i) => i.label === 'Command Palette')
    expect(palette?.accelerator).toBe('CmdOrCtrl+K')
    clickItem(view, 'Command Palette')
    clickItem(view, 'Toggle Theme')
    clickItem(view, 'Toggle Language')

    expect(send.mock.calls.map(([a]) => a)).toEqual([
      'command-palette',
      'toggle-theme',
      'toggle-locale',
    ])
  })

  it('File menu disconnect sends the disconnect action', () => {
    const send = vi.fn<(action: MenuAction) => void>()
    const file = submenuOf(buildMenuTemplate(send, 'linux', 'app'), 'File')
    clickItem(file, 'Disconnect')
    expect(send).toHaveBeenCalledWith('disconnect')
  })

  it('Help menu checks for application updates', () => {
    const send = vi.fn<(action: MenuAction) => void>()
    const help = submenuOf(buildMenuTemplate(send, 'linux', 'app'), 'Help')
    clickItem(help, 'Check for Updates...')
    expect(send).toHaveBeenCalledWith('check-for-updates')
  })

  it('View menu keeps the standard reload/devtools/zoom roles', () => {
    const roles = submenuOf(
      buildMenuTemplate(() => {}, 'linux', 'app'),
      'View',
    )
      .map((i) => i.role)
      .filter(Boolean)
    expect(roles).toEqual([
      'reload',
      'toggleDevTools',
      'resetZoom',
      'zoomIn',
      'zoomOut',
      'togglefullscreen',
    ])
  })
})
