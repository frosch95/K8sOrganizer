import type { KubeContextInfo, ResourceType } from '@shared/ipc'
import { useEffect } from 'react'
import { useUiStore } from '../store/ui'

const RESOURCE_GROUPS: { label: string; types: { type: ResourceType; label: string }[] }[] = [
  {
    label: 'Workloads',
    types: [
      { type: 'pods', label: 'Pods' },
      { type: 'deployments', label: 'Deployments' },
    ],
  },
  {
    label: 'Network',
    types: [{ type: 'services', label: 'Services' }],
  },
  {
    label: 'Config & Storage',
    types: [
      { type: 'configmaps', label: 'ConfigMaps' },
      { type: 'secrets', label: 'Secrets' },
      { type: 'persistentvolumeclaims', label: 'PVCs' },
    ],
  },
  {
    label: 'Cluster',
    types: [
      { type: 'nodes', label: 'Nodes' },
      { type: 'namespaces', label: 'Namespaces' },
    ],
  },
]

export function Sidebar({ contexts }: { contexts: KubeContextInfo[] }) {
  const {
    connection,
    selectedContext,
    selectedResourceType,
    setSelectedContext,
    setSelectedResourceType,
    setConnection,
  } = useUiStore()

  useEffect(() => {
    const off = window.k8sorganizer.onConnectionChanged((info) => setConnection(info))
    return off
  }, [setConnection])

  const connect = async (name: string) => {
    setSelectedContext(name)
    try {
      const info = await window.k8sorganizer.connect(name)
      setConnection(info)
    } catch (err) {
      console.error('Connect failed:', err)
      setSelectedContext(null)
    }
  }

  return (
    <aside className="flex h-full w-64 flex-col border-r border-surface-700 bg-surface-900">
      <div className="border-b border-surface-700 px-4 py-3">
        <h1 className="text-sm font-semibold tracking-wide text-white">k8sorganizer</h1>
        {connection && (
          <p className="mt-1 truncate text-xs text-surface-400" title={connection.server}>
            {connection.contextName} · {connection.version ?? connection.server}
          </p>
        )}
      </div>

      <div className="border-b border-surface-700 px-2 py-2">
        <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-surface-400">
          Clusters
        </p>
        {contexts.length === 0 && (
          <p className="px-2 text-xs text-surface-400">No contexts found in ~/.kube/config</p>
        )}
        {contexts.map((ctx) => (
          <button
            key={ctx.name}
            type="button"
            onClick={() => void connect(ctx.name)}
            className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-surface-800 ${
              selectedContext === ctx.name ? 'bg-surface-800 text-white' : 'text-surface-200'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${connection?.contextName === ctx.name ? 'bg-green-400' : 'bg-surface-500'}`}
            />
            <span className="truncate">{ctx.name}</span>
            {ctx.current && <span className="ml-auto text-[10px] text-surface-400">current</span>}
          </button>
        ))}
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-2">
        {connection &&
          RESOURCE_GROUPS.map((group) => (
            <div key={group.label} className="mb-2">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-surface-400">
                {group.label}
              </p>
              {group.types.map(({ type, label }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setSelectedResourceType(type)}
                  className={`w-full rounded px-2 py-1.5 text-left text-xs hover:bg-surface-800 ${
                    selectedResourceType === type ? 'bg-surface-800 text-white' : 'text-surface-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ))}
      </nav>
    </aside>
  )
}
