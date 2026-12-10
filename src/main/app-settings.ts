import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { IpcChannel } from '@shared/ipc'
import { app, ipcMain } from 'electron'

/**
 * App-level settings persisted by the main process in userData (the renderer
 * keeps its own localStorage settings; these are the ones main needs, e.g.
 * the startup update check).
 */
export interface AppSettings {
  /** Whether the app checks for updates automatically on startup (default: true). */
  autoUpdate: boolean
}

export const DEFAULT_APP_SETTINGS: AppSettings = { autoUpdate: true }

function settingsPath(): string {
  return join(app.getPath('userData'), 'app-settings.json')
}

/** Keeps only well-formed values from untrusted JSON. */
export function parseAppSettings(raw: string | null): AppSettings {
  if (!raw) return { ...DEFAULT_APP_SETTINGS }
  try {
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return { autoUpdate: typeof parsed.autoUpdate === 'boolean' ? parsed.autoUpdate : true }
  } catch {
    return { ...DEFAULT_APP_SETTINGS }
  }
}

export function loadAppSettings(): AppSettings {
  try {
    return parseAppSettings(readFileSync(settingsPath(), 'utf8'))
  } catch {
    return { ...DEFAULT_APP_SETTINGS }
  }
}

export function saveAppSettings(next: AppSettings): void {
  mkdirSync(dirname(settingsPath()), { recursive: true })
  writeFileSync(settingsPath(), JSON.stringify(next), 'utf8')
}

export function isAutoUpdateEnabled(): boolean {
  return loadAppSettings().autoUpdate
}

/** Exposes the auto-update toggle to the renderer (Settings dialog). */
export function registerAppSettingsIpc(): void {
  ipcMain.handle(IpcChannel.GetAutoUpdateEnabled, () => isAutoUpdateEnabled())
  ipcMain.handle(IpcChannel.SetAutoUpdateEnabled, (_event, enabled: unknown) => {
    const autoUpdate = enabled === true
    saveAppSettings({ ...loadAppSettings(), autoUpdate })
    return autoUpdate
  })
}
