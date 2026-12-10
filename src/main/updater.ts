import { IpcChannel, IpcEvent, type UpdateStatusPayload } from '@shared/ipc'
import { app, type BrowserWindow, ipcMain } from 'electron'
import electronUpdater from 'electron-updater'
import { isAutoUpdateEnabled } from './app-settings'
import { sendToWindow } from './k8s/safe-send'

const { autoUpdater } = electronUpdater

let status: UpdateStatusPayload = {
  state: 'idle',
  currentVersion: app.getVersion(),
}

export function registerUpdater(getWindow: () => BrowserWindow | null): void {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  const publishStatus = (next: UpdateStatusPayload): void => {
    status = next
    sendToWindow(getWindow(), IpcEvent.UpdateStatus, status)
  }

  autoUpdater.on('checking-for-update', () => {
    publishStatus({ state: 'checking', currentVersion: app.getVersion() })
  })

  autoUpdater.on('update-available', (info) => {
    publishStatus({
      state: 'available',
      currentVersion: app.getVersion(),
      version: info.version,
    })
  })

  autoUpdater.on('update-not-available', (info) => {
    publishStatus({
      state: 'not-available',
      currentVersion: app.getVersion(),
      version: info.version,
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    publishStatus({
      state: 'downloading',
      currentVersion: app.getVersion(),
      version: status.version,
      percent: progress.percent,
      bytesPerSecond: progress.bytesPerSecond,
      transferred: progress.transferred,
      total: progress.total,
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    publishStatus({
      state: 'downloaded',
      currentVersion: app.getVersion(),
      version: info.version,
    })
  })

  autoUpdater.on('error', (error) => {
    publishStatus({
      state: 'error',
      currentVersion: app.getVersion(),
      version: status.version,
      message: error.message,
    })
  })

  ipcMain.handle(IpcChannel.CheckForUpdates, async () => {
    if (!app.isPackaged) {
      publishStatus({
        state: 'error',
        currentVersion: app.getVersion(),
        message: 'Updates are only available in packaged builds.',
      })
      return status
    }

    try {
      await autoUpdater.checkForUpdates()
    } catch (error) {
      publishStatus({
        state: 'error',
        currentVersion: app.getVersion(),
        version: status.version,
        message: error instanceof Error ? error.message : 'Failed to check for updates.',
      })
    }
    return status
  })

  ipcMain.handle(IpcChannel.DownloadUpdate, async () => {
    if (!app.isPackaged) return status
    try {
      await autoUpdater.downloadUpdate()
    } catch (error) {
      publishStatus({
        state: 'error',
        currentVersion: app.getVersion(),
        version: status.version,
        message: error instanceof Error ? error.message : 'Failed to download the update.',
      })
    }
    return status
  })

  ipcMain.handle(IpcChannel.InstallUpdate, () => {
    if (status.state !== 'downloaded') return status
    autoUpdater.quitAndInstall(false, true)
    return status
  })

  ipcMain.handle(IpcChannel.GetUpdateStatus, () => status)
}

export function checkForUpdatesOnStartup(): void {
  if (!app.isPackaged || !isAutoUpdateEnabled()) return
  setTimeout(() => {
    void autoUpdater.checkForUpdates().catch((error) => {
      console.error('[updater]', error)
    })
  }, 10_000)
}
