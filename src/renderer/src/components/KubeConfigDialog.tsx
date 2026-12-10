import type {
  KubeConfigContextEntry,
  KubeConfigEntryKind,
  KubeConfigFileContent,
  KubeConfigNamedEntry,
} from '@shared/ipc'
import { useCallback, useEffect, useRef, useState } from 'react'
import { stringify as stringifyYaml } from 'yaml'

import { monaco } from '../lib/monaco'
import { useT } from '../store/i18n'
import { useThemeStore } from '../store/theme'
import { useToastStore } from '../store/toast'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { ConfirmDialog, Dialog, DialogContent, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Select } from './ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'

type Tab = 'contexts' | 'clusters' | 'users'

interface ContextEditing {
  kind: 'context'
  originalName: string | null
  name: string
  cluster: string
  user: string
  namespace: string
}

interface YamlEditing {
  kind: 'cluster' | 'user'
  originalName: string | null
  initialYaml: string
}

type Editing = ContextEditing | YamlEditing

/** Short credential summary for a user entry. */
function userSummary(entry: KubeConfigNamedEntry): string {
  if (typeof entry.token === 'string') return 'token'
  if (typeof entry.username === 'string') return `username: ${entry.username}`
  if (entry['auth-provider']) return 'auth-provider'
  if (entry.exec) return 'exec'
  return '—'
}

/** Standalone Monaco editor for one cluster/user YAML document. */
function YamlEntryEditor({
  initialValue,
  editorRef,
}: {
  initialValue: string
  editorRef: React.RefObject<monaco.editor.IStandaloneCodeEditor | null>
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const theme = useThemeStore((s) => s.theme)

  // biome-ignore lint/correctness/useExhaustiveDependencies: editor is created exactly once
  useEffect(() => {
    if (!containerRef.current) return
    const editor = monaco.editor.create(containerRef.current, {
      value: initialValue,
      language: 'yaml',
      theme: useThemeStore.getState().theme === 'dark' ? 'k8s-dark' : 'k8s-light',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 12,
      tabSize: 2,
      scrollBeyondLastLine: false,
    })
    editorRef.current = editor
    return () => {
      editor.dispose()
      editorRef.current = null
    }
  }, [])

  useEffect(() => {
    monaco.editor.setTheme(theme === 'dark' ? 'k8s-dark' : 'k8s-light')
  }, [theme])

  return <div ref={containerRef} style={{ height: 260 }} data-testid="kubeconfig-yaml-editor" />
}

export function KubeConfigDialog({
  open,
  onOpenChange,
  activeContext,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  activeContext: string | null
}) {
  const t = useT()
  const [files, setFiles] = useState<string[]>([])
  const [file, setFile] = useState('')
  const [content, setContent] = useState<KubeConfigFileContent | null>(null)
  const [tab, setTab] = useState<Tab>('contexts')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [deleting, setDeleting] = useState<{ kind: KubeConfigEntryKind; name: string } | null>(null)
  const yamlEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const fileRef = useRef(file)
  fileRef.current = file

  const pushError = useCallback((err: unknown) => {
    useToastStore.getState().push(err instanceof Error ? err.message : String(err), 'error')
  }, [])

  // Load the file list when the dialog opens; subscribe to external changes.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    window.k8sorganizer
      .listKubeConfigFiles()
      .then((f) => {
        if (cancelled) return
        setFiles(f)
        if (f.length > 0) setFile(f[0])
      })
      .catch(pushError)
    const unsubscribe = window.k8sorganizer.onKubeConfigChanged((payload) => {
      if (payload.file === fileRef.current) setContent(payload.content)
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [open, pushError])

  // (Re)load the entries whenever the target file changes.
  useEffect(() => {
    if (!open || !file) return
    window.k8sorganizer.listKubeConfigEntries(file).then(setContent).catch(pushError)
  }, [open, file, pushError])

  const handleSetDefault = async (contextName: string) => {
    try {
      const updated = await window.k8sorganizer.setDefaultKubeContext({ file, contextName })
      setContent(updated)
      useToastStore.getState().push(t('kubeconfig.defaultSet'), 'ok')
    } catch (err) {
      pushError(err)
    }
  }

  const openContextEditor = (ctx?: KubeConfigContextEntry) => {
    setEditing({
      kind: 'context',
      originalName: ctx?.name ?? null,
      name: ctx?.name ?? '',
      cluster: ctx?.cluster ?? content?.clusters[0]?.name ?? '',
      user: ctx?.user ?? content?.users[0]?.name ?? '',
      namespace: ctx?.namespace ?? '',
    })
  }

  const openYamlEditor = (kind: 'cluster' | 'user', entry?: KubeConfigNamedEntry) => {
    const initialYaml = entry
      ? stringifyYaml(entry)
      : kind === 'cluster'
        ? 'name: \nserver: https://\n'
        : 'name: \n'
    setEditing({ kind, originalName: entry?.name ?? null, initialYaml })
  }

  const handleSaveContext = async () => {
    if (editing?.kind !== 'context') return
    const context: KubeConfigContextEntry = {
      name: editing.name,
      cluster: editing.cluster,
      user: editing.user,
      ...(editing.namespace && { namespace: editing.namespace }),
    }
    try {
      const updated = await window.k8sorganizer.saveKubeConfigEntry({
        file,
        kind: 'context',
        name: editing.originalName ?? undefined,
        context,
      })
      setContent(updated)
      useToastStore.getState().push(t('kubeconfig.saved'), 'ok')
      setEditing(null)
    } catch (err) {
      pushError(err)
    }
  }

  const handleSaveYaml = async () => {
    if (!editing || editing.kind === 'context') return
    const yaml = yamlEditorRef.current?.getValue() ?? ''
    try {
      const updated = await window.k8sorganizer.saveKubeConfigEntry({
        file,
        kind: editing.kind,
        name: editing.originalName ?? undefined,
        yaml,
      })
      setContent(updated)
      useToastStore.getState().push(t('kubeconfig.saved'), 'ok')
      setEditing(null)
    } catch (err) {
      pushError(err)
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      const updated = await window.k8sorganizer.deleteKubeConfigEntry({
        file,
        kind: deleting.kind,
        name: deleting.name,
      })
      setContent(updated)
      useToastStore.getState().push(t('kubeconfig.deleted'), 'ok')
    } catch (err) {
      pushError(err)
    }
  }

  const rowActions = (kind: KubeConfigEntryKind, name: string, locked: boolean) => (
    <div className="flex gap-1">
      <Button
        size="sm"
        variant="secondary"
        disabled={locked}
        title={locked ? t('kubeconfig.connectedLockHint') : undefined}
        onClick={() => {
          if (kind === 'context') {
            openContextEditor(content?.contexts.find((c) => c.name === name))
          } else {
            const entries = kind === 'cluster' ? content?.clusters : content?.users
            openYamlEditor(
              kind,
              entries?.find((e) => e.name === name),
            )
          }
        }}
      >
        {t('kubeconfig.edit')}
      </Button>
      <Button
        size="sm"
        variant="danger"
        disabled={locked}
        title={locked ? t('kubeconfig.connectedLockHint') : undefined}
        onClick={() => setDeleting({ kind, name })}
      >
        {t('kubeconfig.delete')}
      </Button>
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-[860px] max-w-[95vw] flex-col gap-3">
        <DialogTitle>{t('kubeconfig.title')}</DialogTitle>
        <div className="flex items-center gap-2">
          <label htmlFor="kubeconfig-file" className="text-xs text-ink-2">
            {t('kubeconfig.targetFile')}
          </label>
          <Select
            id="kubeconfig-file"
            value={file}
            onChange={(e) => setFile(e.target.value)}
            className="min-w-0 flex-1"
          >
            {files.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </div>
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as Tab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList>
            <TabsTrigger value="contexts">{t('kubeconfig.tabs.contexts')}</TabsTrigger>
            <TabsTrigger value="clusters">{t('kubeconfig.tabs.clusters')}</TabsTrigger>
            <TabsTrigger value="users">{t('kubeconfig.tabs.users')}</TabsTrigger>
          </TabsList>
          <TabsContent value="contexts" className="flex min-h-0 flex-col gap-2 overflow-auto">
            <div>
              <Button size="sm" variant="secondary" onClick={() => openContextEditor()}>
                {t('kubeconfig.addContext')}
              </Button>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('kubeconfig.columns.name')}</TableHead>
                  <TableHead>{t('kubeconfig.columns.cluster')}</TableHead>
                  <TableHead>{t('kubeconfig.columns.user')}</TableHead>
                  <TableHead>{t('kubeconfig.columns.namespace')}</TableHead>
                  <TableHead>{t('kubeconfig.columns.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {content?.contexts.map((ctx) => {
                  const locked = ctx.name === activeContext
                  return (
                    <TableRow key={ctx.name}>
                      <TableCell>
                        <span className="mr-2">{ctx.name}</span>
                        {content.currentContext === ctx.name && (
                          <Badge variant="info">{t('kubeconfig.defaultBadge')}</Badge>
                        )}
                      </TableCell>
                      <TableCell>{ctx.cluster}</TableCell>
                      <TableCell>{ctx.user}</TableCell>
                      <TableCell>{ctx.namespace ?? '—'}</TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleSetDefault(ctx.name)}
                          >
                            {t('kubeconfig.setDefault')}
                          </Button>
                          {rowActions('context', ctx.name, locked)}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </TabsContent>
          <TabsContent value="clusters" className="flex min-h-0 flex-col gap-2 overflow-auto">
            <div>
              <Button size="sm" variant="secondary" onClick={() => openYamlEditor('cluster')}>
                {t('kubeconfig.addCluster')}
              </Button>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('kubeconfig.columns.name')}</TableHead>
                  <TableHead>{t('kubeconfig.columns.server')}</TableHead>
                  <TableHead>{t('kubeconfig.columns.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {content?.clusters.map((entry) => (
                  <TableRow key={entry.name}>
                    <TableCell>{entry.name}</TableCell>
                    <TableCell>{String(entry.server ?? '')}</TableCell>
                    <TableCell>{rowActions('cluster', entry.name, false)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TabsContent>
          <TabsContent value="users" className="flex min-h-0 flex-col gap-2 overflow-auto">
            <div>
              <Button size="sm" variant="secondary" onClick={() => openYamlEditor('user')}>
                {t('kubeconfig.addUser')}
              </Button>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('kubeconfig.columns.name')}</TableHead>
                  <TableHead>{t('kubeconfig.columns.user')}</TableHead>
                  <TableHead>{t('kubeconfig.columns.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {content?.users.map((entry) => (
                  <TableRow key={entry.name}>
                    <TableCell>{entry.name}</TableCell>
                    <TableCell>{userSummary(entry)}</TableCell>
                    <TableCell>{rowActions('user', entry.name, false)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TabsContent>
        </Tabs>
        {editing?.kind === 'context' && (
          <div className="rounded-lg border border-line bg-panel p-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="kubeconfig-ctx-name" className="mb-1 block text-xs text-ink-2">
                  {t('kubeconfig.columns.name')}
                </label>
                <Input
                  id="kubeconfig-ctx-name"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="kubeconfig-ctx-cluster" className="mb-1 block text-xs text-ink-2">
                  {t('kubeconfig.columns.cluster')}
                </label>
                <Select
                  id="kubeconfig-ctx-cluster"
                  value={editing.cluster}
                  onChange={(e) => setEditing({ ...editing, cluster: e.target.value })}
                  className="w-full"
                >
                  {content?.clusters.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor="kubeconfig-ctx-user" className="mb-1 block text-xs text-ink-2">
                  {t('kubeconfig.columns.user')}
                </label>
                <Select
                  id="kubeconfig-ctx-user"
                  value={editing.user}
                  onChange={(e) => setEditing({ ...editing, user: e.target.value })}
                  className="w-full"
                >
                  {content?.users.map((u) => (
                    <option key={u.name} value={u.name}>
                      {u.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor="kubeconfig-ctx-namespace" className="mb-1 block text-xs text-ink-2">
                  {t('kubeconfig.columns.namespace')}
                </label>
                <Input
                  id="kubeconfig-ctx-namespace"
                  value={editing.namespace}
                  onChange={(e) => setEditing({ ...editing, namespace: e.target.value })}
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" variant="primary" onClick={handleSaveContext}>
                {t('kubeconfig.save')}
              </Button>
            </div>
          </div>
        )}
        {editing?.kind !== 'context' && editing && (
          <div className="rounded-lg border border-line bg-panel p-3">
            <p className="mb-2 text-xs text-ink-2">{t('kubeconfig.editorYamlHint')}</p>
            <YamlEntryEditor initialValue={editing.initialYaml} editorRef={yamlEditorRef} />
            <div className="mt-3 flex justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" variant="primary" onClick={handleSaveYaml}>
                {t('kubeconfig.save')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => {
          if (!o) setDeleting(null)
        }}
        title={t('kubeconfig.delete')}
        description={t('kubeconfig.deleteConfirm', { name: deleting?.name ?? '' })}
        onConfirm={handleDelete}
      />
    </Dialog>
  )
}
