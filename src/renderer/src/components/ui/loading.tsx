import { Loader2 } from 'lucide-react'

import { cn } from '../../lib/utils'

/** Centered loading indicator used in place of bare "Loading..." text. */
export function LoadingState({ label, className }: { label?: string; className?: string }) {
  return (
    <div
      className={cn('flex items-center justify-center gap-2 p-8 text-xs text-ink-2', className)}
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-4 w-4 animate-spin text-accent" />
      {label && <span>{label}</span>}
    </div>
  )
}
