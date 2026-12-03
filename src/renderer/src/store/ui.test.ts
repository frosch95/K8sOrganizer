import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useUiStore } from './ui'

const store = new Map<string, string>()
const connectionTo = (contextName: string) => ({ contextName, server: `https://${contextName}` })

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  })
  useUiStore.setState({
    connection: null,
    view: 'resources',
    selectedResourceType: 'pods',
    tabs: [],
    activeTab: null,
    helmRelease: null,
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('switching clusters', () => {
  it('returns to each cluster with the view and tabs it was left with', () => {
    const ui = useUiStore.getState
    ui().setConnection(connectionTo('a'))
    ui().setSelectedResourceType('deployments')
    ui().openResource({ name: 'web', namespace: 'shop' })
    ui().openResource({ name: 'api', namespace: 'shop' })
    ui().setActiveTab({ name: 'web', namespace: 'shop' })

    // A cluster seen for the first time starts with the defaults.
    ui().setConnection(connectionTo('b'))
    expect(ui()).toMatchObject({ selectedResourceType: 'pods', tabs: [], activeTab: null })
    ui().setView('helm')
    ui().setHelmRelease({ name: 'traefik', namespace: 'kube-system' })

    ui().setConnection(connectionTo('a'))
    expect(ui()).toMatchObject({
      view: 'resources',
      selectedResourceType: 'deployments',
      tabs: [
        { name: 'web', namespace: 'shop' },
        { name: 'api', namespace: 'shop' },
      ],
      activeTab: { name: 'web', namespace: 'shop' },
    })

    ui().setConnection(connectionTo('b'))
    expect(ui()).toMatchObject({
      view: 'helm',
      helmRelease: { name: 'traefik', namespace: 'kube-system' },
    })
  })

  it('keeps the current state when the same cluster reports its connection again', () => {
    const ui = useUiStore.getState
    ui().setConnection(connectionTo('a'))
    ui().openResource({ name: 'web', namespace: 'shop' })
    ui().setConnection(connectionTo('a'))
    expect(ui().tabs).toEqual([{ name: 'web', namespace: 'shop' }])
  })
})
