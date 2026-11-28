import { useQueryClient } from '@tanstack/react-query'

import { Inbox, Plus, Save, Trash2 } from 'lucide-react'

import { useEffect, useState } from 'react'

import { stringify as stringifyYaml } from 'yaml'

import { type DataEntry, dataToEntries, entriesToData, validateEntries } from '../lib/configmap'
import { useT } from '../store/i18n'

import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { EmptyState } from './ui/empty-state'
import { Input } from './ui/input'

/**
 * Form editor for a ConfigMap's `data` map. Saves via server-side apply
 * of the full updated resource YAML (same path as the YAML editor).
 */
/** A form row: a data entry plus a stable local id for React keys. */
type Row = DataEntry & { id: string }

const toRows = (list: DataEntry[]): Row[] => list.map((e) => ({ ...e, id: crypto.randomUUID() }))

export function ConfigMapDataEditor({ resource }: { resource: Record<string, unknown> }) {
  const t = useT()
  const queryClient = useQueryClient()
  const [entries, setEntries] = useState<Row[]>(() => toRows(dataToEntries(resource.data)))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Reset the form when another ConfigMap is selected.
  useEffect(() => {
    setEntries(toRows(dataToEntries(resource.data)))
    setSaved(false)
    setError(null)
  }, [resource])

  const hasBinaryData =
    !!resource.binaryData && Object.keys(resource.binaryData as object).length > 0

  const updateEntry = (id: string, patch: Partial<DataEntry>) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)))
    setSaved(false)
  }

  const validationError = validateEntries(entries)
  const errorKey = validationError
    ? validationError.type === 'emptyKey'
      ? t('configmap.emptyKey')
      : validationError.type === 'invalidKey'
        ? t('configmap.invalidKey', { key: validationError.key })
        : t('configmap.duplicateKey', { key: validationError.key })
    : null

  const save = async () => {
    if (validationError) return
    setSaving(true)
    setError(null)
    try {
      const next: Record<string, unknown> = { ...resource }
      const data = entriesToData(entries)
      if (data) next.data = data
      else delete next.data
      await window.k8sorganizer.applyYaml(stringifyYaml(next))
      await queryClient.invalidateQueries({ queryKey: ['resource'] })
      await queryClient.invalidateQueries({ queryKey: ['resources'] })
      setSaved(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <span className="text-xs text-ink-2 tabular">
          {t('table.items', { count: entries.length })}
        </span>
        {hasBinaryData && (
          <Badge variant="info">{t('configmap.binaryDataNote')}</Badge>
        )}
        <div className="ml-auto flex items-center gap-2">
          {saved && <Badge variant="ok">{t('configmap.saved')}</Badge>}
          <Button
            variant="primary"
            size="sm"
            onClick={() => void save()}
            disabled={saving || !!validationError}
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? t('configmap.saving') : t('configmap.save')}
          </Button>
        </div>
      </div>
      {(errorKey || error) && (
        <p className="border-b border-line bg-error/10 px-4 py-2 text-xs text-error">
          {errorKey ?? (error ? t('common.error', { message: error }) : null)}
        </p>
      )}
      <div className="flex-1 overflow-auto p-4">
        {entries.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={t('configmap.empty')}
            description={t('configmap.emptyDesc')}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-start gap-2 rounded-md border border-line bg-panel p-3"
              >
                <div className="flex w-56 flex-col gap-1">
                  <label
                    htmlFor={`cm-key-${entry.id}`}
                    className="text-[10px] font-semibold uppercase tracking-wider text-ink-2"
                  >
                    {t('configmap.key')}
                  </label>
                  <Input
                    id={`cm-key-${entry.id}`}
                    value={entry.key}
                    onChange={(e) => updateEntry(entry.id, { key: e.target.value })}
                  />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <label
                    htmlFor={`cm-value-${entry.id}`}
                    className="text-[10px] font-semibold uppercase tracking-wider text-ink-2"
                  >
                    {t('configmap.value')}
                  </label>
                  <textarea
                    id={`cm-value-${entry.id}`}
                    value={entry.value}
                    onChange={(e) => updateEntry(entry.id, { value: e.target.value })}
                    wrap="off"
                    rows={Math.min(12, Math.max(2, entry.value.split('\n').length))}
                    className="w-full overflow-x-auto whitespace-pre rounded-md border border-line bg-app px-2.5 py-1.5 font-mono text-xs text-ink focus-visible:outline-2 focus-visible:outline-accent"
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="mt-4 shrink-0"
                  aria-label={t('configmap.removeEntry')}
                  onClick={() => {
                    setEntries((prev) => prev.filter((e) => e.id !== entry.id))
                    setSaved(false)
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="mt-3"
          onClick={() => {
            setEntries((prev) => [...prev, { id: crypto.randomUUID(), key: '', value: '' }])
            setSaved(false)
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          {t('configmap.addEntry')}
        </Button>
      </div>
    </div>
  )
}
