import type { ConnectionInfo, ResourceType } from '@shared/ipc'
import { create } from 'zustand'
import { templateFor } from '../lib/templates'

/** Metadata of one installed CRD, used to render custom resources in the sidebar. */
export interface CrdEntry {
  /** Dynamic resource key cr:<group>/<version>/<plural>. */
  key: string
  group: string
  version: string
  plural: string
  kind: string
  scope: string
}

export interface ResourceTab {
  namespace?: string
  name: string
  /** Selected container within a pod tab (for container-level actions). */
  container?: string
}

export const tabKey = (t: ResourceTab) => `${t.namespace ?? ''}/${t.name}`

/** Upper bound on simultaneously open detail tabs; oldest tab is dropped. */
const MAX_TABS = 10

export interface ResourceDraft {
  resourceType: ResourceType
  yaml: string
}

export interface HelmReleaseRef {
  name: string
  namespace: string
}

export interface ConnectError {
  context: string
  message: string
}

interface UiState {
  connection: ConnectionInfo | null
  selectedContext: string | null
  /** Context currently being connected to, or null when idle. */
  connectingContext: string | null
  /** Last connect failure, cleared on success or retry. */
  connectError: ConnectError | null
  /** Timestamp of the last watch-driven refresh, for the status bar. */
  lastUpdated: number | null
  /** 'resources' shows the resource table, 'helm' the helm releases view. */
  view: 'resources' | 'helm'
  selectedResourceType: ResourceType
  helmRelease: HelmReleaseRef | null
  crds: CrdEntry[]
  setCrds: (crds: CrdEntry[]) => void
  tabs: ResourceTab[]
  activeTab: ResourceTab | null
  draft: ResourceDraft | null
  setConnection: (c: ConnectionInfo | null) => void
  setSelectedContext: (name: string | null) => void
  setConnectingContext: (name: string | null) => void
  setConnectError: (err: ConnectError | null) => void
  setLastUpdated: (ts: number | null) => void
  setView: (v: 'resources' | 'helm') => void
  setSelectedResourceType: (t: ResourceType) => void
  setHelmRelease: (r: HelmReleaseRef | null) => void
  openResource: (tab: ResourceTab) => void
  closeTab: (tab: ResourceTab) => void
  closeOtherTabs: (tab: ResourceTab) => void
  closeAllTabs: () => void
  setActiveTab: (tab: ResourceTab) => void
  /** Updates the container selection on the active tab (pod detail). */
  setActiveTabContainer: (container: string | undefined) => void
  startDraft: () => void
  clearDraft: () => void
}

export const useUiStore = create<UiState>((set, get) => ({
  connection: null,
  selectedContext: null,
  connectingContext: null,
  connectError: null,
  lastUpdated: null,
  view: 'resources',
  selectedResourceType: 'pods',
  helmRelease: null,
  crds: [],
  setCrds: (crds) => set({ crds }),
  tabs: [],
  activeTab: null,
  draft: null,
  setConnection: (connection) => set({ connection, draft: null, connectError: null }),
  setSelectedContext: (selectedContext) => set({ selectedContext }),
  setConnectingContext: (connectingContext) => set({ connectingContext }),
  setConnectError: (connectError) => set({ connectError }),
  setLastUpdated: (lastUpdated) => set({ lastUpdated }),
  setView: (view) => set({ view }),
  setSelectedResourceType: (selectedResourceType) =>
    set({ view: 'resources', selectedResourceType, tabs: [], activeTab: null, draft: null }),
  setHelmRelease: (helmRelease) => set({ helmRelease }),
  openResource: (tab) =>
    set((s) => {
      const exists = s.tabs.some((t) => tabKey(t) === tabKey(tab))
      const tabs = exists
        ? s.tabs
        : [...(s.tabs.length >= MAX_TABS ? s.tabs.slice(1) : s.tabs), tab]
      return { tabs, activeTab: tab }
    }),
  closeTab: (tab) =>
    set((s) => {
      const idx = s.tabs.findIndex((t) => tabKey(t) === tabKey(tab))
      if (idx === -1) return s
      const tabs = s.tabs.filter((t) => tabKey(t) !== tabKey(tab))
      const activeTab =
        s.activeTab && tabKey(s.activeTab) === tabKey(tab)
          ? (tabs[Math.min(idx, tabs.length - 1)] ?? null)
          : s.activeTab
      return { tabs, activeTab }
    }),
  closeOtherTabs: (tab) =>
    set((s) => ({
      tabs: s.tabs.filter((t) => tabKey(t) === tabKey(tab)),
      activeTab: s.tabs.some((t) => tabKey(t) === tabKey(tab)) ? tab : null,
    })),
  closeAllTabs: () => set({ tabs: [], activeTab: null }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setActiveTabContainer: (container) =>
    set((s) => {
      if (!s.activeTab) return s
      const key = tabKey(s.activeTab)
      const updated = { ...s.activeTab, container }
      return {
        activeTab: updated,
        tabs: s.tabs.map((t) => (tabKey(t) === key ? updated : t)),
      }
    }),
  startDraft: () => {
    const resourceType = get().selectedResourceType
    const yaml = templateFor(resourceType)
    if (yaml !== null) set({ draft: { resourceType, yaml } })
  },
  clearDraft: () => set({ draft: null }),
}))
