import { Command as CommandPrimitive } from 'cmdk'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

export function Command({ className, ...props }: ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      className={cn('rounded-lg border border-line bg-panel text-ink', className)}
      {...props}
    />
  )
}
export const CommandInput = CommandPrimitive.Input
export const CommandList = CommandPrimitive.List
export const CommandEmpty = CommandPrimitive.Empty
export const CommandGroup = CommandPrimitive.Group
export const CommandItem = CommandPrimitive.Item
