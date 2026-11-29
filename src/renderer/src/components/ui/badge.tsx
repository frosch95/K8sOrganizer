import { cva, type VariantProps } from 'class-variance-authority'
import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ring-1 ring-inset',
  {
    variants: {
      variant: {
        ok: 'bg-ok/15 text-ok ring-ok/25',
        warn: 'bg-warn/15 text-warn ring-warn/25',
        error: 'bg-error/15 text-error ring-error/25',
        info: 'bg-info/15 text-info ring-info/25',
        neutral: 'bg-hover text-ink-2 ring-line',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
)

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}
