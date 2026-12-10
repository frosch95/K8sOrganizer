// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useI18nStore } from '../store/i18n'
import { useThemeStore } from '../store/theme'
import { useUiStore } from '../store/ui'
import { StatusBar } from './StatusBar'

// Keep the real useI18nStore (used by useT) but replace useT with a key echo
// so tests assert stable keys instead of locale-specific strings.
vi.mock('../store/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../store/i18n')>()
  return { ...actual, useT: () => (key: string) => key }
})

// Radix dropdown-menu portals content and needs browser APIs not available in
// jsdom; the StatusBar tests only assert the connection badge, not the menu.
vi.mock('./ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuLabel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuCheckboxItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

beforeEach(() => {
  useUiStore.setState({
    connection: null,
    connectingContext: null,
    connectError: null,
    lastUpdated: null,
  })
  useThemeStore.setState({ theme: 'dark' })
  useI18nStore.setState({ locale: 'en' })
})

describe('StatusBar', () => {
  it('shows the not-connected state', () => {
    render(<StatusBar />)
    expect(screen.getByText('statusbar.notConnected')).toBeInTheDocument()
  })

  it('shows the connected context and version', () => {
    useUiStore.setState({
      connection: { contextName: 'prod', server: 'https://x', version: 'v1.2.3' },
    })
    render(<StatusBar />)
    expect(screen.getByText('statusbar.connected')).toBeInTheDocument()
    expect(screen.getByText('prod')).toBeInTheDocument()
    expect(screen.getByText('v1.2.3')).toBeInTheDocument()
  })

  it('shows the connecting state', () => {
    useUiStore.setState({ connectingContext: 'prod' })
    render(<StatusBar />)
    expect(screen.getByText('statusbar.connecting')).toBeInTheDocument()
  })

  it('shows a connect error', () => {
    useUiStore.setState({ connectError: { context: 'prod', message: 'boom' } })
    render(<StatusBar />)
    expect(screen.getByText('statusbar.connectError')).toBeInTheDocument()
  })
})
