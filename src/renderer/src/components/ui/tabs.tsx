import * as TabsPrimitive from '@radix-ui/react-tabs'
import { cn } from '../../lib/utils'

export const Tabs = TabsPrimitive.Root
export function TabsList({ className, ...props }: TabsPrimitive.TabsListProps) {
  return (
    <TabsPrimitive.List
      className={cn('flex gap-1 border-b border-line px-2 pt-1', className)}
      {...props}
    />
  )
}
export function TabsTrigger({ className, ...props }: TabsPrimitive.TabsTriggerProps) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'rounded-t-md px-3 py-1.5 text-xs font-medium text-ink-2 hover:text-ink data-[state=active]:bg-hover data-[state=active]:text-ink data-[state=active]:shadow-[inset_0_-2px_0_0_var(--accent)]',
        className,
      )}
      {...props}
    />
  )
}
export function TabsContent({ className, ...props }: TabsPrimitive.TabsContentProps) {
  return <TabsPrimitive.Content className={cn('flex-1 overflow-auto', className)} {...props} />
}
