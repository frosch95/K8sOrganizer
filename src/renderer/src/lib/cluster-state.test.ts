import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CLUSTER_STATE_STORAGE_KEY,
  EMPTY_FILTER_STATE,
  getClusterTableState,
  getClusterView,
  getFilterState,
  parseClusterStates,
  setClusterTableState,
  setClusterView,
  setFilterState,
} from './cluster-state'
import { setTableState } from './settings'

const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
  vi.stubGlobal('navigator', { language: 'en-US' })
})
afterEach(() => vi.unstubAllGlobals())

describe('sort and columns per cluster', () => {
  it('keeps clusters apart', () => {
    setClusterTableState('a', 'pods', { sort: { id: 'age', dir: 'desc' }, columns: { ip: true } })
    setClusterTableState('b', 'pods', { sort: { id: 'name', dir: 'asc' }, columns: {} })
    expect(getClusterTableState('a', 'pods')).toEqual({
      sort: { id: 'age', dir: 'desc' },
      columns: { ip: true },
    })
    expect(getClusterTableState('b', 'pods').sort).toEqual({ id: 'name', dir: 'asc' })
  })

  it('starts from the previously shared setting for a cluster without its own', () => {
    setTableState('pods', { sort: { id: 'status', dir: 'asc' }, columns: { ports: true } })
    expect(getClusterTableState('new-cluster', 'pods')).toEqual({
      sort: { id: 'status', dir: 'asc' },
      columns: { ports: true },
    })
  })
})

describe('filters per cluster', () => {
  it('remembers search and namespaces per cluster and resource type', () => {
    setFilterState('a', 'pods', { search: 'web', namespaces: ['shop'] })
    setFilterState('a', 'services', { search: 'api', namespaces: [] })
    expect(getFilterState('a', 'pods')).toEqual({ search: 'web', namespaces: ['shop'] })
    expect(getFilterState('a', 'services').search).toBe('api')
    expect(getFilterState('b', 'pods')).toEqual(EMPTY_FILTER_STATE)
  })

  it('does not remember filters without a cluster', () => {
    setFilterState(null, 'pods', { search: 'x', namespaces: [] })
    expect(getFilterState(null, 'pods')).toEqual(EMPTY_FILTER_STATE)
    expect(store.has(CLUSTER_STATE_STORAGE_KEY)).toBe(false)
  })
})

describe('view per cluster', () => {
  it('round-trips the view and tabs', () => {
    const view = {
      view: 'resources' as const,
      resourceType: 'deployments',
      tabs: [
        { name: 'web', namespace: 'shop' },
        { name: 'api', namespace: 'shop', container: 'app' },
      ],
      activeTab: 'shop/api',
      helmRelease: null,
    }
    setClusterView('a', view)
    expect(getClusterView('a')).toEqual(view)
    expect(getClusterView('b')).toBeNull()
  })
})

describe('parseClusterStates', () => {
  it('drops malformed entries and fields', () => {
    const raw = JSON.stringify({
      good: {
        filters: { pods: { search: 'x', namespaces: ['a', 5] }, bad: 'nope' },
        view: {
          view: 'weird',
          resourceType: 7,
          tabs: [{ name: 'ok' }, { namespace: 'no-name' }, 'junk'],
          activeTab: 3,
          helmRelease: { name: 'r' },
        },
      },
      broken: 'nope',
    })
    expect(parseClusterStates(raw)).toEqual({
      good: {
        table: {},
        filters: { pods: { search: 'x', namespaces: ['a'] } },
        view: {
          view: 'resources',
          resourceType: 'pods',
          tabs: [{ name: 'ok', namespace: undefined, container: undefined }],
          activeTab: null,
          helmRelease: null,
        },
      },
    })
  })

  it('treats corrupted JSON as empty', () => {
    expect(parseClusterStates('{nope')).toEqual({})
    expect(parseClusterStates(null)).toEqual({})
  })
})
