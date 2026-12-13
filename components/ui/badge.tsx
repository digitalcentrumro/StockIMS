import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring/40 focus:ring-offset-2',
  {
    variants: {
      variant: {
        default:
          'border-primary/35 bg-primary/[0.14] text-primary hover:bg-primary/[0.18]',
        secondary:
          'border-border/70 bg-secondary text-secondary-foreground hover:bg-secondary/80',
        destructive:
          'border-destructive/35 bg-destructive/[0.12] text-destructive hover:bg-destructive/[0.16]',
        outline: 'border-border bg-card/70 text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge }













