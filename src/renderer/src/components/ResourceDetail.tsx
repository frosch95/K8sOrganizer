import { useQuery } from '@tanstack/react-query'
import { Bell, FileText, MousePointerClick } from 'lucide-react'
import { useState } from 'react'
import { useUiStore } from '../store/ui'
import { Button } from './ui/button'
import { ConfirmDialog } from './ui/dialog'
import { EmptyState } from './ui/empty-state'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import { YamlEditor } from './YamlEditor'

export function ResourceDetail() {
  const { selectedResource, selectedResourceType, selectedNamespace } = useUiStore()
  const [confirmOpen, setConfirmOpen] = useState(false)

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
      <EmptyState
        icon={MousePointerClick}
        title="No resource selected"
        description="Select a resource in the table to view its YAML."
      />
    )
  }

  const yaml = data ? JSON.stringify(data, null, 2) : ''

  return (
    <div className="flex h-full flex-col bg-panel">
      <Tabs defaultValue="yaml" className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-line px-2">
          <TabsList>
            <TabsTrigger value="yaml">YAML</TabsTrigger>
            <TabsTrigger value="logs">Logs</TabsTrigger>
            <TabsTrigger value="events">Events</TabsTrigger>
          </TabsList>
          <h3 className="hidden">{selectedResource.name}</h3>
          <Button
            variant="danger"
            size="sm"
            className="ml-auto my-1"
            onClick={() => setConfirmOpen(true)}
          >
            Delete
          </Button>
        </div>
        <p className="truncate border-b border-line px-4 py-1.5 text-xs font-medium text-ink">
          {selectedResource.name}
        </p>
        <TabsContent value="yaml" className="flex flex-col overflow-hidden">
          {isLoading && <p className="p-4 text-xs text-ink-2">Loading...</p>}
          {error && <p className="p-4 text-xs text-error">Error: {(error as Error).message}</p>}
          <div className="min-h-0 flex-1">
            <YamlEditor value={yaml} />
          </div>
        </TabsContent>
        <TabsContent value="logs">
          <EmptyState
            icon={FileText}
            title="Logs"
            description="Log viewer comes in a later milestone."
          />
        </TabsContent>
        <TabsContent value="events">
          <EmptyState
            icon={Bell}
            title="Events"
            description="Event stream comes in a later milestone."
          />
        </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Delete ${selectedResource.name}?`}
        description="This deletes the resource from the cluster and cannot be undone."
        onConfirm={() =>
          window.k8sorganizer
            .deleteResource({
              resourceType: selectedResourceType,
              namespace: selectedResource.namespace ?? selectedNamespace ?? undefined,
              name: selectedResource.name,
            })
            .catch((err) => console.error('Delete failed:', err))
        }
      />
    </div>
  )
}
