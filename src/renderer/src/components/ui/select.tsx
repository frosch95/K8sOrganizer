import { ChevronDown } from 'lucide-react'
import { forwardRef, type SelectHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

/**
 * Native `<select>` styled to match `Input`. `appearance-none` drops the OS
 * chevron so a consistent lucide chevron renders in its place; options stay
 * native and follow the theme via `color-scheme`.
 */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <div className="relative">
      <select
        ref={ref}
        className={cn(
          'h-8 cursor-pointer appearance-none rounded-md border border-line bg-panel pl-2.5 pr-8 text-xs text-ink transition-colors hover:border-ink-3/60',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
    </div>
  ),
)
Select.displayName = 'Select'
