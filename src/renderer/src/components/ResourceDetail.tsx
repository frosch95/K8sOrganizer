import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Inbox,
  MousePointerClick,
  Pencil,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parse as parseYaml } from 'yaml'
import { type ActionId, type ActionOptions, runAction } from '../lib/actions'
import type { K8sObject } from '../lib/k8s/types'
import type { monaco } from '../lib/monaco'
import { overviewSections } from '../lib/overview'
import { containerStatusesOf } from '../lib/pod-containers'
import { cn } from '../lib/utils'
import { useT } from '../store/i18n'
import { useToastStore } from '../store/toast'
import { tabKey, useContextName, useUiStore } from '../store/ui'
import { DataEditor } from './DataEditor'
import { EventList } from './EventList'
import { ExecTerminal } from './ExecTerminal'
import { LogViewer } from './LogViewer'
import { NamespaceContentList } from './NamespaceContentList'
import { PodEnvironment } from './PodEnvironment'
import { PortForwardPanel } from './PortForwardPanel'
import { ResourceActions } from './ResourceActions'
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
import { ErrorMessage } from './ui/error-message'
import { LoadingState } from './ui/loading'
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
  variant?: 'primary' | 'secondary' | 'danger'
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
  const t = useT()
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
  } = useUiStore()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionRunning, setActionRunning] = useState(false)
  // True while a delete is in flight; the tab stays open until the watch
  // confirms the resource is gone from the cluster.
  const [deleting, setDeleting] = useState(false)
  // Overview label whose value was just copied, for the transient "copied" tick.
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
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

  const contextName = useContextName()
  const { data, error, isLoading } = useQuery({
    queryKey: ['resource', contextName, selectedResourceType, activeTab],
    queryFn: () =>
      window.k8sorganizer.getResource({
        resourceType: selectedResourceType,
        namespace: activeTab?.namespace ?? undefined,
        name: activeTab?.name ?? '',
      }),
    enabled: !!activeTab && !draft,
  })

  // For the delete confirmation of a namespace: how many objects of each
  // kind it still contains (kinds without objects are omitted server-side).
  const isNamespace = selectedResourceType === 'namespaces'
  const { data: namespaceContents } = useQuery({
    queryKey: ['namespace-contents', contextName, activeTab?.name],
    queryFn: () => window.k8sorganizer.listNamespaceContents(activeTab?.name ?? ''),
    enabled: confirmOpen && isNamespace && !!activeTab && !draft,
  })

  const yaml = draft ? draft.yaml : data ? JSON.stringify(data, null, 2) : ''

  // Overview tab: key facts from the loaded resource (or the draft YAML).
  const sections = useMemo(() => {
    const source = draft ? parseYaml(draft.yaml) : data
    return source ? overviewSections(selectedResourceType, source) : []
  }, [draft, data, selectedResourceType])

  // Per-container statuses for pods.
  const containerStatuses = useMemo(() => {
    if (selectedResourceType !== 'pods' || !data) return []
    return containerStatusesOf(data)
  }, [data, selectedResourceType])

  const podContainers =
    (
      data as
        | { spec?: { containers?: { name?: string; ports?: { containerPort?: number }[] }[] } }
        | undefined
    )?.spec?.containers ?? []
  const logContainers = podContainers.map((c) => c.name ?? '')
  const activeContainer = activeTab?.container ?? logContainers[0]
  const activeContainerPorts = podContainers.find((c) => c.name === activeContainer)?.ports ?? []
  const containerPortNumbers = activeContainerPorts
    .map((p) => p.containerPort)
    .filter((p): p is number => typeof p === 'number')

  const [showPreviousLogs, setShowPreviousLogs] = useState(false)
  // (port-forward lives in its own tab now)

  const setActiveTabContainer = useUiStore((s) => s.setActiveTabContainer)

  const selectedKey = draft ? `draft:${selectedResourceType}` : activeTab ? tabKey(activeTab) : null

  // Reset edit mode when another resource is selected; a new draft starts in edit mode.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional reset on resource change
  useEffect(() => {
    setEditing(!!draft)
    setApplyError(null)
    setDeleteError(null)
    setActionError(null)
    setDeleting(false)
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

  const pushToast = useToastStore((s) => s.push)

  // Kind-specific actions (restart, scale, cordon, ...) on the open resource.
  const runResourceAction = async (id: ActionId, options: ActionOptions) => {
    if (!data) return
    setActionRunning(true)
    setActionError(null)
    try {
      await runAction(id, selectedResourceType, data as K8sObject, options)
      pushToast(t('actions.done', { action: t(`actions.${id}`) }), 'ok')
    } catch (err) {
      setActionError((err as Error).message)
    } finally {
      setActionRunning(false)
      await queryClient.invalidateQueries({ queryKey: ['resource'] })
      await queryClient.invalidateQueries({ queryKey: ['resources'] })
    }
  }

  const copyValue = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(label)
      setTimeout(() => setCopiedKey((c) => (c === label ? null : c)), 1200)
      pushToast(t('common.copied'), 'ok')
    } catch {
      // clipboard unavailable — ignore
    }
  }

  if (!activeTab && !draft) {
    return (
      <EmptyState
        icon={MousePointerClick}
        title={t('detail.noResource')}
        description={t('detail.noResourceDesc')}
      />
    )
  }

  return (
    <div className="flex h-full flex-col bg-panel">
      {!draft && tabs.length > 0 && (
        <div className="flex items-center gap-1 border-b border-line py-1 pl-1 pr-2">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('detail.scrollTabsLeft')}
            onClick={() => scrollTabs('left')}
            className="shrink-0"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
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
                        className="max-w-40 cursor-pointer truncate"
                      >
                        {tab.name}
                      </button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t('detail.closeTabAria', { name: tab.name })}
                        onClick={() => closeTab(tab)}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onSelect={() => closeTab(tab)}>
                      {t('detail.closeTab')}
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => closeOtherTabs(tab)}>
                      {t('detail.closeOtherTabs')}
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={closeAllTabs}>
                      {t('detail.closeAllTabs')}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              )
            })}
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('detail.scrollTabsRight')}
            onClick={() => scrollTabs('right')}
            className="shrink-0"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
      <Tabs defaultValue="overview" className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2">
          <TabsList className="min-w-0 flex-1 overflow-x-auto px-0 pt-0">
            <TabsTrigger value="overview">{t('detail.tabOverview')}</TabsTrigger>
            {(selectedResourceType === 'configmaps' || selectedResourceType === 'secrets') && (
              <TabsTrigger value="data">{t('configmap.tab')}</TabsTrigger>
            )}
            <TabsTrigger value="yaml">{t('detail.tabYaml')}</TabsTrigger>
            {selectedResourceType === 'pods' && (
              <TabsTrigger value="logs">{t('detail.tabLogs')}</TabsTrigger>
            )}
            {selectedResourceType === 'pods' && logContainers.length > 0 && (
              <TabsTrigger value="terminal">{t('detail.tabTerminal')}</TabsTrigger>
            )}
            {selectedResourceType === 'pods' && (
              <TabsTrigger value="portforward">{t('detail.tabPortForward')}</TabsTrigger>
            )}
            <TabsTrigger value="events">{t('detail.tabEvents')}</TabsTrigger>
          </TabsList>
          <h3 className="hidden">
            {draft ? t('detail.newResource', { type: selectedResourceType }) : activeTab?.name}
          </h3>
          <div className="flex shrink-0 items-center gap-1.5">
            {editing && (
              <>
                <Badge variant="warn">{t('detail.editing')}</Badge>
                <ActionButton
                  label={t('detail.revert')}
                  icon={RotateCcw}
                  onClick={revert}
                  disabled={applying}
                />
                <ActionButton
                  label={applying ? t('detail.applying') : t('detail.apply')}
                  icon={Save}
                  variant="primary"
                  onClick={() => void apply()}
                  disabled={applying}
                />
              </>
            )}
            {!editing && !draft && data != null && (
              <ResourceActions
                resourceType={selectedResourceType}
                items={[data as K8sObject]}
                onRun={(id, options) => void runResourceAction(id, options)}
                disabled={actionRunning}
                variant="icon"
              />
            )}
            {!editing && !draft && (
              <ActionButton
                label={t('detail.editYaml')}
                icon={Pencil}
                onClick={() => setEditing(true)}
              />
            )}
            {draft && !editing && (
              <ActionButton label={t('detail.discardDraft')} icon={X} onClick={clearDraft} />
            )}
            {!draft && (
              <ActionButton
                label={t('detail.deleteResource')}
                icon={Trash2}
                variant="danger"
                disabled={deleting}
                onClick={() => setConfirmOpen(true)}
              />
            )}
          </div>
        </div>
        {deleteError && (
          <div className="border-b border-line bg-error/10 px-4 py-2">
            <ErrorMessage message={deleteError} />
          </div>
        )}
        {actionError && (
          <div className="border-b border-line bg-error/10 px-4 py-2">
            <ErrorMessage message={actionError} />
          </div>
        )}
        {/* The resource name lives in the tab strip (and the hidden h3), so this
            bar only carries the namespace / draft label / deleting status. */}
        {(draft || (!draft && activeTab?.namespace) || deleting) && (
          <p className="flex items-center truncate border-b border-line px-4 py-2 text-xs font-medium text-ink">
            {draft && t('detail.newResource', { type: selectedResourceType })}
            {!draft && activeTab?.namespace && (
              <span className={draft ? 'ml-2 text-ink-2' : 'text-ink-2'}>
                <span className="text-ink-3">{t('detail.namespace')}:</span> {activeTab.namespace}
              </span>
            )}
            {deleting && (
              <Badge variant="warn" className="ml-2">
                {t('common.deleting')}
              </Badge>
            )}
          </p>
        )}
        <TabsContent value="overview" className="flex-1 overflow-auto p-4">
          {isLoading && <LoadingState label={t('common.loading')} className="py-10" />}
          {error && (
            <div className="p-4">
              <ErrorMessage message={(error as Error).message} />
            </div>
          )}
          <div className="flex flex-col gap-6">
            {containerStatuses.length > 0 && (
              <section className="rounded-xl border border-line bg-app p-4">
                <h4 className="pb-3 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
                  {t('container.status')}
                </h4>
                <div className="flex flex-col gap-3">
                  {containerStatuses.map((cs) => (
                    <div
                      key={cs.name}
                      className="rounded-lg border border-line bg-panel p-3 text-xs"
                    >
                      <div className="flex items-center gap-2 pb-2">
                        <span className="font-medium text-ink">{cs.name}</span>
                        <Badge
                          variant={
                            cs.state === 'running'
                              ? cs.ready
                                ? 'ok'
                                : 'warn'
                              : cs.state === 'waiting'
                                ? 'warn'
                                : cs.state === 'terminated'
                                  ? 'error'
                                  : 'neutral'
                          }
                        >
                          {cs.state === 'running'
                            ? t('container.running')
                            : cs.state === 'waiting'
                              ? t('container.waiting')
                              : cs.state === 'terminated'
                                ? t('container.terminated')
                                : t('container.unknown')}
                        </Badge>
                        <span className="ml-auto text-ink-2">
                          {t('container.restarts')}: {cs.restartCount}
                        </span>
                      </div>
                      <dl>
                        <div className="flex gap-2 py-1">
                          <dt className="w-40 shrink-0 text-ink-2">{t('container.image')}</dt>
                          <dd className="min-w-0 flex-1 truncate text-ink" title={cs.image}>
                            {cs.image || '-'}
                          </dd>
                        </div>
                        {cs.reason && (
                          <div className="flex gap-2 py-1">
                            <dt className="w-40 shrink-0 text-ink-2">{t('container.reason')}</dt>
                            <dd className="min-w-0 flex-1 text-ink">{cs.reason}</dd>
                          </div>
                        )}
                        {cs.message && (
                          <div className="flex gap-2 py-1">
                            <dt className="w-40 shrink-0 text-ink-2">{t('container.message')}</dt>
                            <dd className="min-w-0 flex-1 truncate text-ink" title={cs.message}>
                              {cs.message}
                            </dd>
                          </div>
                        )}
                        {cs.exitCode !== undefined && (
                          <div className="flex gap-2 py-1">
                            <dt className="w-40 shrink-0 text-ink-2">{t('container.exitCode')}</dt>
                            <dd className="min-w-0 flex-1 text-ink">{cs.exitCode}</dd>
                          </div>
                        )}
                        {cs.startedAt && (
                          <div className="flex gap-2 py-1">
                            <dt className="w-40 shrink-0 text-ink-2">{t('container.startedAt')}</dt>
                            <dd className="min-w-0 flex-1 text-ink">{cs.startedAt}</dd>
                          </div>
                        )}
                        {cs.finishedAt && (
                          <div className="flex gap-2 py-1">
                            <dt className="w-40 shrink-0 text-ink-2">
                              {t('container.finishedAt')}
                            </dt>
                            <dd className="min-w-0 flex-1 text-ink">{cs.finishedAt}</dd>
                          </div>
                        )}
                        {cs.lastState && (
                          <div className="flex gap-2 py-1">
                            <dt className="w-40 shrink-0 text-ink-2">{t('container.lastState')}</dt>
                            <dd className="min-w-0 flex-1 text-ink">
                              {cs.lastState}
                              {cs.lastReason ? ` (${cs.lastReason})` : ''}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {sections.map((section) => (
              <Fragment key={section.title}>
                <section className="rounded-xl border border-line bg-app p-4">
                  <h4 className="pb-3 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
                    {section.title}
                  </h4>
                  <dl>
                    {section.entries.map((e) => (
                      <div key={e.label} className="flex gap-2 py-2.5 text-xs">
                        <dt className="w-40 shrink-0 truncate text-ink-2" title={e.label}>
                          {e.label}
                        </dt>
                        <dd className="group min-w-0 flex-1 truncate text-ink">
                          <button
                            type="button"
                            className="max-w-full cursor-pointer truncate text-left hover:text-accent"
                            title={t('table.copyValue')}
                            onClick={() => void copyValue(e.label, e.value)}
                          >
                            {e.value}
                            {copiedKey === e.label ? (
                              <Check className="ml-1 inline h-3 w-3 align-[-2px] text-ok" />
                            ) : (
                              <Copy className="ml-1 inline h-3 w-3 align-[-2px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
                            )}
                          </button>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
                {/* The pod's environment variables sit directly under Details. */}
                {section.title === 'Details' &&
                  selectedResourceType === 'pods' &&
                  !draft &&
                  !!data && <PodEnvironment pod={data} namespace={activeTab?.namespace} />}
              </Fragment>
            ))}
          </div>
        </TabsContent>
        {(selectedResourceType === 'configmaps' || selectedResourceType === 'secrets') && (
          <TabsContent value="data" className="flex flex-col overflow-hidden">
            {activeTab && !draft && data ? (
              <DataEditor
                resource={data as Record<string, unknown>}
                secret={selectedResourceType === 'secrets'}
              />
            ) : (
              <EmptyState
                icon={Inbox}
                title={t('detail.noResource')}
                description={t('detail.noResourceDesc')}
              />
            )}
          </TabsContent>
        )}
        <TabsContent value="yaml" className="flex flex-col overflow-hidden">
          {isLoading && <LoadingState label={t('common.loading')} />}
          {error && (
            <div className="p-4">
              <ErrorMessage message={(error as Error).message} />
            </div>
          )}
          {applyError && (
            <div className="border-b border-line bg-error/10 px-4 py-2">
              <ErrorMessage message={applyError} />
            </div>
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
                namespace={activeTab.namespace ?? 'default'}
                container={activeContainer}
                containers={logContainers}
                onContainerChange={(c) => setActiveTabContainer(c)}
                previous={showPreviousLogs}
                onTogglePrevious={() => setShowPreviousLogs((v) => !v)}
              />
            )}
          </TabsContent>
        )}
        {selectedResourceType === 'pods' && logContainers.length > 0 && (
          <TabsContent value="terminal" className="flex flex-col overflow-hidden">
            {activeTab && !draft && activeContainer && (
              <ExecTerminal
                pod={activeTab.name}
                namespace={activeTab.namespace ?? 'default'}
                container={activeContainer}
                containers={logContainers}
                onContainerChange={(c) => setActiveTabContainer(c)}
              />
            )}
          </TabsContent>
        )}
        {selectedResourceType === 'pods' && (
          <TabsContent value="portforward" className="flex flex-col overflow-hidden">
            {activeTab && !draft && activeContainer && (
              <PortForwardPanel
                pod={activeTab.name}
                namespace={activeTab.namespace ?? 'default'}
                containers={logContainers}
                container={activeContainer}
                containerPorts={containerPortNumbers}
                onContainerChange={(c) => setActiveTabContainer(c)}
              />
            )}
          </TabsContent>
        )}
        <TabsContent value="events" className="flex flex-col overflow-hidden">
          {activeTab && !draft ? (
            <EventList
              resourceType={selectedResourceType}
              namespace={activeTab.namespace ?? 'default'}
              name={activeTab.name}
            />
          ) : (
            <EmptyState
              icon={Bell}
              title={t('detail.eventsEmptyTitle')}
              description={t('detail.eventsEmptyDesc')}
            />
          )}
        </TabsContent>
      </Tabs>
      {!draft && activeTab && (
        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title={t('detail.deleteTitle', { name: activeTab.name })}
          description={t('detail.deleteDesc')}
          onConfirm={() => {
            setDeleting(true)
            setDeleteError(null)
            window.k8sorganizer
              .deleteResource({
                resourceType: selectedResourceType,
                namespace: activeTab.namespace ?? undefined,
                name: activeTab.name,
              })
              .then(async () => {
                // Do NOT close the tab or drop the row here. The cluster is
                // deleting the resource; the watch stream will push a snapshot
                // without it, and only then does the UI remove the tab/row.
                await queryClient.invalidateQueries({ queryKey: ['resources'] })
                if (selectedResourceType === 'namespaces') {
                  await queryClient.invalidateQueries({ queryKey: ['namespaces'] })
                }
              })
              .catch((err) => {
                setDeleteError((err as Error).message)
                setDeleting(false)
              })
          }}
        >
          {isNamespace && namespaceContents && namespaceContents.length > 0 && (
            <div className="mt-3">
              <p className="text-xs text-ink-2">{t('detail.deleteNamespaceContents')}</p>
              <NamespaceContentList contents={namespaceContents} />
            </div>
          )}
        </ConfirmDialog>
      )}
    </div>
  )
}
