import { Box } from 'lucide-react'
import { useT } from '../store/i18n'
import { Select } from './ui/select'

/**
 * Container picker shown in the pod detail header. The selection is stored
 * on the active tab so all container-level views (logs, terminal, port-forward)
 * share the same container.
 */
export function ContainerSelector({
  containers,
  value,
  onChange,
}: {
  containers: string[]
  value: string | undefined
  onChange: (container: string | undefined) => void
}) {
  const t = useT()
  if (containers.length <= 1) return null
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Box className="h-3.5 w-3.5 text-ink-2" />
      <Select
        aria-label={t('container.select')}
        value={value ?? containers[0]}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 max-w-48"
      >
        {containers.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </Select>
    </div>
  )
}
