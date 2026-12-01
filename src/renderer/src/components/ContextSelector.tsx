import type { KubeContextInfo } from '@shared/ipc'

import { ChevronDown, Loader2, Search, WifiOff } from 'lucide-react'

import { useEffect, useMemo, useRef, useState } from 'react'

import { useT } from '../store/i18n'

import { Badge } from './ui/badge'
import { Input } from './ui/input'

interface ContextSelectorProps {
  contexts: KubeContextInfo[]
  activeContext: string | null
  connectingContext: string | null
  connectError: { context: string; message: string } | null
  onConnect: (name: string) => void
}

/**
 * Compact, searchable cluster picker for the sidebar. Shows the active
 * context as a trigger button; opening it reveals a filter input and a
 * scrollable list so the control stays usable with dozens of contexts.
 */
export function ContextSelector({
  contexts,
  activeContext,
  connectingContext,
  connectError,
  onConnect,
}: ContextSelectorProps) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef(new Map<number, HTMLButtonElement | null>(new Map()))

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return contexts
    return contexts.filter((c) => c.name.toLowerCase().includes(q))
  }, [contexts, query])

  // Reset cursor when the query changes (done in the change handler below).

  // Close on outside click.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  // Keep the cursor item scrolled into view. `open` re-runs this after the
  // dropdown mounts so the first item is scrolled into view on open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll on open
  useEffect(() => {
    itemRefs.current.get(cursor)?.scrollIntoView({ block: 'nearest' })
  }, [cursor, open])

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (filtered.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setCursor((c) => Math.min(filtered.length - 1, c + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => Math.max(0, c - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const ctx = filtered[cursor]
      if (ctx) {
        onConnect(ctx.name)
        setOpen(false)
        setQuery('')
      }
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    }
  }

  const triggerLabel = activeContext ?? t('sidebar.selectCluster')
  const failedContext = connectError?.context ?? null

  return (
    <div ref={rootRef} className="relative">
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`flex h-8 w-full items-center gap-2 rounded-md border px-2.5 text-xs transition-colors ${
          open
            ? 'border-line-strong bg-hover text-ink'
            : 'border-line bg-elevated text-ink hover:border-line-strong hover:bg-hover'
        }`}
      >
        {connectingContext ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-accent" />
        ) : (
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              activeContext ? 'bg-ok' : failedContext ? 'bg-error' : 'bg-ink-3'
            }`}
          />
        )}
        <span className="truncate font-medium">{triggerLabel}</span>
        {activeContext && connectingContext === activeContext && (
          <span className="ml-auto shrink-0 text-[11px] text-ink-2">{t('sidebar.connecting')}</span>
        )}
        {!connectingContext && contexts.length > 1 && (
          <span className="ml-auto shrink-0 text-[10px] tabular text-ink-3">{contexts.length}</span>
        )}
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-ink-2 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Error banner (shown below trigger when a connect failed) */}
      {failedContext && !open && (
        <div className="mt-1 flex items-center gap-1.5 rounded-md bg-error/10 px-2 py-1 text-[11px] text-error ring-1 ring-inset ring-error/25">
          <WifiOff className="h-3 w-3 shrink-0" />
          <span className="truncate">{t('sidebar.connectFailed')}</span>
          <button
            type="button"
            onClick={() => onConnect(failedContext)}
            className="ml-auto shrink-0 rounded px-1 py-0.5 font-medium underline-offset-2 hover:underline"
          >
            {t('sidebar.retry')}
          </button>
        </div>
      )}

      {/* Dropdown */}
      {open && (
        <div
          className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-line bg-elevated shadow-popover"
          role="listbox"
          aria-label={t('sidebar.clusters')}
          onKeyDown={onListKeyDown}
        >
          {/* Search */}
          {contexts.length > 4 && (
            <div className="border-b border-line p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-ink-3" />
                <Input
                  autoFocus
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setCursor(0)
                  }}
                  placeholder={t('sidebar.filterContexts')}
                  className="h-7 pl-7"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="context-listbox"
                  aria-activedescendant={`context-option-${cursor}`}
                />
              </div>
            </div>
          )}
          {/* List */}
          <div
            ref={listRef}
            id="context-listbox"
            className="max-h-56 overflow-y-auto p-1"
            role="presentation"
          >
            {filtered.length === 0 && (
              <p className="px-2 py-4 text-center text-xs text-ink-2">
                {t('sidebar.noMatchingContexts')}
              </p>
            )}
            {filtered.map((ctx, i) => {
              const active = activeContext === ctx.name
              const isConnecting = connectingContext === ctx.name
              const failed = connectError?.context === ctx.name
              return (
                <button
                  key={ctx.name}
                  id={`context-option-${i}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  ref={(el) => {
                    if (el) itemRefs.current.set(i, el)
                    else itemRefs.current.delete(i)
                  }}
                  tabIndex={-1}
                  onClick={() => {
                    onConnect(ctx.name)
                    setOpen(false)
                    setQuery('')
                  }}
                  onMouseEnter={() => setCursor(i)}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-ink outline-none ${
                    active ? 'bg-active' : cursor === i ? 'bg-hover' : ''
                  }`}
                >
                  {isConnecting ? (
                    <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin text-accent" />
                  ) : (
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        active ? 'bg-ok' : failed ? 'bg-error' : 'bg-ink-3'
                      }`}
                    />
                  )}
                  <span className="truncate">{ctx.name}</span>
                  {isConnecting && (
                    <span className="ml-auto shrink-0 text-[10px] text-ink-2">
                      {t('sidebar.connecting')}
                    </span>
                  )}
                  {!isConnecting && ctx.current && (
                    <Badge variant="info" className="ml-auto shrink-0">
                      {t('sidebar.current')}
                    </Badge>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
