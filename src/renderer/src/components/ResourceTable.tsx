import type { ResourceQuery } from '@shared/ipc'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { useUiStore } from '../store/ui'

interface K8sObject {
  metadata?: { name?: string; namespace?: string; creationTimestamp?: string }
  status?: Record<string, unknown>
  spec?: Record<string, unknown>
}

function columnsFor(resourceType: string): string[] {
  switch (resourceType) {
    case 'pods':
      return ['Name', 'Namespace', 'Status', 'Node', 'Age']
    case 'deployments':
      return ['Name', 'Namespace', 'Ready', 'Up-to-date', 'Available', 'Age']
    case 'services':
      return ['Name', 'Namespace', 'Type', 'Cluster IP', 'Ports', 'Age']
    case 'nodes':
      return ['Name', 'Status', 'Roles', 'Version', 'Age']
    case 'namespaces':
      return ['Name', 'Status', 'Age']
    default:
      return ['Name', 'Namespace', 'Age']
  }
}

function rowFor(resourceType: string, item: K8sObject): string[] {
  const name = item.metadata?.name ?? ''
  const ns = item.metadata?.namespace ?? '-'
  const age = item.metadata?.creationTimestamp
    ? `${String(
        Math.floor((Date.now() - new Date(item.metadata.creationTimestamp).getTime()) / 60000),
      )}m`
    : '-'
  switch (resourceType) {
    case 'pods': {
      const phase = (item.status as { phase?: string } | undefined)?.phase ?? '-'
      const node = (item.spec as { nodeName?: string } | undefined)?.nodeName ?? '-'
      return [name, ns, phase, node, age]
    }
    case 'deployments': {
      const s = item.status ?? {}
      return [
        name,
        ns,
        `${s.readyReplicas ?? 0}/${s.replicas ?? 0}`,
        String(s.updatedReplicas ?? 0),
        String(s.availableReplicas ?? 0),
        age,
      ]
    }
    case 'services': {
      const s = item.spec ?? {}
      return [
        name,
        ns,
        String(s.type ?? 'ClusterIP'),
        String(s.clusterIP ?? '-'),
        String(s.ports ?? '-'),
        age,
      ]
    }
    case 'nodes': {
      const conditions =
        (item.status as { conditions?: { type: string; status: string }[] } | undefined)
          ?.conditions ?? []
      const ready = conditions.find((c) => c.type === 'Ready')
      const roles = (item.metadata as { labels?: Record<string, string> } | undefined)?.labels ?? {}
      return [
        name,
        ready?.status === 'True' ? 'Ready' : 'NotReady',
        Object.keys(roles)
          .filter((k) => k.startsWith('node-role.kubernetes.io/'))
          .join(',') || '-',
        (item.status as { nodeInfo?: { kubeletVersion?: string } } | undefined)?.nodeInfo
          ?.kubeletVersion ?? '-',
        age,
      ]
    }
    case 'namespaces': {
      const phase = (item.status as { phase?: string } | undefined)?.phase ?? '-'
      return [name, phase, age]
    }
    default:
      return [name, ns, age]
  }
}

export function ResourceTable() {
  const { connection, selectedResourceType, selectedNamespace, setSelectedResource } = useUiStore()

  const query: ResourceQuery = useMemo(
    () => ({ resourceType: selectedResourceType, namespace: selectedNamespace ?? undefined }),
    [selectedResourceType, selectedNamespace],
  )

  const { data, error, isLoading } = useQuery({
    queryKey: ['resources', query],
    queryFn: () => window.k8sorganizer.listResources(query),
    enabled: !!connection,
  })

  useEffect(() => {
    if (!connection) return
    window.k8sorganizer.startWatch(query)
    const off = window.k8sorganizer.onResourcesChanged((payload) => {
      if (payload.resourceType === selectedResourceType) {
        // TanStack Query cache is updated via queryClient in App; here we just trigger refetch
        window.dispatchEvent(new CustomEvent('k8s:refresh'))
      }
    })
    return () => {
      off()
      window.k8sorganizer.stopWatch()
    }
  }, [connection, selectedResourceType, query])

  if (!connection) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-surface-400">
        Select a cluster on the left to connect.
      </div>
    )
  }

  const items = (data ?? []) as K8sObject[]
  const columns = columnsFor(selectedResourceType)

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-surface-700 px-4 py-2">
        <h2 className="text-sm font-semibold capitalize text-white">{selectedResourceType}</h2>
        {selectedNamespace && (
          <span className="rounded bg-surface-800 px-2 py-0.5 text-xs text-surface-200">
            ns: {selectedNamespace}
          </span>
        )}
        <span className="ml-auto text-xs text-surface-400">{items.length} items</span>
      </div>
      {isLoading && <p className="p-4 text-xs text-surface-400">Loading...</p>}
      {error && <p className="p-4 text-xs text-red-400">Error: {(error as Error).message}</p>}
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 bg-surface-900">
            <tr>
              {columns.map((c) => (
                <th
                  key={c}
                  className="border-b border-surface-700 px-3 py-2 text-left font-semibold text-surface-300"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const row = rowFor(selectedResourceType, item)
              return (
                <tr
                  key={`${item.metadata?.namespace ?? ''}/${item.metadata?.name ?? ''}`}
                  className="cursor-pointer border-b border-surface-800 hover:bg-surface-800"
                  onClick={() =>
                    setSelectedResource({
                      namespace: item.metadata?.namespace,
                      name: item.metadata?.name ?? '',
                    })
                  }
                >
                  {row.map((cell, i) => (
                    <td key={columns[i]} className="px-3 py-1.5 text-surface-200">
                      {cell}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
