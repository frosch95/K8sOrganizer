import { IpcChannel, IpcEvent } from '@shared/ipc'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkForUpdatesOnStartup, registerUpdater } from './updater'

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, (arg?: unknown) => void>()
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  return {
    listeners,
    handlers,
    autoUpdateEnabled: true,
    send: vi.fn(),
    app: {
      getVersion: vi.fn(() => '1.0.0'),
      isPackaged: true,
    },
    autoUpdater: {
      autoDownload: true,
      autoInstallOnAppQuit: false,
      on: vi.fn((event: string, cb: (arg?: unknown) => void) => listeners.set(event, cb)),
      checkForUpdates: vi.fn(async () => ({})),
      downloadUpdate: vi.fn(async () => ({})),
      quitAndInstall: vi.fn(),
    },
  }
})

vi.mock('electron', () => ({
  app: mocks.app,
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      mocks.handlers.set(channel, handler),
  },
}))
vi.mock('electron-updater', () => ({ default: { autoUpdater: mocks.autoUpdater } }))
vi.mock('./k8s/safe-send', () => ({ sendToWindow: mocks.send }))
vi.mock('./app-settings', () => ({ isAutoUpdateEnabled: () => mocks.autoUpdateEnabled }))

beforeEach(() => {
  mocks.handlers.clear()
  mocks.listeners.clear()
  mocks.send.mockReset()
  mocks.autoUpdater.checkForUpdates.mockReset()
  mocks.autoUpdater.downloadUpdate.mockReset()
  mocks.autoUpdater.quitAndInstall.mockReset()
  mocks.app.isPackaged = true
  mocks.app.getVersion.mockReturnValue('1.0.0')
  mocks.autoUpdateEnabled = true
  registerUpdater(() => null)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('registerUpdater', () => {
  it('disables auto-download and installs on quit', () => {
    expect(mocks.autoUpdater.autoDownload).toBe(false)
    expect(mocks.autoUpdater.autoInstallOnAppQuit).toBe(true)
  })

  it('publishes each updater event as an update status', () => {
    mocks.listeners.get('checking-for-update')?.()
    mocks.listeners.get('update-available')?.({ version: '2.0.0' })
    mocks.listeners.get('update-not-available')?.({ version: '1.0.0' })
    mocks.listeners.get('download-progress')?.({
      percent: 42,
      bytesPerSecond: 10,
      transferred: 4,
      total: 100,
    })
    mocks.listeners.get('update-downloaded')?.({ version: '2.0.0' })
    mocks.listeners.get('error')?.({ message: 'boom' })

    expect(mocks.send).toHaveBeenCalledWith(
      null,
      IpcEvent.UpdateStatus,
      expect.objectContaining({ state: 'checking', currentVersion: '1.0.0' }),
    )
    expect(mocks.send).toHaveBeenCalledWith(
      null,
      IpcEvent.UpdateStatus,
      expect.objectContaining({ state: 'available', version: '2.0.0' }),
    )
    expect(mocks.send).toHaveBeenCalledWith(
      null,
      IpcEvent.UpdateStatus,
      expect.objectContaining({ state: 'downloading', percent: 42, total: 100 }),
    )
    expect(mocks.send).toHaveBeenCalledWith(
      null,
      IpcEvent.UpdateStatus,
      expect.objectContaining({ state: 'downloaded', version: '2.0.0' }),
    )
    expect(mocks.send).toHaveBeenCalledWith(
      null,
      IpcEvent.UpdateStatus,
      expect.objectContaining({ state: 'error', message: 'boom' }),
    )
  })

  it('reports an error when checking for updates in an unpackaged build', async () => {
    mocks.app.isPackaged = false
    const handler = mocks.handlers.get(IpcChannel.CheckForUpdates)

    const result = await handler?.()

    expect(result).toMatchObject({ state: 'error' })
    expect(mocks.send).toHaveBeenCalledWith(
      null,
      IpcEvent.UpdateStatus,
      expect.objectContaining({
        state: 'error',
        message: 'Updates are only available in packaged builds.',
      }),
    )
  })

  it('checks for updates when packaged', async () => {
    mocks.autoUpdater.checkForUpdates.mockResolvedValue({})
    const handler = mocks.handlers.get(IpcChannel.CheckForUpdates)

    await handler?.()

    expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalled()
  })

  it('installs only after an update is downloaded', () => {
    const handler = mocks.handlers.get(IpcChannel.InstallUpdate)

    handler?.()
    expect(mocks.autoUpdater.quitAndInstall).not.toHaveBeenCalled()

    mocks.listeners.get('update-downloaded')?.({ version: '2.0.0' })
    handler?.()
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalledWith(false, true)
  })

  it('exposes the latest published status', async () => {
    mocks.listeners.get('update-available')?.({ version: '2.0.0' })
    const handler = mocks.handlers.get(IpcChannel.GetUpdateStatus)
    expect(await handler?.()).toMatchObject({ state: 'available', version: '2.0.0' })
  })
})

describe('checkForUpdatesOnStartup', () => {
  it('schedules a check ten seconds after startup when packaged', () => {
    vi.useFakeTimers()
    mocks.autoUpdater.checkForUpdates.mockResolvedValue({})

    checkForUpdatesOnStartup()
    expect(mocks.autoUpdater.checkForUpdates).not.toHaveBeenCalled()

    vi.advanceTimersByTime(10_000)
    expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalled()
  })

  it('does nothing in an unpackaged build', () => {
    vi.useFakeTimers()
    mocks.app.isPackaged = false

    checkForUpdatesOnStartup()
    vi.advanceTimersByTime(10_000)

    expect(mocks.autoUpdater.checkForUpdates).not.toHaveBeenCalled()
  })

  it('does nothing when auto-update is disabled in the settings', () => {
    vi.useFakeTimers()
    mocks.autoUpdateEnabled = false

    checkForUpdatesOnStartup()
    vi.advanceTimersByTime(10_000)

    expect(mocks.autoUpdater.checkForUpdates).not.toHaveBeenCalled()
  })
})
