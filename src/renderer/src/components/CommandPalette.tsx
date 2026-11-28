import type { KubeContextInfo, ResourceType } from '@shared/ipc'
import { useEffect, useState } from 'react'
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
  const [open, setOpen] = useState(false)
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
    return () => window.removeEventListener('keydown', onKey)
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
      <DialogContent className="top-[15%] w-[480px] translate-y-0 p-0">
        <Command>
          <CommandInput placeholder="Type a command or search..." />
          <CommandList>
            <CommandEmpty>No results.</CommandEmpty>
            <CommandGroup heading="Navigate">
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
            <CommandGroup heading="Clusters">
              {contexts.map((ctx) => (
                <CommandItem
                  key={ctx.name}
                  value={`cluster ${ctx.name}`}
                  onSelect={() => connect(ctx.name)}
                >
                  {ctx.name}
                  {ctx.current ? ' (current)' : ''}
                </CommandItem>
              ))}
            </CommandGroup>
            {selectedResourceType !== 'nodes' && !selectedResourceType.startsWith('cr:') && (
              <CommandGroup heading="Actions">
                <CommandItem value={`new ${selectedResourceType}`} onSelect={() => run(startDraft)}>
                  New {selectedResourceType}
                </CommandItem>
              </CommandGroup>
            )}
            <CommandGroup heading="View">
              <CommandItem value="view toggle theme" onSelect={() => run(toggleTheme)}>
                Toggle light/dark theme
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
