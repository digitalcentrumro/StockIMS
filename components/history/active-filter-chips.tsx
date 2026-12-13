'use client'

import { X } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'

export interface ActiveFilterChip {
  key: string
  label: string
  onRemove: () => void
}

export function ActiveFilterChips({
  filters,
  onClear,
}: {
  filters: ActiveFilterChip[]
  onClear: () => void
}) {
  if (filters.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border/70 px-4 py-3" aria-label="Active filters">
      <span className="text-xs font-medium text-muted-foreground">Active filters</span>
      {filters.map((filter) => (
        <button
          key={filter.key}
          type="button"
          onClick={filter.onRemove}
          aria-label={`Remove ${filter.label} filter`}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
        >
          {filter.label}
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ))}
      {filters.length > 1 ? (
        <Button type="button" variant="ghost" size="sm" className="min-h-8" onClick={onClear}>
          Clear all
        </Button>
      ) : null}
    </div>
  )
}
