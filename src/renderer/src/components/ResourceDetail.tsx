import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  MousePointerClick,
  Pencil,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parse as parseYaml } from 'yaml'
import type { monaco } from '../lib/monaco'
import { overviewHeader, overviewSections } from '../lib/overview'
import { cn } from '../lib/utils'
import { tabKey, useUiStore } from '../store/ui'
import { EventList } from './EventList'
import { LogViewer } from './LogViewer'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from './ui/context-menu'
import { ConfirmDialog } from './ui/dialog'
import { EmptyState } from './ui/empty-state'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { YamlEditor } from './YamlEditor'

/** Icon-only action button with an explanatory tooltip (for narrow panels). */
function ActionButton({
  label,
  icon: Icon,
  onClick,
  disabled,
  variant,
}: {
  label: string
  icon: typeof Pencil
  onClick: () => void
  disabled?: boolean
  variant?: 'primary' | 'ghost' | 'danger'
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={variant}
          size="icon"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
        >
          <Icon className="h-3.5 w-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function ResourceDetail() {
  const {
    activeTab,
    tabs,
    setActiveTab,
    closeTab,
    closeOtherTabs,
    closeAllTabs,
    openResource,
    draft,
    clearDraft,
    selectedResourceType,
    selectedNamespace,
  } = useUiStore()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const tabBarRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef(new Map<string, HTMLDivElement>())

  const scrollTabs = (direction: 'left' | 'right') => {
    tabBarRef.current?.scrollBy({ left: direction === 'left' ? -240 : 240, behavior: 'smooth' })
  }

  // When the selected resource changes (e.g. a table row was clicked), bring
  // its tab into the visible area of the tab bar.
  useEffect(() => {
    if (!activeTab) return
    tabRefs.current.get(tabKey(activeTab))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeTab])
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const queryClient = useQueryClient()

  const { data, error, isLoading } = useQuery({
    queryKey: ['resource', selectedResourceType, selectedNamespace, activeTab],
    queryFn: () =>
      window.k8sorganizer.getResource({
        resourceType: selectedResourceType,
        namespace: activeTab?.namespace ?? selectedNamespace ?? undefined,
        name: activeTab?.name ?? '',
      }),
    enabled: !!activeTab && !draft,
  })

  const yaml = draft ? draft.yaml : data ? JSON.stringify(data, null, 2) : ''

  // Overview tab: key facts from the loaded resource (or the draft YAML).
  const overviewSource = useMemo(() => (draft ? parseYaml(draft.yaml) : data), [draft, data])
  const sections = useMemo(
    () => (overviewSource ? overviewSections(selectedResourceType, overviewSource) : []),
    [overviewSource, selectedResourceType],
  )
  const header = useMemo(
    () => (overviewSource ? overviewHeader(selectedResourceType, overviewSource) : null),
    [overviewSource, selectedResourceType],
  )

  const logContainers = (
    (data as { spec?: { containers?: { name?: string }[] } } | undefined)?.spec?.containers ?? []
  ).map((c) => c.name ?? '')

  const selectedKey = draft ? `draft:${selectedResourceType}` : activeTab ? tabKey(activeTab) : null

  // Reset edit mode when another resource is selected; a new draft starts in edit mode.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional reset on resource change
  useEffect(() => {
    setEditing(!!draft)
    setApplyError(null)
    setDeleteError(null)
  }, [selectedKey, draft])

  const apply = useCallback(async () => {
    const content = editorRef.current?.getValue() ?? ''
    setApplying(true)
    setApplyError(null)
    try {
      // Drafts must create a new resource; editing an existing one goes
      // through the normal tab flow with applyYaml.
      if (draft) await window.k8sorganizer.createYaml(content)
      else await window.k8sorganizer.applyYaml(content)
      setEditing(false)
      await queryClient.invalidateQueries({ queryKey: ['resource'] })
      await queryClient.invalidateQueries({ queryKey: ['resources'] })
      if (draft) {
        // Server-side apply created the resource; open it in a tab.
        const doc = parseYaml(content) as { metadata?: { name?: string; namespace?: string } }
        clearDraft()
        const name = doc?.metadata?.name
        if (name) openResource({ namespace: doc?.metadata?.namespace, name })
      }
    } catch (err) {
      setApplyError((err as Error).message)
    } finally {
      setApplying(false)
    }
  }, [queryClient, draft, clearDraft, openResource])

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

  if (!activeTab && !draft) {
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
      {!draft && tabs.length > 0 && (
        <div className="flex items-center gap-1 border-b border-line py-1 pl-1 pr-2">
          <button
            type="button"
            aria-label="Scroll tabs left"
            onClick={() => scrollTabs('left')}
            className="shrink-0 cursor-pointer rounded p-0.5 text-ink-2 hover:bg-hover hover:text-ink"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <div
            ref={tabBarRef}
            className="flex flex-1 items-center gap-1 overflow-x-hidden scroll-smooth"
          >
            {tabs.map((tab) => {
              const isActive = tabKey(tab) === selectedKey
              return (
                <ContextMenu key={tabKey(tab)}>
                  <ContextMenuTrigger asChild>
                    <div
                      ref={(el) => {
                        if (el) tabRefs.current.set(tabKey(tab), el)
                        else tabRefs.current.delete(tabKey(tab))
                      }}
                      className={cn(
                        'flex shrink-0 items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-xs',
                        isActive
                          ? 'border-line bg-active text-ink'
                          : 'border-transparent text-ink-2 hover:bg-hover hover:text-ink',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveTab(tab)}
                        className="max-w-32 cursor-pointer truncate"
                      >
                        {tab.name}
                      </button>
                      <button
                        type="button"
                        aria-label={`Close tab ${tab.name}`}
                        onClick={() => closeTab(tab)}
                        className="cursor-pointer rounded p-0.5 hover:bg-line"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => closeTab(tab)}>Close tab</ContextMenuItem>
                    <ContextMenuItem onSelect={() => closeOtherTabs(tab)}>
                      Close other tabs
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={closeAllTabs}>Close all tabs</ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              )
            })}
          </div>
          <button
            type="button"
            aria-label="Scroll tabs right"
            onClick={() => scrollTabs('right')}
            className="shrink-0 cursor-pointer rounded p-0.5 text-ink-2 hover:bg-hover hover:text-ink"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <Tabs defaultValue="overview" className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-line px-2">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="yaml">YAML</TabsTrigger>
            {selectedResourceType === 'pods' && <TabsTrigger value="logs">Logs</TabsTrigger>}
            <TabsTrigger value="events">Events</TabsTrigger>
          </TabsList>
          <h3 className="hidden">{draft ? `New ${selectedResourceType}` : activeTab?.name}</h3>
          <div className="ml-auto flex items-center gap-1.5 my-1">
            {editing && (
              <>
                <Badge variant="warn">editing</Badge>
                <ActionButton
                  label="Revert changes"
                  icon={RotateCcw}
                  onClick={revert}
                  disabled={applying}
                />
                <ActionButton
                  label={applying ? 'Applying...' : 'Apply to cluster (Ctrl+S)'}
                  icon={Save}
                  variant="primary"
                  onClick={() => void apply()}
                  disabled={applying}
                />
              </>
            )}
            {!editing && !draft && (
              <ActionButton label="Edit YAML" icon={Pencil} onClick={() => setEditing(true)} />
            )}
            {draft && !editing && (
              <ActionButton label="Discard draft" icon={X} onClick={clearDraft} />
            )}
            {!draft && (
              <ActionButton
                label="Delete resource"
                icon={Trash2}
                variant="danger"
                onClick={() => setConfirmOpen(true)}
              />
            )}
          </div>
        </div>
        {deleteError && (
          <p className="border-b border-line bg-error/10 px-4 py-1.5 text-xs text-error">
            {deleteError}
          </p>
        )}
        <p className="truncate border-b border-line px-4 py-1.5 text-xs font-medium text-ink">
          {draft ? `New ${selectedResourceType}` : activeTab?.name}
          {!draft && activeTab?.namespace && (
            <span className="ml-2 text-ink-2">{activeTab.namespace}</span>
          )}
        </p>
        <TabsContent value="overview" className="flex-1 overflow-auto">
          {isLoading && <p className="p-4 text-xs text-ink-2">Loading...</p>}
          {error && <p className="p-4 text-xs text-error">Error: {(error as Error).message}</p>}
          {header && (
            <div className="flex flex-col gap-5 p-4">
              {/* Header: name + status badge */}
              <div className="flex items-center gap-2">
                <h3 className="truncate text-sm font-semibold text-ink">{header.name}</h3>
                {header.badge && <Badge variant={header.badge.variant}>{header.badge.label}</Badge>}
              </div>
              {/* KPI stat cards */}
              {header.kpis.length > 0 && (
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {header.kpis.map((kpi) => (
                    <div key={kpi.label} className="rounded-md border border-line px-3 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-2">
                        {kpi.label}
                      </p>
                      <p className="truncate text-sm font-medium text-ink" title={kpi.value}>
                        {kpi.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              {/* Sections: metadata as compact 2-col grid, details as borderless rows */}
              {sections.map((section) => (
                <section key={section.title}>
                  <h4 className="pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-2">
                    {section.title}
                  </h4>
                  {section.title === 'Metadata' ? (
                    <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
                      {section.entries.map((e) => (
                        <div
                          key={e.label}
                          className="flex items-baseline justify-between gap-3 text-xs"
                        >
                          <dt className="shrink-0 text-ink-2">{e.label}</dt>
                          <dd className="truncate text-ink" title={e.value}>
                            {e.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <dl className="divide-y divide-line">
                      {section.entries.map((e) => (
                        <div key={e.label} className="flex gap-3 py-1.5 text-xs">
                          <dt className="w-36 shrink-0 text-ink-2">{e.label}</dt>
                          <dd className="min-w-0 flex-1 truncate text-ink" title={e.value}>
                            {e.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </section>
              ))}
            </div>
          )}
        </TabsContent>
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
        {selectedResourceType === 'pods' && (
          <TabsContent value="logs" className="flex flex-col overflow-hidden">
            {activeTab && !draft && (
              <LogViewer
                pod={activeTab.name}
                namespace={activeTab.namespace ?? selectedNamespace ?? 'default'}
                containers={logContainers}
              />
            )}
          </TabsContent>
        )}
        <TabsContent value="events" className="flex flex-col overflow-hidden">
          {activeTab && !draft ? (
            <EventList
              resourceType={selectedResourceType}
              namespace={activeTab.namespace ?? selectedNamespace ?? 'default'}
              name={activeTab.name}
            />
          ) : (
            <EmptyState
              icon={Bell}
              title="Events"
              description="Select a resource to see its events."
            />
          )}
        </TabsContent>
      </Tabs>
      {!draft && activeTab && (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={`Delete ${activeTab.name}?`}
          description="This deletes the resource from the cluster and cannot be undone."
          onConfirm={() =>
            window.k8sorganizer
              .deleteResource({
                resourceType: selectedResourceType,
                namespace: activeTab.namespace ?? selectedNamespace ?? undefined,
                name: activeTab.name,
              })
              .then(async () => {
                // Close the editor tab and refresh table + detail immediately,
                // without waiting for the next watch event.
                closeTab(activeTab)
                await queryClient.invalidateQueries({ queryKey: ['resources'] })
                await queryClient.invalidateQueries({ queryKey: ['resource'] })
                if (selectedResourceType === 'namespaces') {
                  await queryClient.invalidateQueries({ queryKey: ['namespaces'] })
                }
              })
              .catch((err) => setDeleteError((err as Error).message))
          }
        />
      )}
    </div>
  )
}
