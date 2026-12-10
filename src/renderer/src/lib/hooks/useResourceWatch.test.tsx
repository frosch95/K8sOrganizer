// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUiStore } from '../../store/ui'
import { useResourceWatch } from './useResourceWatch'

let changed: ((payload: { resourceType: string; items: unknown[] }) => void) | undefined
const api = {
  startWatch: vi.fn(),
  stopWatch: vi.fn(),
  onResourcesChanged: vi.fn((cb: (payload: unknown) => void) => {
    changed = cb
    return vi.fn()
  }),
}

beforeEach(() => {
  vi.clearAllMocks()
  changed = undefined
  ;(window as unknown as { k8sorganizer: unknown }).k8sorganizer = api
  useUiStore.setState({ connection: null, tabs: [] })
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

describe('useResourceWatch', () => {
  it('does not start a watch without a connection', () => {
    const qc = new QueryClient()
    renderHook(() => useResourceWatch('pods'), { wrapper: wrapper(qc) })
    expect(api.startWatch).not.toHaveBeenCalled()
  })

  it('starts the watch, applies snapshots to the cache and stops on unmount', async () => {
    const qc = new QueryClient()
    useUiStore.setState({ connection: { contextName: 'ctx', server: 'https://x' } })

    const { unmount } = renderHook(() => useResourceWatch('pods'), { wrapper: wrapper(qc) })
    expect(api.startWatch).toHaveBeenCalledWith({ resourceType: 'pods' })

    await act(async () => {
      changed?.({ resourceType: 'pods', items: [{ metadata: { name: 'web' } }] })
    })
    expect(qc.getQueryData(['resources', 'ctx', { resourceType: 'pods' }])).toEqual([
      { metadata: { name: 'web' } },
    ])

    unmount()
    expect(api.stopWatch).toHaveBeenCalled()
  })
})
