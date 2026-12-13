'use client'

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

interface OffboardsFilters {
  search: string
  officeIds: string[]
  jobTitle: string
  startDateFrom: string
  startDateTo: string
  endDateFrom: string
  endDateTo: string
  equipmentCountMin: string
  equipmentCountMax: string
  licenseCountMin: string
  licenseCountMax: string
  offboardedBy: string
}

interface OffboardsFiltersSectionProps {
  open: boolean
  filters: OffboardsFilters
  onFiltersChange: (filters: OffboardsFilters) => void
  onApplyFilters: () => void
  onClearFilters: (filters: OffboardsFilters) => void
  offices: Office[]
}

function useOffboardsFiltersSection({
  open,
  filters,
  onFiltersChange,
  onApplyFilters,
  onClearFilters,
  offices,}: OffboardsFiltersSectionProps) {
  const handleFilterChange = (key: keyof OffboardsFilters, value: any) => {
    onFiltersChange({ ...filters, [key]: value })
  }

  const clearFilters = () => {
    const clearedFilters: OffboardsFilters = {
      search: '',
      officeIds: [],
      jobTitle: '',
      startDateFrom: '',
      startDateTo: '',
      endDateFrom: '',
      endDateTo: '',
      equipmentCountMin: '',
      equipmentCountMax: '',
      licenseCountMin: '',
      licenseCountMax: '',
      offboardedBy: '',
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
    filters.endDateFrom ||
    filters.endDateTo ||
    filters.equipmentCountMin ||
    filters.equipmentCountMax ||
    filters.licenseCountMin ||
    filters.licenseCountMax ||
    filters.offboardedBy
  const startDateInvalid = Boolean(filters.startDateFrom && filters.startDateTo && filters.startDateFrom > filters.startDateTo)
  const endDateInvalid = Boolean(filters.endDateFrom && filters.endDateTo && filters.endDateFrom > filters.endDateTo)
  const equipmentCountInvalid = Boolean(filters.equipmentCountMin && filters.equipmentCountMax && Number(filters.equipmentCountMin) > Number(filters.equipmentCountMax))
  const licenseCountInvalid = Boolean(filters.licenseCountMin && filters.licenseCountMax && Number(filters.licenseCountMin) > Number(filters.licenseCountMax))
  const hasValidationError = startDateInvalid || endDateInvalid || equipmentCountInvalid || licenseCountInvalid

  if (!open) return null

  return (
    <div className="border-t bg-muted/30 p-4">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold">Filters</h3>
        <div className="flex items-center gap-2">
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="h-7 px-2 text-xs">
              <X className="h-3 w-3 mr-1" />
              Clear
            </Button>
          )}
          <Button size="sm" onClick={onApplyFilters} disabled={hasValidationError} className="h-7 px-3 text-xs">
            Apply Filters
          </Button>
        </div>
      </div>

      {hasValidationError ? (
        <p role="alert" className="mb-3 text-sm text-destructive">Each range minimum must be on or before its maximum.</p>
      ) : null}

      <div className="space-y-3">
        {/* Row 1: Employee Name, Offices, Job Title, Start Date */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {/* Employee Name */}
          <div className="space-y-1.5">
            <Label htmlFor="offboards-employee-name" className="text-xs text-muted-foreground flex items-center gap-1.5">
              <User className="h-3.5 w-3.5" />
              Employee Name
            </Label>
            <Input
              id="offboards-employee-name"
              placeholder="Search by name..."
              value={filters.search}
              onChange={(e) => handleFilterChange('search', e.target.value)}
              className="h-8 text-sm"
            />
          </div>

          {/* Offices */}
          <div className="space-y-1.5">
            <Label htmlFor="offboards-office-search" className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5" />
              Offices
            </Label>
            <OfficeMultiCombobox
              id="offboards-office-search"
              offices={offices}
              value={filters.officeIds}
              onChange={(officeIds) => handleFilterChange('officeIds', officeIds)}
              compact
            />
          </div>

          {/* Job Title */}
          <div className="space-y-1.5">
            <Label htmlFor="offboards-job-title" className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Briefcase className="h-3.5 w-3.5" />
              Job Title
            </Label>
            <Input
              id="offboards-job-title"
              placeholder="Search job title..."
              value={filters.jobTitle}
              onChange={(e) => handleFilterChange('jobTitle', e.target.value)}
              className="h-8 text-sm"
            />
          </div>

          {/* Start Date */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              Start Date
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label="Start date from"
                aria-invalid={startDateInvalid}
                type="date"
                placeholder="From"
                value={filters.startDateFrom}
                onChange={(e) => handleFilterChange('startDateFrom', e.target.value)}
                className="h-8 text-sm"
              />
              <Input
                aria-label="Start date to"
                aria-invalid={startDateInvalid}
                type="date"
                placeholder="To"
                value={filters.startDateTo}
                onChange={(e) => handleFilterChange('startDateTo', e.target.value)}
                className="h-8 text-sm"
              />
            </div>
          </fieldset>
        </div>

        {/* Row 2: End Date, Equipment Count, License Count, Offboarded By */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {/* End Date */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              End Date
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label="End date from"
                aria-invalid={endDateInvalid}
                type="date"
                placeholder="From"
                value={filters.endDateFrom}
                onChange={(e) => handleFilterChange('endDateFrom', e.target.value)}
                className="h-8 text-sm"
              />
              <Input
                aria-label="End date to"
                aria-invalid={endDateInvalid}
                type="date"
                placeholder="To"
                value={filters.endDateTo}
                onChange={(e) => handleFilterChange('endDateTo', e.target.value)}
                className="h-8 text-sm"
              />
            </div>
          </fieldset>

          {/* Equipment Count */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5" />
              Equipment Count
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label="Minimum equipment count"
                aria-invalid={equipmentCountInvalid}
                type="number"
                min="0"
                placeholder="Min"
                value={filters.equipmentCountMin}
                onChange={(e) => handleFilterChange('equipmentCountMin', e.target.value)}
                className="h-8 text-sm"
              />
              <Input
                aria-label="Maximum equipment count"
                aria-invalid={equipmentCountInvalid}
                type="number"
                min="0"
                placeholder="Max"
                value={filters.equipmentCountMax}
                onChange={(e) => handleFilterChange('equipmentCountMax', e.target.value)}
                className="h-8 text-sm"
              />
            </div>
          </fieldset>

          {/* License Count */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Key className="h-3.5 w-3.5" />
              License Count
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label="Minimum license count"
                aria-invalid={licenseCountInvalid}
                type="number"
                min="0"
                placeholder="Min"
                value={filters.licenseCountMin}
                onChange={(e) => handleFilterChange('licenseCountMin', e.target.value)}
                className="h-8 text-sm"
              />
              <Input
                aria-label="Maximum license count"
                aria-invalid={licenseCountInvalid}
                type="number"
                min="0"
                placeholder="Max"
                value={filters.licenseCountMax}
                onChange={(e) => handleFilterChange('licenseCountMax', e.target.value)}
                className="h-8 text-sm"
              />
            </div>
          </fieldset>

          {/* Offboarded By */}
          <div className="space-y-1.5">
            <Label htmlFor="offboards-offboarded-by" className="text-xs text-muted-foreground flex items-center gap-1.5">
              <User className="h-3.5 w-3.5" />
              Offboarded By
            </Label>
            <Input
              id="offboards-offboarded-by"
              placeholder="Search by name..."
              value={filters.offboardedBy}
              onChange={(e) => handleFilterChange('offboardedBy', e.target.value)}
              className="h-8 text-sm"
            />
          </div>
        </div>
      </div>
    </div>
  )
}

export function OffboardsFiltersSection(props: OffboardsFiltersSectionProps) {
  return useOffboardsFiltersSection(props)
}
