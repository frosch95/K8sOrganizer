import { Box } from 'lucide-react'
import { useT } from '../store/i18n'
import { Select } from './ui/select'

/** Container selector for the pod views (logs, terminal, port-forward). */
export function ContainerSelector({
  containers,
  value,
  onChange,
}: {
  containers: string[]
  value: string
  onChange: (container: string) => void
}) {
  const t = useT()
  if (containers.length <= 1) return null
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Box className="h-3.5 w-3.5 text-ink-2" />
      <Select
        aria-label={t('logs.container')}
        value={value}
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
