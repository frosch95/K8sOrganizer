// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getViewSearch: vi.fn(),
  getClusterNamespaces: vi.fn(),
  getClusterTableState: vi.fn(),
  setViewSearch: vi.fn(),
  setClusterNamespaces: vi.fn(),
  setClusterTableState: vi.fn(),
}))

vi.mock('../cluster-state', () => ({
  getViewSearch: mocks.getViewSearch,
  getClusterNamespaces: mocks.getClusterNamespaces,
  getClusterTableState: mocks.getClusterTableState,
  setViewSearch: mocks.setViewSearch,
  setClusterNamespaces: mocks.setClusterNamespaces,
  setClusterTableState: mocks.setClusterTableState,
}))

import { usePersistedTableState } from './usePersistedTableState'

describe('usePersistedTableState', () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset()
    mocks.getViewSearch.mockReturnValue('')
    mocks.getClusterNamespaces.mockReturnValue([])
    mocks.getClusterTableState.mockReturnValue({ sort: null, columns: {} })
  })

  it('loads remembered values and persists a search change', () => {
    mocks.getViewSearch.mockReturnValue('nginx')
    const { result } = renderHook(() =>
      usePersistedTableState({ contextName: 'ctx', viewKey: 'pods', searchView: 'pods' }),
    )

    expect(result.current.search).toBe('nginx')

    act(() => result.current.setSearch('web'))
    expect(result.current.search).toBe('web')
    expect(mocks.setViewSearch).toHaveBeenCalledWith('ctx', 'pods', 'web')
  })

  it('toggles the namespace filter and persists it', () => {
    const { result } = renderHook(() =>
      usePersistedTableState({ contextName: 'ctx', viewKey: 'pods', searchView: 'pods' }),
    )

    act(() => result.current.toggleNamespace('shop'))
    expect(result.current.namespaceFilter).toEqual(['shop'])

    act(() => result.current.toggleNamespace('shop'))
    expect(result.current.namespaceFilter).toEqual([])
    expect(mocks.setClusterNamespaces).toHaveBeenCalledWith('ctx', [])
  })

  it('persists sort and column overrides when withTable is enabled', () => {
    const { result } = renderHook(() =>
      usePersistedTableState({
        contextName: 'ctx',
        viewKey: 'pods',
        searchView: 'pods',
        withTable: true,
      }),
    )

    act(() => result.current.setSort({ id: 'age', dir: 'asc' }))
    expect(mocks.setClusterTableState).toHaveBeenCalledWith('ctx', 'pods', {
      sort: { id: 'age', dir: 'asc' },
      columns: {},
    })
  })
})
