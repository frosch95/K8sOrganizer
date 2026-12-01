import { Command as CommandPrimitive } from 'cmdk'
import { type ComponentProps, forwardRef } from 'react'
import { cn } from '../../lib/utils'

export function Command({ className, ...props }: ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      className={cn('overflow-hidden bg-transparent text-ink', className)}
      {...props}
    />
  )
}
export const CommandInput = forwardRef<
  HTMLInputElement,
  ComponentProps<typeof CommandPrimitive.Input>
>(({ className, ...props }, ref) => {
  return (
    <div className="flex items-center border-b border-line px-3">
      <CommandPrimitive.Input
        ref={ref}
        className={cn(
          'w-full bg-transparent py-3 text-sm text-ink placeholder:text-ink-2 focus:outline-none',
          className,
        )}
        {...props}
      />
    </div>
  )
})
CommandInput.displayName = 'CommandInput'
export const CommandList = forwardRef<HTMLDivElement, ComponentProps<typeof CommandPrimitive.List>>(
  ({ className, ...props }, ref) => {
    return (
      <CommandPrimitive.List
        ref={ref}
        className={cn('max-h-72 overflow-auto p-1', className)}
        {...props}
      />
    )
  },
)
CommandList.displayName = 'CommandList'
export function CommandEmpty({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      className={cn('px-3 py-6 text-center text-xs text-ink-2', className)}
      {...props}
    />
  )
}
export function CommandGroup({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      heading={props.heading}
      className={cn(
        'px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2 [&_[cmdk-group-heading]]:px-1',
        className,
      )}
      {...props}
    />
  )
}
export function CommandItem({ className, ...props }: ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      className={cn(
        'cursor-pointer rounded-md px-2 py-1.5 text-xs text-ink aria-selected:bg-hover',
        className,
      )}
      {...props}
    />
  )
}
