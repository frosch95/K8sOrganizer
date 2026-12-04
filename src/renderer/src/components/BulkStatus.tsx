import type { BulkOperation } from '../lib/bulk'
import { useT } from '../store/i18n'

/** Progress, result and per-item failures (with retry) of a bulk action. */
export function BulkStatus<T>({ bulk }: { bulk: BulkOperation<T> }) {
  const t = useT()
  const { running, progress, result, failures } = bulk
  return (
    <>
      {(running || result) && (
        <div
          role="status"
          aria-live="polite"
          className={`border-b border-line px-4 py-1.5 text-xs ${result && result.failed > 0 ? 'bg-error/10 text-error' : result ? 'bg-ok/10 text-ok' : 'text-ink-2'}`}
        >
          {running && progress
            ? t('table.bulkProgress', { done: progress.done, total: progress.total })
            : result
              ? t('table.bulkResult', { ok: result.ok, total: result.ok + result.failed })
              : null}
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
