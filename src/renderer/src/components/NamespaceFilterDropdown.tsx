import { ChevronDown, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useT } from '../store/i18n'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Input } from './ui/input'

/**
 * Namespace multi-select dropdown ("All namespaces" / one / "N namespaces").
 * With `searchable`, a text filter narrows the list (used by the resource
 * table); otherwise the full list is shown (used by the Helm list).
 */
export function NamespaceFilterDropdown({
  namespaces,
  selected,
  onToggle,
  onClear,
  searchable = false,
}: {
  namespaces: string[]
  selected: string[]
  onToggle: (ns: string) => void
  onClear: () => void
  searchable?: boolean
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return namespaces
    return namespaces.filter((ns) => ns.toLowerCase().includes(q))
  }, [namespaces, query])

  return (
    <DropdownMenu onOpenChange={(open) => !open && setQuery('')}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="md"
          aria-label={t('table.filterByNamespace')}
          className="gap-1.5 px-2.5 font-normal"
        >
          <span className="max-w-48 truncate">
            {selected.length === 0
              ? t('table.allNamespaces')
              : selected.length === 1
                ? `${t('table.namespace')}: ${selected[0]}`
                : t('table.nNamespaces', { count: selected.length })}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-2" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {searchable ? (
          <div className="sticky top-0 z-10 bg-elevated px-1 pb-1">
            <DropdownMenuLabel className="px-1 pb-1 pt-1">
              {t('table.namespaces')}
            </DropdownMenuLabel>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-ink-3" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  // Keep typing from triggering the menu's typeahead; Escape
                  // still closes the dropdown.
                  if (e.key !== 'Escape') e.stopPropagation()
                }}
                placeholder={t('table.filterNamespaces')}
                aria-label={t('table.filterNamespaces')}
                className="h-7 pl-7"
              />
            </div>
          </div>
        ) : (
          <DropdownMenuLabel>{t('table.namespaces')}</DropdownMenuLabel>
        )}
        <DropdownMenuCheckboxItem
          checked={selected.length === 0}
          onCheckedChange={onClear}
          onSelect={(event) => event.preventDefault()}
        >
          {t('table.allNamespaces')}
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {filtered.map((ns) => (
          <DropdownMenuCheckboxItem
            key={ns}
            checked={selected.includes(ns)}
            onCheckedChange={() => onToggle(ns)}
            onSelect={(event) => event.preventDefault()}
          >
            {ns}
          </DropdownMenuCheckboxItem>
        ))}
        {searchable && filtered.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-ink-2">{t('table.noMatchingNamespaces')}</p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
