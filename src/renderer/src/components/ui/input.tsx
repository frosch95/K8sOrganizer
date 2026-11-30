import { forwardRef, type InputHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'h-8 w-full rounded-md border border-line bg-panel px-2.5 text-xs text-ink transition-colors placeholder:text-ink-2 hover:border-ink-3/60',
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = 'Input'
