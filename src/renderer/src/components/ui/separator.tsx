import * as SeparatorPrimitive from '@radix-ui/react-separator'
import { cn } from '../../lib/utils'

export function Separator({ className, ...props }: SeparatorPrimitive.SeparatorProps) {
  return (
    <SeparatorPrimitive.Root
      decorative
      orientation="horizontal"
      className={cn('h-px w-full bg-line', className)}
      {...props}
    />
  )
}
