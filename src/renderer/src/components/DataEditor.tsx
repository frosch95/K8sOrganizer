import { useQueryClient } from '@tanstack/react-query'

import { Eye, EyeOff, Inbox, Plus, Save, Trash2 } from 'lucide-react'

import { useEffect, useState } from 'react'

import { stringify as stringifyYaml } from 'yaml'

import { type DataEntry, dataToEntries, entriesToData, validateEntries } from '../lib/keyvalue'
import { base64Decode, base64Encode, isValidBase64 } from '../lib/secret'
import { useT } from '../store/i18n'

import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { EmptyState } from './ui/empty-state'
import { ErrorMessage } from './ui/error-message'
import { Input } from './ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

/** A form row: a data entry, a stable local id, encoding state, and new/edit state. */
interface Row extends DataEntry {
  id: string
  /** Secrets only: true while the textarea shows the plaintext (decoded) value. */
  decoded: boolean
  /** True for entries added in this session; their key is editable. Loaded keys are read-only. */
  isNew: boolean
}

const toRows = (list: DataEntry[]): Row[] =>
  list.map((e) => ({ ...e, id: crypto.randomUUID(), decoded: false, isNew: false }))

/** Auto-grow row count for a multiline value, clamped to a readable range. */
const rowsFor = (value: string): number => Math.min(16, Math.max(2, value.split('\n').length))

/**
 * Form editor for the `data` map of a ConfigMap or Secret. Rendered as a
 * bordered key/value grid: one column header, then one row per entry with a
 * mono key input, a soft-wrapping auto-growing textarea (multiline values),
 * and an actions cell. Secrets add a per-field toggle to show/edit the value
 * decoded (plaintext) or encoded (base64); saving always writes base64 into
 * `data`. Saves via server-side apply of the full updated resource YAML.
 */
export function DataEditor({
  resource,
  secret = false,
}: {
  resource: Record<string, unknown>
  secret?: boolean
}) {
  const t = useT()
  const queryClient = useQueryClient()
  const [entries, setEntries] = useState<Row[]>(() => toRows(dataToEntries(resource.data)))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Reset the form when another resource is selected.
  useEffect(() => {
    setEntries(toRows(dataToEntries(resource.data)))
    setSaved(false)
    setError(null)
  }, [resource])

  const extraKey = secret ? 'stringData' : 'binaryData'
  const hasExtra = !!resource[extraKey] && Object.keys(resource[extraKey] as object).length > 0
  const extraNote = secret ? t('secret.stringDataNote') : t('configmap.binaryDataNote')

  const updateEntry = (id: string, patch: Partial<Row>) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)))
    setSaved(false)
  }

  const toggleEncoding = (row: Row) => {
    if (!row.decoded) {
      const plain = base64Decode(row.value)
      if (plain === null) {
        setError(t('secret.invalidBase64'))
        return
      }
      setError(null)
      updateEntry(row.id, { value: plain, decoded: true })
    } else {
      updateEntry(row.id, { value: base64Encode(row.value), decoded: false })
    }
  }

  const validationError = validateEntries(entries)
  const errorKey = validationError
    ? validationError.type === 'emptyKey'
      ? t('configmap.emptyKey')
      : validationError.type === 'invalidKey'
        ? t('configmap.invalidKey', { key: validationError.key })
        : t('configmap.duplicateKey', { key: validationError.key })
    : null
  const badKey = validationError && 'key' in validationError ? validationError.key : null

  const save = async () => {
    if (validationError) return
    if (secret && entries.some((e) => !e.decoded && !isValidBase64(e.value))) {
      setError(t('secret.invalidBase64'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      const data = entriesToData(
        secret
          ? entries.map((e) => ({ key: e.key, value: e.decoded ? base64Encode(e.value) : e.value }))
          : entries,
      )
      const next: Record<string, unknown> = { ...resource }
      if (data) next.data = data
      else delete next.data
      await window.k8sorganizer.applyYaml(stringifyYaml(next))
      await queryClient.invalidateQueries({ queryKey: ['resource'] })
      await queryClient.invalidateQueries({ queryKey: ['resources'] })
      // After saving, show the canonical (encoded) form again.
      setEntries((prev) => prev.map((e) => ({ ...e, decoded: false })))
      setSaved(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const addEntry = () => {
    setEntries((prev) => [
      ...prev,
      { id: crypto.randomUUID(), key: '', value: '', decoded: false, isNew: true },
    ])
    setSaved(false)
  }

  const removeEntry = (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id))
    setSaved(false)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <span className="text-xs text-ink-2 tabular">
          {t('table.items', { count: entries.length })}
        </span>
        {hasExtra && <Badge variant="info">{extraNote}</Badge>}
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
        <div className="border-b border-line bg-error/10 px-4 py-2">
          {errorKey ? (
            <p className="text-xs text-error">{errorKey}</p>
          ) : error ? (
            <ErrorMessage message={error} />
          ) : null}
        </div>
      )}
      <div className="flex-1 overflow-auto p-4">
        {entries.length === 0 ? (
          <div className="flex h-full flex-col">
            <EmptyState
              icon={Inbox}
              title={t('configmap.empty')}
              description={t('configmap.emptyDesc')}
            />
            <Button variant="secondary" size="sm" className="mt-3 self-start" onClick={addEntry}>
              <Plus className="h-3.5 w-3.5" />
              {t('configmap.addEntry')}
            </Button>
          </div>
        ) : (
          <>
            <div className="overflow-hidden rounded-xl border border-line bg-app">
              {entries.map((entry) => {
                const isBad = badKey !== null && entry.key === badKey
                return (
                  <div key={entry.id} className="border-b border-line px-3 py-2.5 last:border-0">
                    {/* Key on top: read-only for existing entries, editable input for new ones. */}
                    <div className="flex items-center gap-2">
                      {entry.isNew ? (
                        <Input
                          value={entry.key}
                          onChange={(e) => updateEntry(entry.id, { key: e.target.value })}
                          placeholder={t('configmap.key')}
                          aria-label={t('configmap.key')}
                          aria-invalid={isBad}
                          className={`h-7 w-64 font-mono ${isBad ? 'border-error/60 ring-1 ring-error/40' : ''}`}
                        />
                      ) : (
                        <span
                          title={entry.key}
                          className={`flex h-7 max-w-72 items-center truncate rounded-md px-2 font-mono text-xs text-ink ${
                            isBad ? 'bg-error/10 ring-1 ring-error/40' : ''
                          }`}
                        >
                          {entry.key}
                        </span>
                      )}
                      <div className="ml-auto flex items-center gap-1">
                        {secret && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={
                                  entry.decoded ? t('secret.showEncoded') : t('secret.showDecoded')
                                }
                                onClick={() => toggleEncoding(entry)}
                              >
                                {entry.decoded ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {entry.decoded ? t('secret.showEncoded') : t('secret.showDecoded')}
                            </TooltipContent>
                          </Tooltip>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t('configmap.removeEntry')}
                          onClick={() => removeEntry(entry.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    {/* Value underneath, never soft-wrapped (values are often JSON). */}
                    <textarea
                      value={entry.value}
                      onChange={(e) => updateEntry(entry.id, { value: e.target.value })}
                      rows={rowsFor(entry.value)}
                      wrap="off"
                      aria-label={t('configmap.value')}
                      spellCheck={false}
                      className="mt-2 w-full resize-none overflow-x-auto whitespace-pre rounded-md border border-line bg-panel px-2.5 py-1.5 font-mono text-xs leading-relaxed text-ink transition-colors hover:border-ink-3/60"
                    />
                  </div>
                )
              })}
            </div>
            <Button variant="secondary" size="sm" className="mt-3" onClick={addEntry}>
              <Plus className="h-3.5 w-3.5" />
              {t('configmap.addEntry')}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
