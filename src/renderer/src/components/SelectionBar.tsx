import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useT } from '../store/i18n'
import { Button } from './ui/button'

/** The bulk-selection bar: selected count, the actions, and a clear button. */
export function SelectionBar({
  count,
  onClear,
  children,
}: {
  count: number
  onClear: () => void
  children?: ReactNode
}) {
  const t = useT()
  return (
    <div className="flex items-center gap-2 border-b border-line bg-active px-4 py-1.5">
      <span className="text-xs font-medium text-ink">{t('table.selectedCount', { count })}</span>
      {children}
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={t('table.clearSelection')}
        onClick={onClear}
        className="ml-auto"
      >
        <X className="h-3 w-3" />
      </Button>
    </div>
  )
}
