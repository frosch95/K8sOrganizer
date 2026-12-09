import type { ResourceQuery, ResourceType } from '@shared/ipc'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { tabKey, useUiStore } from '../../store/ui'
import type { K8sObject } from '../k8s/types'

/**
 * Subscribes to the watch stream of one resource type. Snapshot payloads go
 * straight into the query cache (they are the full fresh list); tabs whose
 * resource no longer exists are closed.
 */
export function useResourceWatch(resourceType: ResourceType): void {
  const queryClient = useQueryClient()
  const connection = useUiStore((s) => s.connection)

  useEffect(() => {
    if (!connection) return
    const query: ResourceQuery = { resourceType }
    window.k8sorganizer.startWatch(query)
    const off = window.k8sorganizer.onResourcesChanged((payload) => {
      if (payload.resourceType !== resourceType) return
      queryClient.setQueryData(['resources', connection.contextName, query], payload.items)
      window.dispatchEvent(new CustomEvent('k8s:refresh'))
      if (payload.resourceType === 'namespaces') {
        queryClient.invalidateQueries({ queryKey: ['namespaces'] })
        queryClient.invalidateQueries({ queryKey: ['namespace-stats'] })
      }
      const items = payload.items as K8sObject[]
      const present = new Set(
        items.map((i) => `${i.metadata?.namespace ?? ''}/${i.metadata?.name ?? ''}`),
      )
      const { tabs, closeTab } = useUiStore.getState()
      for (const tab of tabs) {
        if (!present.has(tabKey(tab))) closeTab(tab)
      }
    })
    return () => {
      off()
      window.k8sorganizer.stopWatch()
    }
  }, [connection, resourceType, queryClient])
}
