/**
 * Minimal structural type for the main window so this helper stays
 * unit-testable without importing Electron.
 */
export interface SendableWindow {
  isDestroyed(): boolean
  webContents: {
    isDestroyed(): boolean
    send(channel: string, payload: unknown): void
  }
}

/**
 * Sends a payload to the renderer only while the window and its webContents
 * are alive. During window close or a dev reload the BrowserWindow object can
 * still exist while webContents is already destroyed, and send() then throws
 * "Object has been destroyed" — this guard turns that into a no-op.
 */
export function sendToWindow(
  win: SendableWindow | null,
  channel: string,
  payload: unknown,
): void {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
  win.webContents.send(channel, payload)
}
