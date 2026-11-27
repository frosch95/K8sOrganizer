import type { ResourceQuery } from '@shared/ipc'
import { useQuery } from '@tanstack/react-query'
import { Inbox } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { useUiStore } from '../store/ui'
import { Badge } from './ui/badge'
import { EmptyState } from './ui/empty-state'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table'

interface K8sObject {
  metadata?: { name?: string; namespace?: string; creationTimestamp?: string }
  status?: Record<string, unknown>
  spec?: Record<string, unknown>
}

type BadgeVariant = 'ok' | 'warn' | 'error' | 'info' | 'neutral'

function statusBadge(
  resourceType: string,
  item: K8sObject,
): { variant: BadgeVariant; label: string } {
  if (resourceType === 'pods') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    if (phase === 'Running') return { variant: 'ok', label: phase }
    if (phase === 'Pending') return { variant: 'warn', label: phase }
    if (phase === 'Failed') return { variant: 'error', label: phase }
    return { variant: 'info', label: phase }
  }
  if (resourceType === 'nodes') {
    const ready = (
      item.status as { conditions?: { type: string; status: string }[] } | undefined
    )?.conditions?.find((c) => c.type === 'Ready')
    return ready?.status === 'True'
      ? { variant: 'ok', label: 'Ready' }
      : { variant: 'error', label: 'NotReady' }
  }
  if (resourceType === 'namespaces') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    return phase === 'Active' ? { variant: 'ok', label: phase } : { variant: 'warn', label: phase }
  }
  return { variant: 'neutral', label: '—' }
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
      const node = (item.spec as { nodeName?: string } | undefined)?.nodeName ?? '-'
      return [name, ns, 'STATUS', node, age]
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
      const roles = (item.metadata as { labels?: Record<string, string> } | undefined)?.labels ?? {}
      return [
        name,
        'STATUS',
        Object.keys(roles)
          .filter((k) => k.startsWith('node-role.kubernetes.io/'))
          .join(',') || '-',
        (item.status as { nodeInfo?: { kubeletVersion?: string } } | undefined)?.nodeInfo
          ?.kubeletVersion ?? '-',
        age,
      ]
    }
    case 'namespaces': {
      return [name, 'STATUS', age]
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
      <EmptyState
        icon={Inbox}
        title="Not connected"
        description="Select a cluster on the left to connect."
      />
    )
  }

  const items = (data ?? []) as K8sObject[]
  const columns = columnsFor(selectedResourceType)

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-line px-4 py-2">
        <h2 className="text-sm font-semibold capitalize text-ink">{selectedResourceType}</h2>
        {selectedNamespace && <Badge variant="info">ns: {selectedNamespace}</Badge>}
        <span className="ml-auto text-xs text-ink-2 tabular">{items.length} items</span>
      </div>
      {isLoading && <p className="p-4 text-xs text-ink-2">Loading...</p>}
      {error && <p className="p-4 text-xs text-error">Error: {(error as Error).message}</p>}
      <div className="flex-1 overflow-auto">
        {items.length === 0 && !isLoading ? (
          <EmptyState
            icon={Inbox}
            title="No resources"
            description={`No ${selectedResourceType} found in this view.`}
          />
        ) : (
          <Table>
            <TableHeader>
              <tr>
                {columns.map((c) => (
                  <TableHead key={c}>{c}</TableHead>
                ))}
              </tr>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const row = rowFor(selectedResourceType, item)
                const status = statusBadge(selectedResourceType, item)
                return (
                  <TableRow
                    key={`${item.metadata?.namespace ?? ''}/${item.metadata?.name ?? ''}`}
                    onClick={() =>
                      setSelectedResource({
                        namespace: item.metadata?.namespace,
                        name: item.metadata?.name ?? '',
                      })
                    }
                  >
                    {row.map((cell, i) => (
                      <TableCell key={columns[i]}>
                        {cell === 'STATUS' ? (
                          <Badge variant={status.variant}>{status.label}</Badge>
                        ) : (
                          cell
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  )
}
