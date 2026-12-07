import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CLUSTER_STATE_STORAGE_KEY,
  getClusterNamespaces,
  getClusterTableState,
  getClusterView,
  getViewSearch,
  parseClusterStates,
  setClusterNamespaces,
  setClusterTableState,
  setClusterView,
  setViewSearch,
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
  it('remembers the search per cluster and view', () => {
    setViewSearch('a', 'pods', 'web')
    setViewSearch('a', 'helm-releases', 'traefik')
    expect(getViewSearch('a', 'pods')).toBe('web')
    expect(getViewSearch('a', 'helm-releases')).toBe('traefik')
    expect(getViewSearch('a', 'services')).toBe('')
    expect(getViewSearch('b', 'pods')).toBe('')
    setViewSearch('a', 'pods', '')
    expect(getViewSearch('a', 'pods')).toBe('')
  })

  it('shares one namespace filter between all views of a cluster', () => {
    setClusterNamespaces('a', ['shop', 'auth'])
    expect(getClusterNamespaces('a')).toEqual(['shop', 'auth'])
    expect(getClusterNamespaces('b')).toEqual([])
  })

  it('does not remember filters without a cluster', () => {
    setViewSearch(null, 'pods', 'x')
    setClusterNamespaces(null, ['shop'])
    expect(getViewSearch(null, 'pods')).toBe('')
    expect(getClusterNamespaces(null)).toEqual([])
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

  it('round-trips the analysis view', () => {
    const view = {
      view: 'analysis' as const,
      resourceType: 'pods',
      tabs: [],
      activeTab: null,
      helmRelease: null,
    }
    setClusterView('a', view)
    expect(getClusterView('a')?.view).toBe('analysis')
  })
})

describe('parseClusterStates', () => {
  it('drops malformed entries and fields', () => {
    const raw = JSON.stringify({
      good: {
        search: { pods: 'x', services: 7, nodes: '' },
        namespaces: ['a', 5],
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
        search: { pods: 'x' },
        namespaces: ['a'],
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

  it('migrates per-view filters of older versions', () => {
    const raw = JSON.stringify({
      a: {
        filters: {
          pods: { search: 'web', namespaces: ['shop'] },
          services: { search: '', namespaces: ['auth'] },
        },
        view: { view: 'resources', resourceType: 'services', tabs: [] },
      },
    })
    const a = parseClusterStates(raw).a
    // Searches carry over; the namespaces of the view that was open win.
    expect(a.search).toEqual({ pods: 'web' })
    expect(a.namespaces).toEqual(['auth'])
  })

  it('treats corrupted JSON as empty', () => {
    expect(parseClusterStates('{nope')).toEqual({})
    expect(parseClusterStates(null)).toEqual({})
  })
})
