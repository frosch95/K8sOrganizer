import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

import { useToastStore } from '../store/toast'

const ICONS = {
  ok: CheckCircle2,
  info: Info,
  error: AlertCircle,
} as const

const VARIANT_TEXT = {
  ok: 'text-ok',
  info: 'text-info',
  error: 'text-error',
} as const

/** Fixed bottom-right toast stack; each toast is dismissible and aria-live. */
export function Toasts() {
  const toasts = useToastStore((s) => s.toasts)
  const dismiss = useToastStore((s) => s.dismiss)
  if (toasts.length === 0) return null
  return (
    <div
      className="pointer-events-none fixed bottom-10 right-3 z-[100] flex w-72 flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icon = ICONS[toast.variant]
        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-center gap-2 rounded-lg border border-line bg-elevated px-3 py-2 text-xs text-ink shadow-overlay"
          >
            <Icon className={`h-3.5 w-3.5 shrink-0 ${VARIANT_TEXT[toast.variant]}`} />
            <span className="min-w-0 flex-1 truncate">{toast.message}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismiss(toast.id)}
              className="shrink-0 rounded p-0.5 text-ink-2 hover:bg-hover hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
