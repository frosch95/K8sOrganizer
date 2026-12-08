import { X } from 'lucide-react'

import type { BulkOperation } from '../lib/bulk'
import { useT } from '../store/i18n'

/**
 * Progress, result and per-item failures (with retry) of a bulk action. The
 * result line can be closed with its X button, which also clears the failures.
 */
export function BulkStatus<T>({ bulk }: { bulk: BulkOperation<T> }) {
  const t = useT()
  const { running, progress, result, failures } = bulk
  return (
    <>
      {(running || result) && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center gap-2 border-b border-line px-4 py-1.5 text-xs ${result && result.failed > 0 ? 'bg-error/10 text-error' : result ? 'bg-ok/10 text-ok' : 'text-ink-2'}`}
        >
          <span className="min-w-0 flex-1">
            {running && progress
              ? t('table.bulkProgress', { done: progress.done, total: progress.total })
              : result
                ? t('table.bulkResult', { ok: result.ok, total: result.ok + result.failed })
                : null}
          </span>
          {!running && result && (
            <button
              type="button"
              onClick={bulk.dismiss}
              aria-label={t('common.close')}
              title={t('common.close')}
              className="shrink-0 cursor-pointer rounded p-0.5 opacity-70 hover:bg-hover hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
      {failures.length > 0 && (
        <div role="alert" className="border-b border-line bg-error/10 px-4 py-2">
          {failures.map((f) => (
            <div key={f.key} className="flex items-center gap-2 py-0.5 text-xs text-error">
              <span className="shrink-0 font-mono text-[11px]">{f.key}</span>
              <span className="min-w-0 flex-1 truncate text-error/80" title={f.message}>
                {f.message}
              </span>
              <button
                type="button"
                onClick={() => void bulk.retry(f)}
                className="ml-auto shrink-0 rounded px-1 py-0.5 font-medium underline-offset-2 hover:underline"
              >
                {t('table.retry')}
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
