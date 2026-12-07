import type { NamespaceContentCount } from '@shared/ipc'
import { useT } from '../store/i18n'

/** Kind → object count list inside a namespace (delete confirmations). */
export function NamespaceContentList({ contents }: { contents: NamespaceContentCount[] }) {
  const t = useT()
  if (contents.length === 0) return null
  return (
    <ul className="mt-1 max-h-40 overflow-y-auto rounded-md border border-line bg-panel px-2 py-1 text-xs">
      {contents.map((c) => (
        <li key={c.resourceType} className="flex justify-between gap-4 py-0.5">
          <span className="truncate text-ink">{c.kind}</span>
          <span className="shrink-0 tabular text-ink-2">
            {t('detail.deleteNamespaceContentCount', { count: c.count })}
          </span>
        </li>
      ))}
    </ul>
  )
}
