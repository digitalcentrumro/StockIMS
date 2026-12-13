'use client'

import { SearchableCombobox } from '@/components/ui/searchable-combobox'
import type { AssignmentFilters } from './types'

const ALL_OFFICES_VALUE = '__all_offices__'

export function OfficeFilterDropdown({
  offices,
  filters,
  open,
  onOpenChange,
  onFiltersChange,
}: {
  offices: Array<{ id: string; name: string }>
  filters: AssignmentFilters
  open: boolean
  onOpenChange: (open: boolean) => void
  onFiltersChange: (filters: AssignmentFilters) => void
}) {
  const displayedValue = filters.officeIds.length > 0 ? filters.officeIds : [ALL_OFFICES_VALUE]
  return (
    <SearchableCombobox
      id="offices"
      value={displayedValue}
      options={[
        { value: ALL_OFFICES_VALUE, label: 'All offices' },
        ...offices.map((office) => ({ value: office.id, label: office.name })),
      ]}
      onChange={(nextValue) => {
        const nextIds = Array.isArray(nextValue) ? nextValue : [nextValue]
        const selectedAll = nextIds.includes(ALL_OFFICES_VALUE)
        const officeIds = selectedAll
          ? filters.officeIds.length > 0 ? [] : nextIds.filter((item) => item !== ALL_OFFICES_VALUE)
          : nextIds
        onFiltersChange({ ...filters, officeIds })
      }}
      ariaLabel="Filter assignments by office"
      searchPlaceholder="Search offices by name…"
      placeholder="All offices"
      emptyText="No matching offices"
      multiple
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}
