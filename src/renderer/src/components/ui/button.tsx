import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { type ButtonHTMLAttributes, forwardRef } from 'react'
import { cn } from '../../lib/utils'

/**
 * One visual grammar for every button:
 *
 * - `primary`   the single accented call-to-action of a view (Save, Apply,
 *               Install). At most one per toolbar/dialog footer.
 * - `secondary` the default action surface: raised panel + hairline border
 *               (New, Edit, Cancel). Every stand-alone action uses this.
 * - `danger`    destructive action. Same shape as `secondary`, tinted red.
 * - `ghost`     chrome only: navigation rows, tab/close controls and buttons
 *               embedded inside an input. Never a stand-alone action button.
 *
 * All variants share height, radius, gap and typography; only surface and text
 * color change. Sizes: `sm` toolbars/dialogs, `md` form controls (matches
 * Input/Select), `icon` toolbar icon buttons, `icon-xs` in-field adornments.
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-xs font-medium transition-colors select-none cursor-pointer disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-ink hover:bg-accent-hover',
        secondary:
          'border border-line bg-elevated text-ink hover:border-line-strong hover:bg-active',
        ghost: 'text-ink-2 hover:bg-hover hover:text-ink',
        danger:
          'border border-error/30 bg-error/10 text-error hover:border-error/50 hover:bg-error/20',
      },
      size: {
        sm: 'h-7 px-2.5',
        md: 'h-8 px-3',
        icon: 'h-7 w-7',
        'icon-xs': 'h-5 w-5',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'sm' },
  },
)

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
    )
  },
)
Button.displayName = 'Button'
