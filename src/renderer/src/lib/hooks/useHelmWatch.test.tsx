// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUiStore } from '../../store/ui'
import { useHelmWatch } from './useHelmWatch'

let changed: ((releases: unknown[]) => void) | undefined
const api = {
  startHelmWatch: vi.fn(),
  stopHelmWatch: vi.fn(),
  onHelmReleasesChanged: vi.fn((cb: (releases: unknown[]) => void) => {
    changed = cb
    return vi.fn()
  }),
}

beforeEach(() => {
  vi.clearAllMocks()
  changed = undefined
  ;(window as unknown as { k8sorganizer: unknown }).k8sorganizer = api
  useUiStore.setState({ connection: null })
})

afterEach(() => {
  Reflect.deleteProperty(window, 'k8sorganizer')
})

function wrapper(qc: QueryClient) {
  // biome-ignore lint/correctness/noComponentHookFactories: standard renderHook wrapper factory, created once per test
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  }
}

describe('useHelmWatch', () => {
  it('does not start the helm watch without a connection', () => {
    const qc = new QueryClient()
    renderHook(() => useHelmWatch(), { wrapper: wrapper(qc) })
    expect(api.startHelmWatch).not.toHaveBeenCalled()
  })

  it('starts the helm watch, applies releases to the cache and stops on unmount', async () => {
    const qc = new QueryClient()
    useUiStore.setState({ connection: { contextName: 'ctx', server: 'https://x' } })

    const { unmount } = renderHook(() => useHelmWatch(), { wrapper: wrapper(qc) })
    expect(api.startHelmWatch).toHaveBeenCalled()

    await act(async () => {
      changed?.([{ name: 'web', namespace: 'shop', revision: 1 }])
    })
    expect(qc.getQueryData(['helm-releases', 'ctx'])).toEqual([
      { name: 'web', namespace: 'shop', revision: 1 },
    ])

    unmount()
    expect(api.stopHelmWatch).toHaveBeenCalled()
  })
})
