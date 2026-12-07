import type { KubeContextInfo, ResourceType } from '@shared/ipc'

import { Search } from 'lucide-react'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { nextPaletteCursor, type PaletteNavigationKey } from '../lib/command-palette-navigation'
import { useT } from '../store/i18n'
import { useThemeStore } from '../store/theme'
import { useUiStore } from '../store/ui'
import { RESOURCE_GROUPS } from './Sidebar'
import { Dialog, DialogContent } from './ui/dialog'

type Group = 'navigate' | 'clusters' | 'actions' | 'view'

interface PaletteItem {
  id: string
  group: Group
  label: string
  keywords: string
  action: () => void
}

const SHORTCUTS: [string, string][] = [
  ['Ctrl+K', 'palette.sc.openPalette'],
  ['Ctrl+S', 'palette.sc.apply'],
  ['↑/↓', 'palette.sc.navigate'],
  ['Enter', 'palette.sc.open'],
  ['Space', 'palette.sc.selectRow'],
  ['Shift+↑/↓', 'palette.sc.rangeSelect'],
  ['Esc', 'palette.sc.close'],
]

/**
 * Command palette (Ctrl+K). A plain listbox inside a dialog — no cmdk — so
 * filtering, arrow-key navigation, and Enter-to-activate are fully under our
 * control. Items are grouped; typing filters across all groups.
 */
export function CommandPalette({ contexts }: { contexts: KubeContextInfo[] }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const setSelectedResourceType = useUiStore((s) => s.setSelectedResourceType)
  const setSelectedContext = useUiStore((s) => s.setSelectedContext)
  const setConnection = useUiStore((s) => s.setConnection)
  const selectedResourceType = useUiStore((s) => s.selectedResourceType)
  const startDraft = useUiStore((s) => s.startDraft)
  const toggleTheme = useThemeStore((s) => s.toggle)

  // Global hotkey: Ctrl+K / Cmd+K, plus open from the application menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      }
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    const onMenuOpen = () => setOpen(true)
    window.addEventListener('k8s:open-palette', onMenuOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('k8s:open-palette', onMenuOpen)
    }
  }, [])

  const connect = useCallback(
    (name: string) => {
      setSelectedContext(name)
      window.k8sorganizer
        .connect(name)
        .then(setConnection)
        .catch((err) => console.error('Connect failed:', err))
    },
    [setSelectedContext, setConnection],
  )

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = []
    for (const g of RESOURCE_GROUPS) {
      for (const ty of g.types) {
        list.push({
          id: `nav-${ty.type}`,
          group: 'navigate',
          label: ty.label,
          keywords: ty.type,
          action: () => setSelectedResourceType(ty.type as ResourceType),
        })
      }
    }
    for (const c of contexts) {
      list.push({
        id: `ctx-${c.name}`,
        group: 'clusters',
        label: c.current ? `${c.name}${t('palette.currentSuffix')}` : c.name,
        keywords: c.name,
        action: () => connect(c.name),
      })
    }
    if (selectedResourceType !== 'nodes' && !selectedResourceType.startsWith('cr:')) {
      list.push({
        id: 'new',
        group: 'actions',
        label: t('palette.newResource', { type: selectedResourceType }),
        keywords: 'new create',
        action: () => startDraft(),
      })
    }
    list.push({
      id: 'analysis',
      group: 'view',
      label: t('analysis.title'),
      keywords: 'analysis analyse analyze',
      action: () => useUiStore.getState().setView('analysis'),
    })
    list.push({
      id: 'theme',
      group: 'view',
      label: t('palette.toggleTheme'),
      keywords: 'theme dark light toggle',
      action: () => toggleTheme(),
    })
    return list
    // t is stable per locale; include it so labels refresh on locale change.
  }, [contexts, selectedResourceType, t, setSelectedResourceType, startDraft, toggleTheme, connect])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (i) => i.label.toLowerCase().includes(q) || i.keywords.toLowerCase().includes(q),
    )
  }, [items, query])

  // Keep the cursor option scrolled into view. `cursor`/`filtered` re-run this
  // when the highlight moves or the list changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll on cursor/filtered change
  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [cursor, open, filtered])

  const run = (action: () => void) => {
    action()
    setOpen(false)
    setQuery('')
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (filtered.length === 0) return

    const navigationKeys: PaletteNavigationKey[] = ['ArrowDown', 'ArrowUp', 'Home', 'End']
    if (navigationKeys.includes(e.key as PaletteNavigationKey)) {
      e.preventDefault()
      const next = nextPaletteCursor(
        cursor,
        filtered.length,
        e.key as PaletteNavigationKey,
        e.target === inputRef.current,
      )
      setCursor(next)
      listRef.current?.querySelector<HTMLElement>(`#palette-opt-${next}`)?.focus()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const item = filtered[cursor]
      if (item) run(item.action)
    } else if (e.key === ' ' && e.target !== inputRef.current) {
      e.preventDefault()
      const item = filtered[cursor]
      if (item) run(item.action)
    }
  }

  const groupHeading = (g: Group): string => {
    if (g === 'navigate') return t('palette.navigate')
    if (g === 'clusters') return t('sidebar.clusters')
    if (g === 'actions') return t('palette.actions')
    return t('palette.view')
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          setQuery('')
          setCursor(0)
        }
      }}
    >
      <DialogContent
        hideClose
        className="top-[15%] w-[480px] translate-y-0 overflow-hidden p-0"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          inputRef.current?.focus()
        }}
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search className="h-4 w-4 shrink-0 text-ink-2" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setCursor(0)
            }}
            placeholder={t('palette.placeholder')}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-listbox"
            aria-activedescendant={filtered[cursor] ? `palette-opt-${cursor}` : undefined}
            className="w-full bg-transparent py-3 text-sm text-ink placeholder:text-ink-2 focus:outline-none"
          />
        </div>
        <div
          ref={listRef}
          id="palette-listbox"
          role="listbox"
          aria-label={t('palette.placeholder')}
          className="max-h-72 overflow-auto p-1"
        >
          {filtered.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-ink-2">{t('palette.noResults')}</p>
          )}
          {filtered.map((item, i) => {
            const showHeading = i === 0 || filtered[i - 1].group !== item.group
            return (
              <Fragment key={item.id}>
                {showHeading && (
                  <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-2 first:pt-1">
                    {groupHeading(item.group)}
                  </p>
                )}
                <div
                  id={`palette-opt-${i}`}
                  role="option"
                  aria-selected={cursor === i}
                  tabIndex={cursor === i ? 0 : -1}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => run(item.action)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation()
                      e.preventDefault()
                      run(item.action)
                    }
                  }}
                  className={`cursor-pointer rounded-md px-2 py-1.5 text-xs text-ink ${
                    cursor === i ? 'bg-hover' : ''
                  }`}
                >
                  {item.label}
                </div>
              </Fragment>
            )
          })}
          <p className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
            {t('palette.shortcuts')}
          </p>
          <div className="px-2 pb-2">
            {SHORTCUTS.map(([keys, key]) => (
              <div
                key={key}
                className="flex cursor-default items-center py-0.5 text-xs text-ink-2 opacity-70"
              >
                <span className="w-16 font-mono text-[11px] text-ink-3">{keys}</span>
                <span>{t(key as never)}</span>
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
