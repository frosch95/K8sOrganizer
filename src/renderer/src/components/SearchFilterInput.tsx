import { Search, X } from 'lucide-react'
import { useT } from '../store/i18n'
import { Button } from './ui/button'
import { Input } from './ui/input'

/** Name search input with a clear button, shared by the list views. */
export function SearchFilterInput({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const t = useT()
  return (
    <div className="relative w-60">
      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-2" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('table.filterByName')}
        aria-label={t('table.filterByName')}
        className="pl-7 pr-6"
      />
      {value && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t('table.clearNameFilter')}
          onClick={() => onChange('')}
          className="absolute right-1 top-1/2 -translate-y-1/2"
        >
          <X className="h-3 w-3" />
        </Button>
      )}
    </div>
  )
}
