'use client'

import { type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { OfficeMultiCombobox } from '@/components/ui/office-multi-combobox'
import { Briefcase, Buildings, Calendar, Key, Package, User, X } from '@phosphor-icons/react'

const Building2 = Buildings

interface Office {
  id: string
  name: string
}

interface OnboardsFilters {
  search: string
  officeIds: string[]
  jobTitle: string
  startDateFrom: string
  startDateTo: string
  equipmentCountMin: string
  equipmentCountMax: string
  licenseCountMin: string
  licenseCountMax: string
  onboardedBy: string
}

interface OnboardsFiltersSectionProps {
  open: boolean
  filters: OnboardsFilters
  onFiltersChange: (filters: OnboardsFilters) => void
  onApplyFilters: () => void
  onClearFilters: (filters: OnboardsFilters) => void
  offices: Office[]
}

function TextFilter({
  id,
  icon,
  label,
  placeholder,
  value,
  onChange,
}: {
  id: string
  icon: ReactNode
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground flex items-center gap-1.5">
        {icon}
        {label}
      </Label>
      <Input
        id={id}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 text-sm"
      />
    </div>
  )
}

function RangeFilter({
  id,
  icon,
  label,
  minValue,
  maxValue,
  onMinChange,
  onMaxChange,
  type = 'number',
  invalid = false,
}: {
  id: string
  icon: ReactNode
  label: string
  minValue: string
  maxValue: string
  onMinChange: (value: string) => void
  onMaxChange: (value: string) => void
  type?: 'number' | 'date'
  invalid?: boolean
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs text-muted-foreground flex items-center gap-1.5">
        {icon}
        {label}
      </legend>
      <div className="grid grid-cols-2 gap-2">
        <Input
          id={`${id}-min`}
          aria-label={`Minimum ${label}`}
          aria-invalid={invalid}
          type={type}
          min={type === 'number' ? '0' : undefined}
          placeholder="Min"
          value={minValue}
          onChange={(e) => onMinChange(e.target.value)}
          className="h-8 text-sm"
        />
        <Input
          id={`${id}-max`}
          aria-label={`Maximum ${label}`}
          aria-invalid={invalid}
          type={type}
          min={type === 'number' ? '0' : undefined}
          placeholder="Max"
          value={maxValue}
          onChange={(e) => onMaxChange(e.target.value)}
          className="h-8 text-sm"
        />
      </div>
    </fieldset>
  )
}

function OfficeFilter({
  offices,
  selectedOfficeIds,
  onOfficeIdsChange,
}: {
  offices: Office[]
  selectedOfficeIds: string[]
  onOfficeIdsChange: (officeIds: string[]) => void
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="onboards-office-search" className="text-xs text-muted-foreground flex items-center gap-1.5">
        <Building2 className="h-3.5 w-3.5" />
        Offices
      </Label>
      <OfficeMultiCombobox
        id="onboards-office-search"
        offices={offices}
        value={selectedOfficeIds}
        onChange={onOfficeIdsChange}
        compact
      />
    </div>
  )
}

function FiltersHeader({
  hasActiveFilters,
  onClear,
  onApply,
  applyDisabled,
}: {
  hasActiveFilters: boolean
  onClear: () => void
  onApply: () => void
  applyDisabled: boolean
}) {
  return (
    <div className="flex items-center justify-between mb-4">
      <h3 className="text-sm font-semibold">Filters</h3>
      <div className="flex items-center gap-2">
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={onClear} className="h-7 px-2 text-xs">
            <X className="h-3 w-3 mr-1" />
            Clear
          </Button>
        )}
        <Button size="sm" onClick={onApply} disabled={applyDisabled} className="h-7 px-3 text-xs">
          Apply Filters
        </Button>
      </div>
    </div>
  )
}

export function OnboardsFiltersSection({
  open,
  filters,
  onFiltersChange,
  onApplyFilters,
  onClearFilters,
  offices,
}: OnboardsFiltersSectionProps) {
  const handleFilterChange = (key: keyof OnboardsFilters, value: any) => {
    onFiltersChange({ ...filters, [key]: value })
  }

  const clearFilters = () => {
    const clearedFilters: OnboardsFilters = {
      search: '',
      officeIds: [],
      jobTitle: '',
      startDateFrom: '',
      startDateTo: '',
      equipmentCountMin: '',
      equipmentCountMax: '',
      licenseCountMin: '',
      licenseCountMax: '',
      onboardedBy: '',
    }
    onFiltersChange(clearedFilters)
    onClearFilters(clearedFilters)
  }

  const hasActiveFilters =
    filters.search ||
    filters.officeIds.length > 0 ||
    filters.jobTitle ||
    filters.startDateFrom ||
    filters.startDateTo ||
    filters.equipmentCountMin ||
    filters.equipmentCountMax ||
    filters.licenseCountMin ||
    filters.licenseCountMax ||
    filters.onboardedBy
  const startDateInvalid = Boolean(filters.startDateFrom && filters.startDateTo && filters.startDateFrom > filters.startDateTo)
  const equipmentCountInvalid = Boolean(filters.equipmentCountMin && filters.equipmentCountMax && Number(filters.equipmentCountMin) > Number(filters.equipmentCountMax))
  const licenseCountInvalid = Boolean(filters.licenseCountMin && filters.licenseCountMax && Number(filters.licenseCountMin) > Number(filters.licenseCountMax))
  const hasValidationError = startDateInvalid || equipmentCountInvalid || licenseCountInvalid

  if (!open) return null

  return (
    <div className="border-t bg-muted/30 p-4">
      <FiltersHeader hasActiveFilters={Boolean(hasActiveFilters)} onClear={clearFilters} onApply={onApplyFilters} applyDisabled={hasValidationError} />

      {hasValidationError ? (
        <p role="alert" className="mb-3 text-sm text-destructive">Each range minimum must be on or before its maximum.</p>
      ) : null}

      <div className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <TextFilter id="onboards-employee-name" icon={<User className="h-3.5 w-3.5" />} label="Employee Name" placeholder="Search by name..." value={filters.search} onChange={(value) => handleFilterChange('search', value)} />
          <OfficeFilter offices={offices} selectedOfficeIds={filters.officeIds} onOfficeIdsChange={(value) => handleFilterChange('officeIds', value)} />
          <TextFilter id="onboards-job-title" icon={<Briefcase className="h-3.5 w-3.5" />} label="Job Title" placeholder="Search job title..." value={filters.jobTitle} onChange={(value) => handleFilterChange('jobTitle', value)} />
          <RangeFilter id="onboards-start-date" invalid={startDateInvalid} icon={<Calendar className="h-3.5 w-3.5" />} label="Start Date" type="date" minValue={filters.startDateFrom} maxValue={filters.startDateTo} onMinChange={(value) => handleFilterChange('startDateFrom', value)} onMaxChange={(value) => handleFilterChange('startDateTo', value)} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <RangeFilter id="onboards-equipment-count" invalid={equipmentCountInvalid} icon={<Package className="h-3.5 w-3.5" />} label="Equipment Count" minValue={filters.equipmentCountMin} maxValue={filters.equipmentCountMax} onMinChange={(value) => handleFilterChange('equipmentCountMin', value)} onMaxChange={(value) => handleFilterChange('equipmentCountMax', value)} />
          <RangeFilter id="onboards-license-count" invalid={licenseCountInvalid} icon={<Key className="h-3.5 w-3.5" />} label="License Count" minValue={filters.licenseCountMin} maxValue={filters.licenseCountMax} onMinChange={(value) => handleFilterChange('licenseCountMin', value)} onMaxChange={(value) => handleFilterChange('licenseCountMax', value)} />
          <TextFilter id="onboards-onboarded-by" icon={<User className="h-3.5 w-3.5" />} label="Onboarded By" placeholder="Search by name..." value={filters.onboardedBy} onChange={(value) => handleFilterChange('onboardedBy', value)} />
        </div>
      </div>
    </div>
  )
}
