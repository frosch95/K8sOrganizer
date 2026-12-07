import { join } from 'node:path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { app, BrowserWindow, shell } from 'electron'
import { K8sClientManager } from './k8s/client'
import { registerK8sIpc } from './k8s/ipc'
import { registerMenu } from './menu'
import { checkForUpdatesOnStartup, registerUpdater } from './updater'

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    icon: join(app.getAppPath(), 'build/icon.png'),
    show: false,
    autoHideMenuBar: false,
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
  registerMenu(() => mainWindow)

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
