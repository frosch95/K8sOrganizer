import type { ConnectionInfo, ResourceType } from '@shared/ipc'
import { create } from 'zustand'

interface UiState {
  connection: ConnectionInfo | null
  selectedContext: string | null
  selectedResourceType: ResourceType
  selectedNamespace: string | null
  selectedResource: { namespace?: string; name: string } | null
  setConnection: (c: ConnectionInfo | null) => void
  setSelectedContext: (name: string | null) => void
  setSelectedResourceType: (t: ResourceType) => void
  setSelectedNamespace: (ns: string | null) => void
  setSelectedResource: (r: { namespace?: string; name: string } | null) => void
}

export const useUiStore = create<UiState>((set) => ({
  connection: null,
  selectedContext: null,
  selectedResourceType: 'pods',
  selectedNamespace: null,
  selectedResource: null,
  setConnection: (connection) => set({ connection }),
  setSelectedContext: (selectedContext) => set({ selectedContext }),
  setSelectedResourceType: (selectedResourceType) =>
    set({ selectedResourceType, selectedResource: null }),
  setSelectedNamespace: (selectedNamespace) => set({ selectedNamespace, selectedResource: null }),
  setSelectedResource: (selectedResource) => set({ selectedResource }),
}))
