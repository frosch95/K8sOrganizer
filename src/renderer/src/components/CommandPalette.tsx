import type { KubeContextInfo, ResourceType } from '@shared/ipc'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../store/i18n'
import { useThemeStore } from '../store/theme'
import { useUiStore } from '../store/ui'
import { RESOURCE_GROUPS } from './Sidebar'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from './ui/command'
import { Dialog, DialogContent } from './ui/dialog'

export function CommandPalette({ contexts }: { contexts: KubeContextInfo[] }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const setSelectedResourceType = useUiStore((s) => s.setSelectedResourceType)
  const setSelectedContext = useUiStore((s) => s.setSelectedContext)
  const setConnection = useUiStore((s) => s.setConnection)
  const selectedResourceType = useUiStore((s) => s.selectedResourceType)
  const startDraft = useUiStore((s) => s.startDraft)
  const toggleTheme = useThemeStore((s) => s.toggle)

  // Global hotkey: Ctrl+K / Cmd+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      }
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    // Opened from the application menu (View > Command Palette).
    const onMenuOpen = () => setOpen(true)
    window.addEventListener('k8s:open-palette', onMenuOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('k8s:open-palette', onMenuOpen)
    }
  }, [])

  const run = (action: () => void) => {
    action()
    setOpen(false)
  }

  const connect = (name: string) =>
    run(() => {
      setSelectedContext(name)
      window.k8sorganizer
        .connect(name)
        .then(setConnection)
        .catch((err) => console.error('Connect failed:', err))
    })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        hideClose
        className="top-[15%] w-[480px] translate-y-0 overflow-hidden p-0"
        onOpenAutoFocus={(e) => {
          // Radix moves focus to the dialog content on open; keep it on the
          // cmdk input so ArrowUp/ArrowDown/Enter navigate the results.
          e.preventDefault()
          inputRef.current?.focus()
        }}
      >
        <Command loop>
          <CommandInput ref={inputRef} autoFocus placeholder={t('palette.placeholder')} />
          <CommandList>
            <CommandEmpty>{t('palette.noResults')}</CommandEmpty>
            <CommandGroup heading={t('palette.navigate')}>
              {RESOURCE_GROUPS.flatMap((g) => g.types).map(({ type, label }) => (
                <CommandItem
                  key={type}
                  value={`navigate ${label}`}
                  onSelect={() => run(() => setSelectedResourceType(type as ResourceType))}
                >
                  {label}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading={t('sidebar.clusters')}>
              {contexts.map((ctx) => (
                <CommandItem
                  key={ctx.name}
                  value={`cluster ${ctx.name}`}
                  onSelect={() => connect(ctx.name)}
                >
                  {ctx.name}
                  {ctx.current ? t('palette.currentSuffix') : ''}
                </CommandItem>
              ))}
            </CommandGroup>
            {selectedResourceType !== 'nodes' && !selectedResourceType.startsWith('cr:') && (
              <CommandGroup heading={t('palette.actions')}>
                <CommandItem value={`new ${selectedResourceType}`} onSelect={() => run(startDraft)}>
                  {t('palette.newResource', { type: selectedResourceType })}
                </CommandItem>
              </CommandGroup>
            )}
            <CommandGroup heading={t('palette.view')}>
              <CommandItem value="view toggle theme" onSelect={() => run(toggleTheme)}>
                {t('palette.toggleTheme')}
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading={t('palette.shortcuts')}>
              {(
                [
                  ['Ctrl+K', 'palette.sc.openPalette'],
                  ['Ctrl+S', 'palette.sc.apply'],
                  ['↑/↓', 'palette.sc.navigate'],
                  ['Enter', 'palette.sc.open'],
                  ['Space', 'palette.sc.selectRow'],
                  ['Shift+↑/↓', 'palette.sc.rangeSelect'],
                  ['Esc', 'palette.sc.close'],
                ] as const
              ).map(([keys, key]) => (
                <CommandItem
                  key={key}
                  value={`shortcut ${keys}`}
                  disabled
                  className="cursor-default opacity-70"
                >
                  <span className="font-mono text-[11px] text-ink-2">{keys}</span>
                  <span className="ml-2">{t(key as never)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
