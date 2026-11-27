import { Command as CommandPrimitive } from 'cmdk'
import { cn } from '../../lib/utils'

export function Command({ className, ...props }: CommandPrimitive.CommandProps) {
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
