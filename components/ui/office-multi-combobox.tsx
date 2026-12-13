'use client'

import { X } from '@phosphor-icons/react'
import { SearchableCombobox } from '@/components/ui/searchable-combobox'
import { searchPlaceholder } from '@/lib/search-contracts'

interface OfficeOption {
  id: string
  name: string
}

interface OfficeMultiComboboxProps {
  id: string
  offices: OfficeOption[]
  value: string[]
  onChange: (officeIds: string[]) => void
  compact?: boolean
  showChips?: boolean
}

export function OfficeMultiCombobox({
  id,
  offices,
  value,
  onChange,
  compact = false,
  showChips = true,
}: OfficeMultiComboboxProps) {
  return (
    <div className="min-w-0 space-y-1.5">
      <SearchableCombobox
        id={id}
        value={value}
        options={offices.map((office) => ({ value: office.id, label: office.name }))}
        onChange={(nextValue) => onChange(Array.isArray(nextValue) ? nextValue : [nextValue])}
        ariaLabel="Filter by offices"
        searchPlaceholder={searchPlaceholder('offices')}
        placeholder="All offices"
        emptyText="No matching offices"
        multiple
        triggerClassName={compact ? 'h-8 text-sm' : undefined}
      />
      {showChips && value.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {value.slice(0, 2).map((officeId) => {
            const office = offices.find((item) => item.id === officeId)
            return office ? (
              <span key={officeId} className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">
                {office.name}
                <button
                  type="button"
                  aria-label={`Remove ${office.name} office filter`}
                  onClick={() => onChange(value.filter((item) => item !== officeId))}
                  className="rounded hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : null
          })}
          {value.length > 2 ? (
            <span className="inline-flex items-center rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">
              +{value.length - 2}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => onChange([])}
            className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Clear
          </button>
        </div>
      ) : null}
    </div>
  )
}
