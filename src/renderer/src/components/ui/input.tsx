import { forwardRef, type InputHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'h-8 w-full rounded-md border border-line bg-panel px-2.5 text-xs text-ink placeholder:text-ink-2 focus-visible:outline-2 focus-visible:outline-accent',
        className,
      )}
      {...props}
    />
  ),
)
Input.displayName = 'Input'
