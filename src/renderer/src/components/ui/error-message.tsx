import { ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react'

import { useState } from 'react'

import { mapError } from '../../lib/errors'
import { useT } from '../../store/i18n'

/**
 * Hybrid error display: plain-language summary from the mapped category,
 * with the raw API message expandable on demand. Used wherever cluster
 * operations can fail.
 */
export function ErrorMessage({
  message,
  className = '',
}: {
  message: string
  className?: string
}) {
  const t = useT()
  const [expanded, setExpanded] = useState(false)
  const mapped = mapError(message)

  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <p className="flex items-center gap-1.5 text-xs text-error">
        <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
        <span>{t(mapped.summary as never, mapped.vars)}</span>
      </p>
      {mapped.raw !== mapped.summary && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-0.5 self-start text-[11px] text-ink-3 underline-offset-2 hover:text-ink-2 hover:underline"
        >
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          {expanded ? t('errors.hideDetails' as never) : t('errors.showDetails' as never)}
        </button>
      )}
      {expanded && (
        <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-error/5 p-2 font-mono text-[10px] leading-relaxed text-ink-2 ring-1 ring-inset ring-error/15">
          {mapped.raw}
        </pre>
      )}
    </div>
  )
}
