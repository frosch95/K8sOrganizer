import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, FileText, MousePointerClick, Pencil, RotateCcw, Save } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { monaco } from '../lib/monaco'
import { useUiStore } from '../store/ui'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { ConfirmDialog } from './ui/dialog'
import { EmptyState } from './ui/empty-state'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import { YamlEditor } from './YamlEditor'

export function ResourceDetail() {
  const { selectedResource, selectedResourceType, selectedNamespace } = useUiStore()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const queryClient = useQueryClient()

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

  const yaml = data ? JSON.stringify(data, null, 2) : ''

  const selectedKey = selectedResource
    ? `${selectedResource.namespace ?? ''}/${selectedResource.name}`
    : null

  // Reset edit mode when another resource is selected.
  useEffect(() => {
    setEditing(false)
    setApplyError(null)
    // biome-ignore lint/correctness/useExhaustiveDependencies: intentional reset on resource change
  }, [selectedKey])

  const apply = useCallback(async () => {
    const content = editorRef.current?.getValue() ?? ''
    setApplying(true)
    setApplyError(null)
    try {
      await window.k8sorganizer.applyYaml(content)
      setEditing(false)
      await queryClient.invalidateQueries({ queryKey: ['resource'] })
      await queryClient.invalidateQueries({ queryKey: ['resources'] })
    } catch (err) {
      setApplyError((err as Error).message)
    } finally {
      setApplying(false)
    }
  }, [queryClient])

  // Ctrl+S applies while editing.
  useEffect(() => {
    if (!editing) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        void apply()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, apply])

  function revert() {
    const editor = editorRef.current
    if (editor) editor.setValue(yaml)
    setEditing(false)
    setApplyError(null)
  }

  if (!selectedResource) {
    return (
      <EmptyState
        icon={MousePointerClick}
        title="No resource selected"
        description="Select a resource in the table to view its YAML."
      />
    )
  }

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
          <div className="ml-auto flex items-center gap-1.5 my-1">
            {editing && (
              <>
                <Badge variant="warn">editing</Badge>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={revert}
                  disabled={applying}
                  title="Revert changes"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Revert
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void apply()}
                  disabled={applying}
                  title="Apply to cluster (Ctrl+S)"
                >
                  <Save className="h-3.5 w-3.5" /> {applying ? 'Applying...' : 'Apply'}
                </Button>
              </>
            )}
            {!editing && (
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)} title="Edit YAML">
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
            )}
            <Button variant="danger" size="sm" onClick={() => setConfirmOpen(true)}>
              Delete
            </Button>
          </div>
        </div>
        <p className="truncate border-b border-line px-4 py-1.5 text-xs font-medium text-ink">
          {selectedResource.name}
        </p>
        <TabsContent value="yaml" className="flex flex-col overflow-hidden">
          {isLoading && <p className="p-4 text-xs text-ink-2">Loading...</p>}
          {error && <p className="p-4 text-xs text-error">Error: {(error as Error).message}</p>}
          {applyError && (
            <p className="border-b border-line bg-error/10 px-4 py-1.5 text-xs text-error">
              {applyError}
            </p>
          )}
          <div className="min-h-0 flex-1">
            <YamlEditor
              value={yaml}
              readOnly={!editing}
              onEditorReady={(e) => (editorRef.current = e)}
            />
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
