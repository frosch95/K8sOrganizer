import { useQuery } from '@tanstack/react-query'
import { useUiStore } from '../store/ui'

export function ResourceDetail() {
  const { selectedResource, selectedResourceType, selectedNamespace } = useUiStore()

  const { data, error, isLoading } = useQuery({
    queryKey: ['resource', selectedResourceType, selectedNamespace, selectedResource],
    queryFn: () =>
      window.k8sorganizer.getResource({
        resourceType: selectedResourceType,
        namespace: selectedResource?.namespace ?? selectedNamespace ?? undefined,
        name: selectedResource?.name ?? '',
      }),
    enabled: !!selectedResource,
  })

  if (!selectedResource) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-surface-400">
        Select a resource to view its YAML.
      </div>
    )
  }

  const yaml = data ? JSON.stringify(data, null, 2) : ''

  return (
    <div className="flex h-full flex-col border-l border-surface-700 bg-surface-900">
      <div className="flex items-center border-b border-surface-700 px-4 py-2">
        <h3 className="truncate text-sm font-semibold text-white">{selectedResource.name}</h3>
        <button
          type="button"
          className="ml-auto rounded bg-red-900/60 px-2 py-1 text-xs text-red-200 hover:bg-red-800"
          onClick={() =>
            window.k8sorganizer
              .deleteResource({
                resourceType: selectedResourceType,
                namespace: selectedResource.namespace ?? selectedNamespace ?? undefined,
                name: selectedResource.name,
              })
              .catch((err) => console.error('Delete failed:', err))
          }
        >
          Delete
        </button>
      </div>
      {isLoading && <p className="p-4 text-xs text-surface-400">Loading...</p>}
      {error && <p className="p-4 text-xs text-red-400">Error: {(error as Error).message}</p>}
      <pre className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-surface-100">
        {yaml}
      </pre>
    </div>
  )
}
