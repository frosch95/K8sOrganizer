import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

// vi.hoisted runs before imports, so build the path without them.
const dir = vi.hoisted(() => {
  const base = process.env.TMPDIR ?? process.env.TMP ?? '/tmp'
  return `${base}/k8sorganizer-app-settings-${process.pid}`
})

mkdtempSync(dir)

vi.mock('electron', () => ({
  app: { getPath: () => dir },
  ipcMain: { handle: vi.fn() },
}))

import {
  isAutoUpdateEnabled,
  loadAppSettings,
  parseAppSettings,
  saveAppSettings,
} from './app-settings'

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('parseAppSettings', () => {
  it('defaults to auto-update enabled', () => {
    expect(parseAppSettings(null)).toEqual({ autoUpdate: true })
    expect(parseAppSettings('not json')).toEqual({ autoUpdate: true })
    expect(parseAppSettings('{}')).toEqual({ autoUpdate: true })
    expect(parseAppSettings('{"autoUpdate":"yes"}')).toEqual({ autoUpdate: true })
  })

  it('keeps an explicit boolean', () => {
    expect(parseAppSettings('{"autoUpdate":false}')).toEqual({ autoUpdate: false })
  })
})

describe('load/save roundtrip', () => {
  it('persists the auto-update flag to the settings file', () => {
    saveAppSettings({ ...loadAppSettings(), autoUpdate: false })
    expect(isAutoUpdateEnabled()).toBe(false)
    expect(JSON.parse(readFileSync(join(dir, 'app-settings.json'), 'utf8'))).toEqual({
      autoUpdate: false,
    })
  })
})
