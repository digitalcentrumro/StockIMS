'use client'

import { SearchableCombobox, type SearchableComboboxOption } from '@/components/ui/searchable-combobox'

export type FilterDropdownOption = SearchableComboboxOption

interface FilterDropdownProps {
  value: string
  options: ReadonlyArray<FilterDropdownOption>
  onChange: (value: string) => void
  ariaLabel: string
  searchPlaceholder?: string
  id?: string
  className?: string
}

function contextualSearchPlaceholder(ariaLabel: string) {
  const subject = ariaLabel
    .replace(/^(select|filter|choose)\s+/i, '')
    .replace(/\s+filter$/i, '')
    .trim()
  return `Search ${subject.toLowerCase()}…`
}

export function FilterDropdown({
  value,
  options,
  onChange,
  ariaLabel,
  searchPlaceholder = contextualSearchPlaceholder(ariaLabel),
  id,
  className,
}: FilterDropdownProps) {
  return (
    <SearchableCombobox
      id={id}
      value={value}
      options={options}
      onChange={(nextValue) => onChange(String(nextValue))}
      ariaLabel={ariaLabel}
      searchPlaceholder={searchPlaceholder}
      placeholder={options[0]?.label || 'Select an option'}
      className={className}
    />
  )
}
