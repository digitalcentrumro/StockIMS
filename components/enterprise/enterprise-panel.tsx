import type { ReactNode } from 'react'
import type { Icon } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'

export function EnterprisePanel({
  title,
  icon: Icon,
  action,
  children,
  className,
  contentClassName,
  responsiveSpacing = false,
}: {
  title?: string
  icon?: Icon
  action?: ReactNode
  children: ReactNode
  className?: string
  contentClassName?: string
  responsiveSpacing?: boolean
}) {
  return (
    <section
      className={cn(
        'enterprise-panel min-w-0 overflow-hidden rounded-lg border border-[hsl(var(--surface-border))] bg-card text-card-foreground shadow-[var(--shadow-sm)]',
        className,
      )}
    >
      {title ? (
        <div className={cn(
          'flex min-h-11 items-center justify-between gap-3 border-b border-border/75 px-3 py-2.5',
          responsiveSpacing && 'sm:px-4 sm:py-3',
        )}>
          <div className="flex min-w-0 items-center gap-2">
            {Icon ? (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/45 text-muted-foreground">
                <Icon className="h-3.5 w-3.5" weight="regular" />
              </span>
            ) : null}
            <h2 className="truncate text-[13px] font-semibold uppercase tracking-[0.04em] text-foreground">
              {title}
            </h2>
          </div>
          {action}
        </div>
      ) : null}
      <div className={cn('min-w-0 p-3', responsiveSpacing && 'sm:p-4', contentClassName)}>{children}</div>
    </section>
  )
}

export function EnterpriseStatusChip({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info'
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center rounded-[4px] border px-2 text-[11px] font-semibold leading-none',
        tone === 'success' && 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
        tone === 'warning' && 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
        tone === 'danger' && 'border-destructive/25 bg-destructive/10 text-destructive',
        tone === 'info' && 'border-primary/20 bg-primary/10 text-primary',
        tone === 'neutral' && 'border-border/70 bg-muted/45 text-muted-foreground',
        className,
      )}
    >
      {children}
    </span>
  )
}
