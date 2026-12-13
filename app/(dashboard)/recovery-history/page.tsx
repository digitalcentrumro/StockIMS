'use client'

import { useDeferredValue, useState, useEffect, useRef } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Input } from '@/components/ui/input'
import { DateInput } from '@/components/ui/date-input'
import { Label } from '@/components/ui/label'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import {
  ArrowClockwise,
  Buildings,
  CalendarBlank,
  CaretDown,
  CaretLeft,
  CaretRight,
  MagnifyingGlass,
  Package,
  X,
} from '@phosphor-icons/react'
import { format } from 'date-fns'
import Link from 'next/link'
import { useJiraConfig, createJiraLink } from '@/lib/hooks/use-jira-config'
import { CopyButton } from '@/components/ui/copy-button'
import { useUrlParams } from '@/lib/url-params'
import { DetailPill } from '@/components/ui/detail-pill'
import { DetailSidePanel, DetailSidePanelSections } from '@/components/history/detail-side-panel'
import { HistoryMetricCard } from '@/components/history/history-metric-card'
import { EmployeeAvatar } from '@/components/assignments/employee-avatar'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { useQuery } from '@tanstack/react-query'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import { RevealValue } from '@/components/ui/reveal-value'
import { foldSearchText } from '@/lib/search-normalization'
import { historyDateBoundary, historyMinuteKey } from '@/lib/history-time'
import { ActiveFilterChips } from '@/components/history/active-filter-chips'
import { DateRangePresets } from '@/components/history/date-range-presets'
import { HistoryPageLoading } from '@/components/history/history-page-loading'
import { EquipmentIdentityTooltip } from '@/components/history/equipment-identity-tooltip'

const RefreshCw = ArrowClockwise
const ChevronDown = CaretDown

function containsFoldedText(value: unknown, foldedNeedle: string) {
  return foldSearchText(value).includes(foldedNeedle)
}
const ChevronLeft = CaretLeft
const ChevronRight = CaretRight
const Search = MagnifyingGlass

interface Recovery {
  id: string
  equipment: {
    equipmentType: { name: string }
    assetTag: string | null
    serialNumber: string | null
    imei: string | null
  } | null
  fromEmployee: {
    id?: string
    name: string
    office: { name: string }
  } | null
  recoveryType: 'office' | 'employee'
  toOffice: { name: string } | null
  toEmployee: {
    id?: string
    name: string
    office: { name: string }
  } | null
  offboardingTicket: string
  recoveryDate: string
  recoveredBy: string
}

interface GroupedRecovery {
  fromEmployeeId: string
  fromEmployee: {
    name: string
    office: { name: string }
  }
  recoveryDate: string
  recoveries: Recovery[]
}

function getRecoveryGroupKey(group: GroupedRecovery) {
  const recoveryIds = group.recoveries.map((recovery) => recovery.id).join('-')
  return `${group.fromEmployeeId}-${group.recoveryDate}-${recoveryIds}`
}

function useRecoveryHistoryPage() {
  const urlParams = useUrlParams()
  const { enabled: jiraEnabled, baseUrl: jiraBaseUrl } = useJiraConfig()
  const [currentPage, setCurrentPage] = useState(() => {
    const pageFromUrl = parseInt(urlParams.getParam('page', '1'), 10)
    return pageFromUrl > 0 ? pageFromUrl : 1
  })
  const itemsPerPage = DEFAULT_PAGE_SIZE
  const [searchQuery, setSearchQuery] = useState(() => urlParams.getParam('search', ''))
  const deferredSearch = useDeferredValue(searchQuery)
  const [filters, setFilters] = useState(() => ({
    recoveryType: urlParams.getParam('recoveryType', ''),
    officeIds: urlParams.getArrayParam('offices'),
    dateFrom: urlParams.getParam('dateFrom', ''),
    dateTo: urlParams.getParam('dateTo', ''),
  }))
  const { data: offices = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ['offices', 'recovery-history-filter'],
    queryFn: async () => {
      const response = await fetch('/api/offices')
      if (!response.ok) throw new Error('Offices could not be loaded.')
      const payload = await response.json()
      return Array.isArray(payload) ? payload : []
    },
    staleTime: 60_000,
  })
  const recoveryHistoryQueryKey = ['recovery-history-data', currentPage, deferredSearch, filters.recoveryType, filters.officeIds, filters.dateFrom, filters.dateTo] as const
  const { data: historyData, isLoading: loading, isFetching, isPlaceholderData, isError, error, refetch } = useQuery({
    queryKey: recoveryHistoryQueryKey,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ page: String(currentPage), pageSize: String(itemsPerPage) })
      if (deferredSearch.trim()) params.set('search', deferredSearch.trim())
      if (filters.recoveryType) params.set('recoveryType', filters.recoveryType)
      if (filters.officeIds.length) params.set('offices', filters.officeIds.join(','))
      if (filters.dateFrom) params.set('dateFrom', filters.dateFrom)
      if (filters.dateTo) params.set('dateTo', filters.dateTo)
      params.set('timezoneOffset', String(new Date().getTimezoneOffset()))
      const recoveriesResponse = await fetch(`/api/equipment/recover?${params}`, { signal })

      if (!recoveriesResponse.ok) {
        throw new Error('Recovery history could not be loaded.')
      }

      const recoveriesData = await recoveriesResponse.json()

      return {
        recoveries: Array.isArray(recoveriesData.items) ? recoveriesData.items as Recovery[] : [],
        pageInfo: recoveriesData.pageInfo as { page: number; pageSize: number; totalItems: number; totalPages: number },
        summary: recoveriesData.summary as { recoveries: number; items: number; offices: number; latest: string | null },
      }
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      recoveryHistoryQueryKey,
      1,
    ),
  })
  const recoveries = historyData?.recoveries ?? []
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedGroup, setSelectedGroup] = useState<GroupedRecovery | null>(null)
  const { data: relatedRecoveryLogs = [] } = useQuery<any[]>({
    queryKey: ['recovery-history-related-assets', selectedGroup?.fromEmployeeId, selectedGroup?.recoveryDate],
    queryFn: async () => {
      if (!selectedGroup) return []
      const date = selectedGroup.recoveryDate.slice(0, 10)
      const responses = await Promise.all([
        fetch(`/api/audit?action=RECOVER&dateFrom=${date}&dateTo=${date}&limit=100`),
        fetch(`/api/audit?action=UNASSIGN&dateFrom=${date}&dateTo=${date}&limit=100`),
      ])
      const payloads = await Promise.all(responses.map(async (response) =>
        response.ok ? response.json() : { logs: [] }
      ))
      return payloads.flatMap((payload) => Array.isArray(payload.logs) ? payload.logs : [])
    },
    enabled: Boolean(selectedGroup && detailOpen),
  })
  const dateRangeInvalid = Boolean(filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo)
  const [officesDropdownOpen, setOfficesDropdownOpen] = useState(false)
  const officesDropdownRef = useRef<HTMLDivElement>(null)
  const officeSearchInputRef = useRef<HTMLInputElement>(null)
  const [officeSearchQuery, setOfficeSearchQuery] = useState('')
  const relatedRecoveriesForGroup = (group: GroupedRecovery) => relatedRecoveryLogs.flatMap((entry: any) => {
    if (!['License', 'InventoryAccessory'].includes(entry.entity)) return []
    let details: Record<string, unknown> = {}
    try { details = entry.enrichedDetails || (typeof entry.details === 'string' ? JSON.parse(entry.details) : entry.details || {}) } catch { return [] }
    const sameEmployee = details.employeeId === group.fromEmployeeId || details.employeeName === group.fromEmployee.name
    const sameOperationMinute = historyMinuteKey(entry.createdAt) === historyMinuteKey(group.recoveryDate)
    return sameEmployee && sameOperationMinute ? [{ ...entry, details }] : []
  })
  const selectedRelatedRecoveries = selectedGroup ? relatedRecoveriesForGroup(selectedGroup) : []
  const selectedLicenseRecoveries = selectedRelatedRecoveries.filter((entry: any) => entry.entity === 'License')
  const selectedAccessoryRecoveries = selectedRelatedRecoveries.filter((entry: any) => entry.entity === 'InventoryAccessory')

  useEffect(() => {
    if (!officesDropdownOpen) return
    const frame = window.requestAnimationFrame(() => officeSearchInputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [officesDropdownOpen])

  // Update URL when filters change
  useEffect(() => {
    urlParams.updateUrl({
      recoveryType: filters.recoveryType || null,
      offices: filters.officeIds.length > 0 ? filters.officeIds.join(',') : null,
      dateFrom: filters.dateFrom || null,
      dateTo: filters.dateTo || null,
      search: searchQuery || null,
      page: currentPage !== 1 ? String(currentPage) : null,
    }, { mode: 'history' })
  }, [filters, searchQuery, currentPage]) // eslint-disable-line react-doctor/exhaustive-deps

  // Close offices dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (officesDropdownRef.current && !officesDropdownRef.current.contains(event.target as Node)) {
        setOfficesDropdownOpen(false)
      }
    }

    if (officesDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [officesDropdownOpen])

  // Group per-asset records from one submission minute without merging later
  // recovery operations by the same engineer on the same day.
  const groupedRecoveries = recoveries.reduce((acc, recovery) => {
    if (!recovery.fromEmployee) return acc

    const employeeId = recovery.fromEmployee.id || recovery.fromEmployee.name
    const timeKey = historyMinuteKey(recovery.recoveryDate)
    const key = `${employeeId}-${timeKey}-${recovery.recoveredBy || 'Unknown'}`

    if (!acc[key]) {
      acc[key] = {
        fromEmployeeId: employeeId,
        fromEmployee: recovery.fromEmployee,
        recoveryDate: recovery.recoveryDate,
        recoveries: [],
      }
    }

    acc[key].recoveries.push(recovery)
    return acc
  }, {} as Record<string, GroupedRecovery>)

  const selectedOfficeIds = new Set(filters.officeIds)
  const officeIdByName = new Map(offices.map((office) => [office.name, office.id]))
  const officeNameById = new Map(offices.map((office) => [office.id, office.name]))
  const foldedSearchQuery = foldSearchText(searchQuery)

  // Filter grouped recoveries
  const filteredGroups = Object.values(groupedRecoveries).filter((group) => {
    // Search filter
    if (searchQuery.trim()) {
      const matchesEmployee = containsFoldedText(group.fromEmployee.name, foldedSearchQuery)
      const matchesOffice = containsFoldedText(group.fromEmployee.office.name, foldedSearchQuery)
      const matchesTicket = group.recoveries.some(r => containsFoldedText(r.offboardingTicket, foldedSearchQuery)) || false

      if (!matchesEmployee && !matchesOffice && !matchesTicket) {
        return false
      }
    }

    // Filter by recovery type
    if (filters.recoveryType) {
      const hasMatchingType = group.recoveries.some(r => r.recoveryType === filters.recoveryType)
      if (!hasMatchingType) {
        return false
      }
    }

    // Filter by offices
    if (selectedOfficeIds.size > 0) {
      const officeId = officeIdByName.get(group.fromEmployee.office.name)
      if (!officeId || !selectedOfficeIds.has(officeId)) {
        return false
      }
    }

    // Filter by date
    if (!dateRangeInvalid && filters.dateFrom) {
      const recoveryDate = new Date(group.recoveryDate)
      const filterDate = historyDateBoundary(filters.dateFrom)
      if (recoveryDate < filterDate) {
        return false
      }
    }

    if (!dateRangeInvalid && filters.dateTo) {
      const recoveryDate = new Date(group.recoveryDate)
      const filterDate = historyDateBoundary(filters.dateTo, true)
      if (recoveryDate > filterDate) {
        return false
      }
    }

    return true
  })

  // Sort and paginate
  const sortedGroups = filteredGroups
    .sort((a, b) => new Date(b.recoveryDate).getTime() - new Date(a.recoveryDate).getTime())

  const totalPages = historyData?.pageInfo.totalPages || 1
  const effectivePage = historyData?.pageInfo.page || currentPage
  // Clamp stale URL pages after filters or data refreshes change the result set.
  // react-doctor-disable-next-line react-doctor/no-set-state-in-effect -- pagination state must follow the available page range.
  useEffect(() => {
    if (!historyData || isPlaceholderData) return
    const nextPage = Math.max(totalPages, 1)
    if (currentPage > nextPage) setCurrentPage(nextPage)
  }, [historyData, isPlaceholderData, currentPage, totalPages])
  const paginatedGroups = sortedGroups
  const recoveredItemCount = (group: GroupedRecovery) => group.recoveries.length + relatedRecoveriesForGroup(group).length
  const visibleRecoveredItems = historyData?.summary.items || 0
  const visibleOfficeCount = historyData?.summary.offices || 0
  const latestRecoveryDate = historyData?.summary.latest ? new Date(historyData.summary.latest) : null
  const totalRecoveryGroups = historyData?.pageInfo.totalItems || 0
  const hasActiveFilters = Boolean(searchQuery || filters.recoveryType || filters.officeIds.length > 0 || filters.dateFrom || filters.dateTo)
  const filteredOfficeOptions = offices.filter((office) =>
    office.name.toLowerCase().includes(officeSearchQuery.trim().toLowerCase())
  )

  const handleRowClick = (group: GroupedRecovery) => {
    setSelectedGroup(group)
    setDetailOpen(true)
  }

  const updateFilters = (nextFilters: typeof filters) => {
    setFilters(nextFilters)
    setCurrentPage(1)
  }

  const updateSearchQuery = (nextQuery: string) => {
    setSearchQuery(nextQuery)
    setCurrentPage(1)
  }

  const clearFilters = () => {
    setFilters({ recoveryType: '', officeIds: [], dateFrom: '', dateTo: '' })
    setSearchQuery('')
    setCurrentPage(1)
  }

  if (loading) {
    return <HistoryPageLoading title="Recovery history" description="Complete history of all equipment recoveries." />
  }
  const activeFilterChips = [
    searchQuery ? { key: 'search', label: `Search: ${searchQuery}`, onRemove: () => updateSearchQuery('') } : null,
    filters.recoveryType ? { key: 'type', label: `Type: ${filters.recoveryType === 'office' ? 'Office stock' : 'Employee'}`, onRemove: () => updateFilters({ ...filters, recoveryType: '' }) } : null,
    filters.officeIds.length > 0 ? { key: 'offices', label: `Offices: ${filters.officeIds.length}`, onRemove: () => updateFilters({ ...filters, officeIds: [] }) } : null,
    filters.dateFrom ? { key: 'from', label: `From: ${filters.dateFrom}`, onRemove: () => updateFilters({ ...filters, dateFrom: '' }) } : null,
    filters.dateTo ? { key: 'to', label: `To: ${filters.dateTo}`, onRemove: () => updateFilters({ ...filters, dateTo: '' }) } : null,
  ].filter((chip): chip is NonNullable<typeof chip> => chip !== null)

  if (isError && !historyData) {
    return (
      <div className="w-full space-y-5 px-4 py-4 md:px-6 md:py-6">
        <div className="rounded-lg border border-border/80 bg-card px-4 py-4 shadow-sm md:px-5">
          <h1 className="text-2xl font-semibold tracking-tight">Recovery history</h1>
          <p className="mt-1 text-sm text-muted-foreground">Complete history of all equipment recoveries.</p>
        </div>
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-lg font-medium">Recovery history couldn&apos;t be loaded</p>
            <p className="mt-2 text-sm text-muted-foreground">{error instanceof Error ? error.message : 'Check your connection and try again.'}</p>
            <Button type="button" className="mt-4" onClick={() => refetch()}>Retry</Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="w-full space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <section className="rounded-lg border border-border/70 bg-card">
        {isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
            <span>Latest data could not be refreshed. Showing the last available results.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
          </div>
        ) : null}
        <div className="flex flex-col gap-4 p-4 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
            <RefreshCw className="h-5 w-5" weight="duotone" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Recovery history</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Recovered assets grouped by employee, destination, ticket, and engineer.</p>
          </div>
        </div>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <HistoryMetricCard
          label="Visible recoveries"
          value={totalRecoveryGroups.toLocaleString()}
          caption={`${recoveries.length.toLocaleString()} recovery records`}
          icon={ArrowClockwise}
          tone="accent"
        />
        <HistoryMetricCard
          label="Recovered items"
          value={visibleRecoveredItems.toLocaleString()}
          caption="Items in visible groups"
          icon={Package}
        />
        <HistoryMetricCard
          label="Office coverage"
          value={visibleOfficeCount.toLocaleString()}
          caption={filters.officeIds.length > 0 ? `${filters.officeIds.length} selected filter${filters.officeIds.length !== 1 ? 's' : ''}` : 'All offices included'}
          icon={Buildings}
        />
        <HistoryMetricCard
          label="Latest recovery"
          value={latestRecoveryDate ? format(latestRecoveryDate, 'MMM dd') : '-'}
          caption={latestRecoveryDate ? format(latestRecoveryDate, 'yyyy, h:mm a') : 'No visible records'}
          icon={CalendarBlank}
        />
      </section>

      {/* Filters */}
      <section className="rounded-lg border border-border/70 bg-card">
        <div className="grid gap-3 p-4 lg:grid-cols-[220px_160px_160px_180px_160px_minmax(260px,1fr)_auto] lg:items-end">
            <div className="order-4 space-y-2">
              <Label htmlFor="filter-recovery-type" className="text-xs font-medium text-muted-foreground">Recovery type</Label>
                <FilterDropdown
                  id="filter-recovery-type"
                  ariaLabel="Filter recoveries by recovery type"
                  value={filters.recoveryType}
                  onChange={(value) => updateFilters({ ...filters, recoveryType: value })}
                  options={[
                    { value: '', label: 'All Types' },
                    { value: 'office', label: 'Office Stock' },
                    { value: 'employee', label: 'Employee (Logistic)' },
                  ]}
                />
              </div>
            <div className="order-1 space-y-2">
              <Label htmlFor="recovery-offices-trigger" className="text-xs font-medium text-muted-foreground">Offices</Label>
              <div className="relative" ref={officesDropdownRef}>
                <button
                  id="recovery-offices-trigger"
                  type="button"
                  aria-expanded={officesDropdownOpen}
                  aria-controls="recovery-offices-options"
                  onClick={() => {
                    const nextOpen = !officesDropdownOpen
                    if (nextOpen) {
                      setOfficeSearchQuery('')
                    }
                    setOfficesDropdownOpen(nextOpen)
                  }}
                  className="flex h-10 w-full items-center justify-between rounded border border-input bg-background px-3 text-sm transition-colors hover:bg-muted/40"
                >
                  <span className={filters.officeIds && filters.officeIds.length > 0 ? 'text-muted-foreground' : ''}>
                    {filters.officeIds && filters.officeIds.length > 0
                      ? filters.officeIds.length === 1
                        ? officeNameById.get(filters.officeIds[0]) || 'Selected'
                        : `${filters.officeIds.length} selected`
                      : 'All'}
                  </span>
                  <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${officesDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {officesDropdownOpen && (
                  <div id="recovery-offices-options" className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border border-border/80 bg-popover shadow-lg">
                    <div className="border-b border-border/70 p-2">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          ref={officeSearchInputRef}
                          value={officeSearchQuery}
                          onChange={(event) => setOfficeSearchQuery(event.target.value)}
                          placeholder="Search offices..."
                          className="h-8 pl-8 pr-8 text-sm"
                        />
                        {officeSearchQuery && (
                          <button
                            type="button"
                            aria-label="Clear office search"
                            onClick={() => setOfficeSearchQuery('')}
                            className="absolute right-1.5 top-1/2 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="max-h-[11.25rem] space-y-1 overflow-y-auto p-2">
                      <button
                        type="button"
                        onClick={() => {
                          updateFilters({ ...filters, officeIds: [] })
                        }}
                        className={`flex w-full items-center gap-2 p-2 rounded hover:bg-accent cursor-pointer transition-colors ${
                          (!filters.officeIds || filters.officeIds.length === 0) ? 'bg-accent' : ''
                        }`}
                      >
                        <span className="text-sm">All</span>
                      </button>
                      {filteredOfficeOptions.map((office) => (
                        <label
                          key={office.id}
                          className="flex items-center gap-2 p-2 rounded hover:bg-accent cursor-pointer transition-colors"
                        >
                          <input
                            type="checkbox"
                            checked={selectedOfficeIds.has(office.id)}
                            onChange={(e) => {
                              const currentIds = filters.officeIds || []
                              if (e.target.checked) {
                                updateFilters({ ...filters, officeIds: [...currentIds, office.id] })
                              } else {
                                updateFilters({ ...filters, officeIds: currentIds.filter(id => id !== office.id) })
                              }
                            }}
                            className="h-4 w-4 rounded border-border"
                          />
                          <span className="text-sm">{office.name}</span>
                        </label>
                      ))}
                      {filteredOfficeOptions.length === 0 ? (
                        <div className="px-2 py-2 text-sm text-muted-foreground">No matching offices</div>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="order-2 space-y-2">
              <Label htmlFor="filter-date-from" className="text-xs font-medium text-muted-foreground">Date from</Label>
                <DateInput
                  id="filter-date-from"
                  value={filters.dateFrom}
                  aria-invalid={dateRangeInvalid}
                  aria-describedby={dateRangeInvalid ? 'recovery-date-error' : undefined}
                  onChange={(value) => updateFilters({ ...filters, dateFrom: value })}
                  className="w-full"
                />
              </div>
            <div className="order-3 space-y-2">
              <Label htmlFor="filter-date-to" className="text-xs font-medium text-muted-foreground">Date to</Label>
                <DateInput
                  id="filter-date-to"
                  value={filters.dateTo}
                  aria-invalid={dateRangeInvalid}
                  aria-describedby={dateRangeInvalid ? 'recovery-date-error' : undefined}
                  onChange={(value) => updateFilters({ ...filters, dateTo: value })}
                  className="w-full"
                />
              </div>
            <DateRangePresets
              id="recovery-quick-range"
              className="order-5"
              value={{ from: filters.dateFrom, to: filters.dateTo }}
              onChange={({ from, to }) => updateFilters({ ...filters, dateFrom: from, dateTo: to })}
            />
            <div className="order-6 space-y-2">
              <Label htmlFor="search-recoveries" className="text-xs font-medium text-muted-foreground">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="search-recoveries"
                  type="text"
                  placeholder="Search recoveries..."
                  value={searchQuery}
                  onChange={(e) => updateSearchQuery(e.target.value)}
                  className="pl-9"
                />
                {searchQuery && (
                  <button type="button"
                    aria-label="Clear recovery history search"
                    onClick={() => updateSearchQuery('')}
                    className="absolute right-2 top-2.5"
                  >
                    <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                  </button>
                )}
              </div>
            </div>
            <div className="order-7 flex items-center justify-end gap-2">
              {hasActiveFilters && (
                <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                  <X className="h-4 w-4" />
                  Clear
                </Button>
              )}
            </div>
        </div>
        <ActiveFilterChips filters={activeFilterChips} onClear={clearFilters} />
        {dateRangeInvalid ? (
          <p id="recovery-date-error" role="alert" className="px-4 pb-4 text-sm text-destructive">
            Date from must be on or before date to. Adjust the range to update results.
          </p>
        ) : null}
      </section>

      {/* Recovery History Table */}
      <section className="border-y border-border/70 bg-background">
        <div className="px-1 py-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-base font-semibold">Recovery history</div>
              <div className="text-sm text-muted-foreground">
                Showing {paginatedGroups.length} of {totalRecoveryGroups} entries
              </div>
            </div>
          </div>
        </div>
        <div className="pb-4">
          {paginatedGroups.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Package className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>{hasActiveFilters ? 'No recoveries match the current filters' : 'No recovery records yet'}</p>
              {hasActiveFilters ? <Button type="button" variant="outline" size="sm" className="mt-4" onClick={clearFilters}>Clear all filters</Button> : null}
            </div>
          ) : (
            <>
            <div className="space-y-3 md:hidden">
              {paginatedGroups.map((group) => {
                const primaryRecovery = group.recoveries[0]
                return (
                  <button
                    key={`${getRecoveryGroupKey(group)}-mobile`}
                    type="button"
                    className="w-full rounded-lg border border-border/80 bg-card p-3 text-left shadow-sm transition-[border-color,background-color] hover:border-primary/30 hover:bg-muted/25"
                    onClick={() => handleRowClick(group)}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-muted-foreground">From employee</div>
                        <div className="mt-1 truncate text-sm font-semibold">{group.fromEmployee.name}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">{group.fromEmployee.office.name}</div>
                      </div>
                      <div className="shrink-0 rounded-md border border-primary/15 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary tabular-nums">
                        {recoveredItemCount(group)} {recoveredItemCount(group) === 1 ? 'item' : 'items'}
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-3 text-xs">
                      <div>
                        <div className="text-muted-foreground">Recovery date</div>
                        <div className="mt-1 font-medium tabular-nums">{format(new Date(group.recoveryDate), 'MMM dd, yyyy, h:mm a')}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Recovered by</div>
                        <div className="mt-1 truncate font-medium">{primaryRecovery?.recoveredBy && primaryRecovery.recoveredBy !== '-' ? primaryRecovery.recoveredBy : '-'}</div>
                      </div>
                      <div className="col-span-2">
                        <div className="text-muted-foreground">Offboarding ticket</div>
                        <div className="mt-1 truncate font-mono font-medium">{primaryRecovery?.offboardingTicket || '-'}</div>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
            <div className="hidden overflow-hidden rounded-md border border-border/80 md:block">
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-[21%] text-xs font-medium">From employee</TableHead>
                    <TableHead className="w-[16%] text-xs font-medium">Recovery date</TableHead>
                    <TableHead className="w-[12%] text-xs font-medium">Equipment</TableHead>
                    <TableHead className="w-[18%] text-xs font-medium">Offboarding ticket</TableHead>
                    <TableHead className="w-[21%] text-xs font-medium">Recovered by</TableHead>
                    <TableHead className="w-[12%] text-right text-xs font-medium">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedGroups.map((group) => (
                      <TableRow
                        key={getRecoveryGroupKey(group)}
                        className="hover:bg-muted/50 dark:hover:bg-muted/20 transition-colors"
                      >
                        <TableCell className="font-medium">
                          <div className="flex min-w-0 items-center gap-3">
                            <EmployeeAvatar name={group.fromEmployee.name} />
                            <div className="min-w-0">
                            <div>
                              {group.fromEmployeeId ? (
                                <a
                                  href={`/employees/${group.fromEmployeeId}`}
                                  className="block truncate hover:underline hover:text-primary transition-colors"
                                >
                                  {group.fromEmployee.name}
                                </a>
                              ) : (
                                group.fromEmployee.name
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">{group.fromEmployee.office.name}</div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {format(new Date(group.recoveryDate), 'MMM dd, yyyy, h:mm a')}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-md font-semibold text-sm">
                            {recoveredItemCount(group)} {recoveredItemCount(group) === 1 ? 'item' : 'items'}
                          </span>
                        </TableCell>
                        <TableCell>
                          {group.recoveries[0]?.offboardingTicket ? (
                            jiraEnabled && jiraBaseUrl ? (
                              <a
                                href={createJiraLink(group.recoveries[0].offboardingTicket, jiraBaseUrl) || '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline font-medium"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {group.recoveries[0].offboardingTicket}
                              </a>
                            ) : (
                              <span className="font-mono text-sm">{group.recoveries[0].offboardingTicket}</span>
                            )
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {group.recoveries[0]?.recoveredBy && group.recoveries[0]?.recoveredBy !== '-' ? (
                            <a
                              href={`/profile?username=${encodeURIComponent(group.recoveries[0]?.recoveredBy)}`}
                              className="text-sm font-medium hover:underline hover:text-primary transition-colors"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {group.recoveries[0]?.recoveredBy}
                            </a>
                          ) : (
                            <span className="text-sm font-medium">-</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button type="button" variant="ghost" size="sm" aria-label={`View recovery details for ${group.fromEmployee.name}`} onClick={() => handleRowClick(group)}>
                            View details
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
            </div>
            </>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <SharedPagination page={effectivePage} pageCount={totalPages} pageSize={itemsPerPage} totalItems={totalRecoveryGroups} itemLabel="entries" onPageChange={setCurrentPage} disabled={isFetching && isPlaceholderData} className="mt-4" />
          )}
        </div>
      </section>

      <DetailSidePanel
        size="wide"
        open={detailOpen}
        onOpenChange={setDetailOpen}
        title="Recovery details"
        description={
          selectedGroup
            ? `Assets recovered from ${selectedGroup.fromEmployee.name} on ${format(new Date(selectedGroup.recoveryDate), 'MMM dd, yyyy, h:mm a')}`
            : undefined
        }
        contentClassName="p-4"
      >
          {selectedGroup && (
            <DetailSidePanelSections>
              {/* Compact Summary Row */}
              <div className="grid gap-3 md:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground mb-1">From Employee</div>
                  <div className="text-sm font-medium">
                    {selectedGroup.fromEmployeeId ? (
                      <a
                        href={`/employees/${selectedGroup.fromEmployeeId}`}
                        className="hover:underline hover:text-primary transition-colors"
                      >
                        {selectedGroup.fromEmployee.name}
                      </a>
                    ) : (
                      selectedGroup.fromEmployee.name
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">{selectedGroup.fromEmployee.office.name}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Recovery Date</div>
                  <div className="text-sm font-medium">{format(new Date(selectedGroup.recoveryDate), 'MMM dd, yyyy, h:mm a')}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Recovered By</div>
                  <div className="text-sm font-medium">
                    {selectedGroup.recoveries[0]?.recoveredBy && selectedGroup.recoveries[0]?.recoveredBy !== '-' ? (
                      <a
                        href={`/profile?username=${encodeURIComponent(selectedGroup.recoveries[0]?.recoveredBy)}`}
                        className="hover:underline hover:text-primary transition-colors"
                      >
                        {selectedGroup.recoveries[0]?.recoveredBy}
                      </a>
                    ) : (
                      '-'
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Offboarding Ticket</div>
                  <div className="text-sm font-medium">
                    {selectedGroup.recoveries[0]?.offboardingTicket ? (
                      jiraEnabled && jiraBaseUrl ? (
                        <a
                          href={createJiraLink(selectedGroup.recoveries[0].offboardingTicket, jiraBaseUrl) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline"
                        >
                          {selectedGroup.recoveries[0].offboardingTicket}
                        </a>
                      ) : (
                        <span className="font-mono text-sm">{selectedGroup.recoveries[0].offboardingTicket}</span>
                      )
                    ) : (
                      '-'
                    )}
                  </div>
                </div>
              </div>

              {/* Equipment Table */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Package className="h-4 w-4" />
                    Recovered Equipment & Accessories ({selectedGroup.recoveries.length + selectedAccessoryRecoveries.length})
                  </h3>
                </div>
                <div className="overflow-hidden rounded-lg border border-border/80">
                  <Table className="table-fixed">
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-[40%] text-xs font-medium">Equipment</TableHead>
                        <TableHead className="w-[22%] text-xs font-medium">Recovery type</TableHead>
                        <TableHead className="w-[38%] text-xs font-medium">Destination</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedGroup.recoveries.map((recovery) => (
                        <TableRow key={recovery.id} className="hover:bg-muted/50">
                          <TableCell className="align-top text-sm">
                            {recovery.equipment ? (
                              <EquipmentIdentityTooltip
                                name={recovery.equipment.equipmentType.name}
                                identifiers={{
                                  assetTag: recovery.equipment.assetTag,
                                  serialNumber: recovery.equipment.serialNumber,
                                  imei: recovery.equipment.imei,
                                }}
                              />
                            ) : '-'}
                          </TableCell>
                          <TableCell className="align-top">
                            <DetailPill variant={recovery.recoveryType === 'office' ? 'emphasis' : 'neutral'}>
                              {recovery.recoveryType === 'office' ? 'Office Stock' : 'Employee (Logistic)'}
                            </DetailPill>
                          </TableCell>
                          <TableCell className="align-top text-sm">
                            <span className="min-w-0 break-words leading-5">
                              {recovery.recoveryType === 'office'
                                ? recovery.toOffice?.name || '-'
                                : recovery.toEmployee
                                ? recovery.toEmployee.id ? (
                                    <a
                                      href={`/employees/${recovery.toEmployee.id}`}
                                      className="hover:underline hover:text-primary transition-colors"
                                    >
                                      {recovery.toEmployee.name} ({recovery.toEmployee.office.name})
                                    </a>
                                  ) : (
                                    `${recovery.toEmployee.name} (${recovery.toEmployee.office.name})`
                                  )
                                : '-'}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {selectedAccessoryRecoveries.length > 0 && <div className="mt-3 overflow-hidden rounded-lg border border-border/80"><Table><TableHeader><TableRow className="bg-muted/50"><TableHead>Accessory</TableHead><TableHead>Destination</TableHead></TableRow></TableHeader><TableBody>{selectedAccessoryRecoveries.map((entry: any) => { const name = String(entry.details.accessoryName || entry.details.name || 'Accessory'); return <TableRow key={entry.id}><TableCell className="font-medium"><EquipmentIdentityTooltip name={name} identifiers={{ assetTag: String(entry.details.assetTag || '') || null, serialNumber: String(entry.details.serialNumber || '') || null, imei: String(entry.details.imei || '') || null }} /></TableCell><TableCell>{String(entry.details.toOfficeName || entry.details.toEmployeeName || 'Stock')}</TableCell></TableRow> })}</TableBody></Table></div>}
              </div>
              <div><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold">Recovered Licenses ({selectedLicenseRecoveries.length})</h3></div>{selectedLicenseRecoveries.length === 0 ? <div className="rounded-lg border border-dashed border-border/80 px-3 py-5 text-sm text-muted-foreground">No licenses were recovered in this operation.</div> : <div className="overflow-hidden rounded-lg border border-border/80"><Table><TableHeader><TableRow className="bg-muted/50"><TableHead>License</TableHead><TableHead>Key / seat</TableHead><TableHead>Recovered</TableHead><TableHead>Engineer</TableHead></TableRow></TableHeader><TableBody>{selectedLicenseRecoveries.map((entry: any) => <TableRow key={entry.id}><TableCell className="font-medium">{String(entry.details.productName || entry.details.licenseName || 'License')}</TableCell><TableCell><RevealValue value={String(entry.details.licenseKey || entry.details.key || '')} /></TableCell><TableCell>{format(new Date(entry.createdAt), 'MMM dd, yyyy, h:mm a')}</TableCell><TableCell className="font-medium">{entry.user?.name || entry.user?.username || 'System'}</TableCell></TableRow>)}</TableBody></Table></div>}</div>
            </DetailSidePanelSections>
          )}
      </DetailSidePanel>
    </div>
  )
}

export default function RecoveryHistoryPage() {
  return useRecoveryHistoryPage()
}
