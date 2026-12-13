'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { OfficeMultiCombobox } from '@/components/ui/office-multi-combobox'
import { Briefcase, Buildings, Calendar, CalendarDots, CalendarX, X } from '@phosphor-icons/react'

const Building2 = Buildings
const CalendarDays = CalendarDots

interface Office {
  id: string
  name: string
}

interface Filters {
  officeIds: string[]
  jobTitle: string
  status: 'all' | 'active' | 'inactive'
  startDateFrom: string
  startDateTo: string
  endDateFrom: string
  endDateTo: string
}

interface EmployeeFiltersDropdownProps {
  open: boolean
  onClose: () => void
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  offices: Office[]
}

export function EmployeeFiltersDropdown({
  open,
  onClose,
  filters,
  onFiltersChange,
  offices,
}: EmployeeFiltersDropdownProps) {
  const handleFilterChange = (key: keyof Filters, value: any) => {
    onFiltersChange({ ...filters, [key]: value })
  }

  const clearFilters = () => {
    onFiltersChange({
      officeIds: [],
      jobTitle: '',
      status: 'all',
      startDateFrom: '',
      startDateTo: '',
      endDateFrom: '',
      endDateTo: '',
    })
  }

  const hasActiveFilters =
    filters.officeIds.length > 0 ||
    filters.jobTitle ||
    filters.status !== 'all' ||
    filters.startDateFrom ||
    filters.startDateTo ||
    filters.endDateFrom ||
    filters.endDateTo

  return (
    <DetailSidePanel
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose()
      }}
      title="Employee filters"
      description="Narrow employees by office, job title, status, and employment dates."
      size="compact"
      actions={hasActiveFilters ? (
        <Button variant="ghost" size="sm" onClick={clearFilters} className="h-7 px-2 text-xs">
          <X className="mr-1 h-3 w-3" /> Clear
        </Button>
      ) : null}
    >
      <div className="space-y-4">
        {/* Row 1: Offices, Job Title, Status */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {/* Offices */}
          <div className="space-y-2">
            <Label className="text-sm">Offices</Label>
            <OfficeMultiCombobox
              id="employee-office-filter"
              offices={offices}
              value={filters.officeIds}
              onChange={(officeIds) => handleFilterChange('officeIds', officeIds)}
            />
          </div>

          {/* Job Title */}
          <div className="space-y-2">
            <Label className="text-sm">Job Title</Label>
            <Input
              placeholder="Filter by job title..."
              value={filters.jobTitle}
              onChange={(e) => handleFilterChange('jobTitle', e.target.value)}
              className="h-10 w-full"
            />
          </div>

          {/* Status */}
          <div className="space-y-2">
            <Label className="text-sm">Status</Label>
            <Select
              value={filters.status}
              onChange={(e) => handleFilterChange('status', e.target.value as 'all' | 'active' | 'inactive')}
              className="h-10 w-full"
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="inactive">Offboarded</option>
            </Select>
          </div>
        </div>

        {/* Row 2: Start Date Range */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label className="text-sm">Start Date From</Label>
            <Input
              type="date"
              value={filters.startDateFrom}
              onChange={(e) => handleFilterChange('startDateFrom', e.target.value)}
              className="h-10 w-full"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-sm">Start Date To</Label>
            <Input
              type="date"
              value={filters.startDateTo}
              onChange={(e) => handleFilterChange('startDateTo', e.target.value)}
              className="h-10 w-full"
            />
          </div>
        </div>

        {/* Row 3: End Date Range */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label className="text-sm">End Date From</Label>
            <Input
              type="date"
              value={filters.endDateFrom}
              onChange={(e) => handleFilterChange('endDateFrom', e.target.value)}
              className="h-10 w-full"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-sm">End Date To</Label>
            <Input
              type="date"
              value={filters.endDateTo}
              onChange={(e) => handleFilterChange('endDateTo', e.target.value)}
              className="h-10 w-full"
            />
          </div>
        </div>
      </div>
    </DetailSidePanel>
  )
}
