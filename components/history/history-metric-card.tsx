'use client'

import type { Icon } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'

interface HistoryMetricCardProps {
  label: string
  value: string | number
  caption: string
  icon: Icon
  tone?: 'accent' | 'neutral'
}

export function HistoryMetricCard({
  label,
  value,
  caption,
  icon: Icon,
  tone = 'neutral',
}: HistoryMetricCardProps) {
  return (
    <div
      className={cn(
        'rounded-md border px-3 py-2.5 shadow-[var(--shadow-sm)]',
        tone === 'accent'
          ? 'border-primary/20 bg-primary/[0.04]'
          : 'border-border/70 bg-card',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-muted-foreground">{label}</div>
          <div className="metric-number mt-0.5 text-xl font-semibold tabular-nums text-foreground">{value}</div>
          <div className="mt-1 truncate text-xs text-muted-foreground">{caption}</div>
        </div>
        <div
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
            tone === 'accent'
              ? 'border-primary/20 bg-primary/10 text-primary'
              : 'border-border/70 bg-background text-muted-foreground',
          )}
        >
          <Icon className="h-4 w-4" weight={tone === 'accent' ? 'fill' : 'regular'} />
        </div>
      </div>
    </div>
  )
}
