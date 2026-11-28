import { describe, expect, it, vi } from 'vitest'

import { type SendableWindow, sendToWindow } from './safe-send'

function fakeWindow(overrides: {
  destroyed?: boolean
  webContentsDestroyed?: boolean
}): SendableWindow & { send: ReturnType<typeof vi.fn> } {
  const send = vi.fn()
  return {
    isDestroyed: () => overrides.destroyed ?? false,
    webContents: {
      isDestroyed: () => overrides.webContentsDestroyed ?? false,
      send,
    },
    send,
  }
}

describe('sendToWindow', () => {
  it('sends the payload when window and webContents are alive', () => {
    const win = fakeWindow({})
    sendToWindow(win, 'k8s:resources-changed', { items: [] })
    expect(win.send).toHaveBeenCalledWith('k8s:resources-changed', { items: [] })
  })

  it('does nothing when there is no window', () => {
    expect(() => sendToWindow(null, 'channel', {})).not.toThrow()
  })

  it('does nothing when the window is destroyed (the reported bug)', () => {
    const win = fakeWindow({ destroyed: true })
    expect(() => sendToWindow(win, 'channel', {})).not.toThrow()
    expect(win.send).not.toHaveBeenCalled()
  })

  it('does nothing when only the webContents is destroyed', () => {
    const win = fakeWindow({ webContentsDestroyed: true })
    expect(() => sendToWindow(win, 'channel', {})).not.toThrow()
    expect(win.send).not.toHaveBeenCalled()
  })
})
