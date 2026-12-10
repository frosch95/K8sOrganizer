import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { type AppInfo, IpcChannel } from '@shared/ipc'
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { registerAppSettingsIpc } from './app-settings'
import { K8sClientManager } from './k8s/client'
import { registerK8sIpc } from './k8s/ipc'
import { checkForUpdatesOnStartup, registerUpdater } from './updater'

/** Reads app metadata (license, repository) from package.json; falls back to placeholders. */
function readPackageMeta(): { license: string; repositoryUrl: string } {
  try {
    const pkg = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as {
      license?: unknown
      repository?: unknown
    }
    const license = typeof pkg.license === 'string' ? pkg.license : 'unknown'
    const repositoryUrl =
      typeof pkg.repository === 'object' && pkg.repository !== null && 'url' in pkg.repository
        ? String((pkg.repository as { url: unknown }).url)
        : ''
    return { license, repositoryUrl }
  } catch {
    return { license: 'unknown', repositoryUrl: '' }
  }
}

/** Exposes version/license/repository/build info to the renderer (Settings dialog). */
function registerAppInfoIpc(): void {
  ipcMain.handle(IpcChannel.GetAppInfo, (): AppInfo => {
    const { license, repositoryUrl } = readPackageMeta()
    return {
      version: app.getVersion(),
      license,
      repositoryUrl,
      // Stamped at build time via `define` in electron.vite.config.ts.
      commit: process.env.K8SORGANIZER_COMMIT ?? 'unknown',
      buildDate: process.env.K8SORGANIZER_BUILD_DATE ?? 'dev',
    }
  })
}

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    icon: join(app.getAppPath(), 'build/icon.png'),
    show: false,
    // No application menu — app actions live in the in-app Settings dialog.
    autoHideMenuBar: true,
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // Surface renderer console output and preload errors in the dev terminal.
  // Electron >= 45 passes a single WebContentsConsoleMessageEventParams object.
  mainWindow.webContents.on('console-message', (event) => {
    const { level, message } = event
    const line = `[renderer] ${message}`
    if (level === 'error') console.error(line)
    else console.log(line)
  })
  mainWindow.webContents.on('preload-error', (_e, preloadPath, error) =>
    console.error('[preload-error]', preloadPath, error),
  )

  // Open external links in the system browser, not inside the app.
  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  const manager = new K8sClientManager()
  registerK8sIpc(manager, () => mainWindow, join(app.getPath('userData'), 'analysis-runs.json'))
  registerAppInfoIpc()
  registerAppSettingsIpc()

  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('dev.k8sorganizer.app')
  if (process.platform === 'darwin') {
    app.dock?.setIcon(join(app.getAppPath(), 'build/icon.png'))
  }
  app.on('browser-window-created', (_event, window) => optimizer.watchWindowShortcuts(window))
  createWindow()
  registerUpdater(() => mainWindow)
  checkForUpdatesOnStartup()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
