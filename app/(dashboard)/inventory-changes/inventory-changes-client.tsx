'use client'

import { useState, useEffect, useRef } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Input } from '@/components/ui/input'
import { DateInput } from '@/components/ui/date-input'
import { Label } from '@/components/ui/label'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { Buildings, Calendar, CaretDown, CaretLeft, CaretRight, MagnifyingGlass, Package, Warehouse, X } from '@phosphor-icons/react'
import { format } from 'date-fns'
import Link from 'next/link'
import { useUrlParams } from '@/lib/url-params'
import { BucketTable } from '@/components/inventory-changes/bucket-table'
import { TicketLinks } from '@/components/inventory-changes/ticket-links'
import { DetailPill, type DetailPillVariant } from '@/components/ui/detail-pill'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { HistoryMetricCard } from '@/components/history/history-metric-card'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { useQuery } from '@tanstack/react-query'
import { ActiveFilterChips } from '@/components/history/active-filter-chips'
import { DateRangePresets } from '@/components/history/date-range-presets'
import { HistoryPageLoading } from '@/components/history/history-page-loading'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import { searchPlaceholder } from '@/lib/search-contracts'
import {
  buildInventoryChangesSearchParams,
  createInventoryChangesQueryKey,
  type InventoryChangesFilters,
} from '@/lib/inventory-changes-query'
import { EquipmentIdentityTooltip, LicenseIdentityTooltip } from '@/components/history/equipment-identity-tooltip'
import { getEquipmentIdentifiers } from '@/lib/equipment-identity-tooltip-data'

const ChevronDown = CaretDown
const ChevronLeft = CaretLeft
const ChevronRight = CaretRight
const Search = MagnifyingGlass

interface InventoryChange {
  id: string
  user: {
    id: string
    name: string | null
    username: string
  }
  action: string
  entity: string
  entityId: string | null
  details: any
  enrichedDetails?: any
  humanReadableDetails?: string | null
  createdAt: Date | string
  office?: {
    name: string
  }
  equipment?: {
    equipmentType: {
      name: string
    }
    assetTag?: string | null
    serialNumber: string | null
    imei?: string | null
  }
}

interface GroupedInventoryChange {
  officeId: string
  office: string
  action: string
  changeDate: string
  changes: InventoryChange[]
}

function getInventoryChangeGroupKey(group: GroupedInventoryChange) {
  const changeIds = group.changes.map((change) => change.id).join('-')
  return `${group.officeId}-${group.action}-${group.changeDate}-${changeIds}`
}

const parseDetails = (details: any) => {
  if (!details) return null
  if (typeof details === 'string') {
    try {
      return JSON.parse(details)
    } catch {
      return null
    }
  }
  return details
}

const getChangeDetails = (change: { details?: any; enrichedDetails?: any }) => {
  return change.enrichedDetails || parseDetails(change.details)
}

const getActionLabel = (action: string, change?: InventoryChange) => {
  const inventoryType = change ? getChangeDetails(change)?.inventoryType : null
  if (inventoryType) return `${inventoryType} ${action === 'CREATE' || action === 'UPSERT' ? 'Added / Updated' : formatStatusLabel(action)}`
  switch (action) {
    case 'CREATE':
      return 'Equipment Added'
    case 'UPDATE':
      return 'Updated'
    case 'DELETE':
      return 'Equipment Removed'
    case 'ASSIGN':
      if (change) {
        const details = getChangeDetails(change)
        if (details?.employee?.name) {
          return `Assigned to ${details.employee.name}`
        }
      }
      return 'Equipment Assigned'
    case 'TRANSFER':
      return 'Equipment Transferred'
    case 'RECOVER':
      return 'Equipment Recovered'
    default:
      return action
  }
}

const getEquipmentModel = (change: InventoryChange, details: any) => {
  return (
    change.equipment?.equipmentType?.name ||
    details?.equipmentTypeName ||
    details?.equipmentType?.name ||
    'Unknown'
  )
}

const getInventoryItemLabel = (change: InventoryChange, details: any) => {
  const name = getEquipmentModel(change, details)
  if (details?.inventoryType === 'License') {
    return <LicenseIdentityTooltip name={name} licenseKey={details?.licenseKey} />
  }

  return (
    <EquipmentIdentityTooltip
      name={name}
      identifiers={getEquipmentIdentifiers({
        ...details,
        assetTag: details?.assetTag || change.equipment?.assetTag,
        serialNumber: details?.serialNumber || change.equipment?.serialNumber,
        imei: details?.imei || change.equipment?.imei,
      })}
    />
  )
}

const getOfficeName = (change: InventoryChange, details: any) => {
  return details?.officeName || details?.office?.name || change.office?.name || 'Unknown'
}

const getChangedBy = (change: InventoryChange) => {
  return change.user?.name || change.user?.username || '-'
}

const getChangedByLink = (change: InventoryChange) => {
  const label = getChangedBy(change)
  if (!change.user?.id || label === '-') return label
  return (
    <Link href={`/profile?userId=${encodeURIComponent(change.user.id)}`} className="font-medium text-foreground transition-colors hover:text-primary hover:underline">
      {label}
    </Link>
  )
}

const getEmployeeLink = (name: string, id?: string | null) => {
  if (!id || !name || name === '-') return name || '-'
  return (
    <Link href={`/employees?selected=${encodeURIComponent(id)}`} className="font-medium text-foreground transition-colors hover:text-primary hover:underline">
      {name}
    </Link>
  )
}

const getDetailEmployeeLink = (details: any, prefix = 'employee') => {
  const nested = details?.[prefix]
  const id = nested?.id || details?.[`${prefix}Id`]
  const name = nested?.name || details?.[`${prefix}Name`] || '-'
  return getEmployeeLink(name, id)
}

const formatStatusLabel = (value: any) => {
  if (!value || typeof value !== 'string') return value
  const labels: Record<string, string> = {
    IN_STOCK: 'In Stock',
    ASSIGNED: 'Assigned',
    TRANSFERRED: 'Needs Retrieval',
    NEEDS_RETRIEVAL: 'Needs Retrieval',
    IN_REPAIR: 'In Repair',
    RECOVERED: 'Recovered',
    RETIRED: 'Retired',
    OFFICE_EQUIPMENT: 'Office Equipment',
  }
  return labels[value] || value.replace(/_/g, ' ')
}

const formatTitleCase = (value: any) => {
  if (!value || typeof value !== 'string') return value
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()
}

const getInventoryActionPillVariant = (action: string): DetailPillVariant => {
  if (action === 'CREATE') return 'success'
  if (action === 'UPDATE' || action === 'TRANSFER') return 'info'
  if (action === 'DELETE') return 'danger'
  if (action === 'RECOVER') return 'warning'
  if (action === 'ASSIGN') return 'emphasis'
  return 'neutral'
}

function ActionLabel({ action, change }: { action: string; change?: InventoryChange }) {
  if (action === 'ASSIGN' && change) {
    const details = getChangeDetails(change)
    if (details?.employee?.name) {
      if (details.employee?.id) {
        return (
          <span>
            Assigned to{' '}
            <Link
              href={`/employees/${details.employee.id}`}
              className="hover:underline hover:text-primary transition-colors font-medium"
            >
              {details.employee.name}
            </Link>
          </span>
        )
      }
      return `Assigned to ${details.employee.name}`
    }
  }
  return getActionLabel(action, change)
}

const getUpdateDiffs = (details: any) => {
  if (!details) return []
  type DiffPair = { label: string; oldKey: string; newKey: string; oldLabelKey?: string; newLabelKey?: string }
  const equipmentPairs: DiffPair[] = [
    { label: 'Serial Number', oldKey: 'oldSerialNumber', newKey: 'serialNumber' },
    { label: 'IMEI', oldKey: 'oldImei', newKey: 'imei' },
    { label: 'Office', oldKey: 'oldOfficeId', newKey: 'officeId', oldLabelKey: 'oldOfficeName', newLabelKey: 'officeName' },
    { label: 'Status', oldKey: 'oldStatus', newKey: 'newStatus' },
    { label: 'Lifecycle Start', oldKey: 'oldLifecycleStartDate', newKey: 'lifecycleStartDate' },
    { label: 'CPU', oldKey: 'oldCpu', newKey: 'cpu' },
    { label: 'RAM', oldKey: 'oldRam', newKey: 'ram' },
    { label: 'Storage', oldKey: 'oldStorage', newKey: 'storage' },
    { label: 'GPU', oldKey: 'oldGpu', newKey: 'gpu' },
    { label: 'Custom CPU', oldKey: 'oldCustomCpu', newKey: 'customCpu' },
    { label: 'Custom RAM', oldKey: 'oldCustomRam', newKey: 'customRam' },
    { label: 'Custom Storage', oldKey: 'oldCustomStorage', newKey: 'customStorage' },
    { label: 'Custom GPU', oldKey: 'oldCustomGpu', newKey: 'customGpu' },
  ]
  const inventoryPairs: DiffPair[] = [
    { label: 'Name', oldKey: 'oldName', newKey: 'name' },
    { label: 'Category', oldKey: 'oldCategoryName', newKey: 'categoryName' },
    { label: 'Office', oldKey: 'oldOfficeName', newKey: 'officeName' },
    { label: 'Asset Tag', oldKey: 'oldAssetTag', newKey: 'assetTag' },
    { label: 'Serial Number', oldKey: 'oldSerialNumber', newKey: 'serialNumber' },
    { label: 'Quantity', oldKey: 'oldQuantity', newKey: 'quantity' },
    { label: 'Minimum Stock', oldKey: 'oldMinimumStock', newKey: 'minimumStock' },
    { label: 'Status', oldKey: 'oldStatus', newKey: 'status' },
    { label: 'Cost', oldKey: 'oldUnitCost', newKey: 'unitCost' },
  ]
  const pairs = details.inventoryType && details.inventoryType !== 'Equipment' ? inventoryPairs : equipmentPairs

  return pairs.flatMap((pair) => {
    const fromValue = pair.oldLabelKey ? details?.[pair.oldLabelKey] : details?.[pair.oldKey]
    const toValue = pair.newLabelKey ? details?.[pair.newLabelKey] : details?.[pair.newKey]
    if (fromValue === undefined && toValue === undefined) return []
    if (fromValue === toValue) return []
    const formattedFrom = pair.label === 'Status' ? formatStatusLabel(fromValue) : fromValue
    const formattedTo = pair.label === 'Status' ? formatStatusLabel(toValue) : toValue
    return [{
      label: pair.label,
      from: formattedFrom ?? '-',
      to: formattedTo ?? '-',
    }]
  })
}

function useInventoryChangesPage() {
  const urlParams = useUrlParams()
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedGroup, setSelectedGroup] = useState<GroupedInventoryChange | null>(null)
  const [currentPage, setCurrentPage] = useState(() => {
    const pageFromUrl = parseInt(urlParams.getParam('page', '1'), 10)
    return pageFromUrl > 0 ? pageFromUrl : 1
  })
  const itemsPerPage = DEFAULT_PAGE_SIZE
  const [searchQuery, setSearchQuery] = useState(() => urlParams.getParam('search', ''))
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchQuery)

  // Filters
  const [filters, setFilters] = useState(() => ({
    action: urlParams.getParam('action', ''),
    officeIds: urlParams.getArrayParam('offices'),
    dateFrom: urlParams.getParam('dateFrom', ''),
    dateTo: urlParams.getParam('dateTo', ''),
  }))
  const dateRangeInvalid = Boolean(filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo)
  const [officesDropdownOpen, setOfficesDropdownOpen] = useState(false)
  const officesDropdownRef = useRef<HTMLDivElement>(null)
  const officeSearchInputRef = useRef<HTMLInputElement>(null)
  const [officeSearchQuery, setOfficeSearchQuery] = useState('')

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearchQuery(searchQuery), searchQuery ? 250 : 0)
    return () => window.clearTimeout(timeout)
  }, [searchQuery])

  const inventoryChangesFilters: InventoryChangesFilters = {
    ...filters,
    search: debouncedSearchQuery,
  }
  const inventoryChangesQueryKey = createInventoryChangesQueryKey(
    inventoryChangesFilters,
    currentPage,
    itemsPerPage,
  )
  const inventoryChangesQuery = useQuery({
    queryKey: inventoryChangesQueryKey,
    queryFn: async ({ signal }) => {
      const params = buildInventoryChangesSearchParams(
        inventoryChangesFilters,
        currentPage,
        itemsPerPage,
        new Date().getTimezoneOffset(),
      )

      const response = await fetch(`/api/inventory-changes?${params.toString()}`, { signal })
      if (!response.ok) throw new Error('Failed to fetch inventory changes')
      return response.json()
    },
    enabled: !dateRangeInvalid,
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      inventoryChangesQueryKey,
      1,
    ),
  })

  const responseData = inventoryChangesQuery.data || {}
  const groups: GroupedInventoryChange[] = Array.isArray(responseData.groups) ? responseData.groups : []
  const offices: Array<{ id: string; name: string }> = Array.isArray(responseData.offices) ? responseData.offices : []
  const jiraBaseUrl = typeof responseData.jiraBaseUrl === 'string' ? responseData.jiraBaseUrl : null
  const totalGroups = typeof responseData.totalGroups === 'number' ? responseData.totalGroups : 0
  const serverTotalPages = typeof responseData.totalPages === 'number' ? Math.max(1, responseData.totalPages) : 1
  const summary = {
    changedItems: typeof responseData.summary?.changedItems === 'number' ? responseData.summary.changedItems : 0,
    officeCount: typeof responseData.summary?.officeCount === 'number' ? responseData.summary.officeCount : 0,
    latestChangeDate: typeof responseData.summary?.latestChangeDate === 'string' ? responseData.summary.latestChangeDate : null,
  }
  const loading = inventoryChangesQuery.isLoading

  useEffect(() => {
    if (!officesDropdownOpen) return
    const frame = window.requestAnimationFrame(() => officeSearchInputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [officesDropdownOpen])

  // Update URL when filters change
  useEffect(() => {
    urlParams.updateUrl({
      action: filters.action || null,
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

  const totalPages = serverTotalPages
  const responsePage = typeof responseData.page === 'number' ? responseData.page : currentPage
  const effectivePage = Math.min(Math.max(1, responsePage), totalPages)
  const paginationPending = inventoryChangesQuery.isFetching && inventoryChangesQuery.isPlaceholderData
  const paginatedGroups = groups
  const visibleChangedItems = summary.changedItems
  const visibleOfficeCount = summary.officeCount
  const latestChangeDate = summary.latestChangeDate ? new Date(summary.latestChangeDate) : null
  const hasActiveFilters = Boolean(searchQuery || filters.action || filters.officeIds.length > 0 || filters.dateFrom || filters.dateTo)
  const selectedOfficeIds = new Set(filters.officeIds)
  const filteredOfficeOptions = offices.filter((office) =>
    office.name.toLowerCase().includes(officeSearchQuery.trim().toLowerCase())
  )

  // Keep bookmarked page numbers inside the result set once the server total is known.
  // During a page transition React Query has no data for the new query key yet;
  // treating that temporary state as one page would immediately reset page 2+
  // back to page 1 and abort the requested page fetch.
  // react-doctor-disable-next-line react-doctor/no-set-state-in-effect -- URL pagination must be normalized after receiving the server-computed total.
  useEffect(() => {
    if (!inventoryChangesQuery.data || inventoryChangesQuery.isPlaceholderData) return
    if (currentPage > totalPages) setCurrentPage(totalPages)
  }, [currentPage, totalPages, inventoryChangesQuery.data, inventoryChangesQuery.isPlaceholderData])

  const handleRowClick = (group: GroupedInventoryChange) => {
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
    setFilters({
      action: '',
      officeIds: [],
      dateFrom: '',
      dateTo: '',
    })
    setSearchQuery('')
    setCurrentPage(1)
  }

  if (loading) {
    return <HistoryPageLoading title="Inventory changes" description="Complete history of all inventory modifications." />
  }
  const activeFilterChips = [
    searchQuery ? { key: 'search', label: `Search: ${searchQuery}`, onRemove: () => updateSearchQuery('') } : null,
    filters.action ? { key: 'action', label: `Action: ${formatStatusLabel(filters.action)}`, onRemove: () => updateFilters({ ...filters, action: '' }) } : null,
    filters.officeIds.length > 0 ? { key: 'offices', label: `Offices: ${filters.officeIds.length}`, onRemove: () => updateFilters({ ...filters, officeIds: [] }) } : null,
    filters.dateFrom ? { key: 'from', label: `From: ${filters.dateFrom}`, onRemove: () => updateFilters({ ...filters, dateFrom: '' }) } : null,
    filters.dateTo ? { key: 'to', label: `To: ${filters.dateTo}`, onRemove: () => updateFilters({ ...filters, dateTo: '' }) } : null,
  ].filter((chip): chip is NonNullable<typeof chip> => chip !== null)

  if (inventoryChangesQuery.isError && !inventoryChangesQuery.data) {
    return (
      <div className="w-full space-y-5 px-4 py-4 md:px-6 md:py-6">
        <div className="rounded-lg border border-border/80 bg-card p-8 text-center">
          <h1 className="text-2xl font-semibold">Inventory changes couldn&apos;t be loaded</h1>
          <p className="mt-2 text-sm text-muted-foreground">Check your connection and try again.</p>
          <Button type="button" className="mt-4" onClick={() => inventoryChangesQuery.refetch()}>Retry</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <section className="rounded-lg border border-border/80 bg-card px-4 py-4 shadow-sm md:px-5">
        {inventoryChangesQuery.isError ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
            <span>Latest inventory changes could not be refreshed. Showing the last available results.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => inventoryChangesQuery.refetch()}>Retry</Button>
          </div>
        ) : null}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
              <Warehouse className="h-5 w-5" weight="duotone" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Inventory changes</h1>
              <p className="mt-1 text-sm text-muted-foreground">Complete history of all inventory modifications.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <HistoryMetricCard
          label="Visible changes"
          value={totalGroups}
          caption={`Showing ${paginatedGroups.length} on this page`}
          icon={Warehouse}
        />
        <HistoryMetricCard
          label="Changed items"
          value={visibleChangedItems}
          caption="Total items in current result set"
          icon={Package}
        />
        <HistoryMetricCard
          label="Office coverage"
          value={visibleOfficeCount}
          caption="Affected office locations"
          icon={Buildings}
        />
        <HistoryMetricCard
          label="Latest change"
          value={latestChangeDate ? format(latestChangeDate, 'MMM dd') : '-'}
          caption={latestChangeDate ? format(latestChangeDate, 'yyyy, h:mm a') : 'No activity in view'}
          icon={Calendar}
        />
      </section>

      {/* Filters */}
      <section className="rounded-lg border border-border/80 bg-card p-4 shadow-sm">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-[180px_220px_160px_160px_160px_minmax(220px,1fr)_auto] lg:items-end">
            <div className="order-2 space-y-2">
              <Label htmlFor="filter-action">Action</Label>
                <FilterDropdown
                  id="filter-action"
                  ariaLabel="Filter inventory changes by action"
                  value={filters.action}
                  onChange={(value) => updateFilters({ ...filters, action: value })}
                  options={[
                    { value: '', label: 'All Actions' },
                    { value: 'CREATE', label: 'Equipment Added' },
                    { value: 'UPDATE', label: 'Updated' },
                    { value: 'DELETE', label: 'Equipment Removed' },
                    { value: 'ASSIGN', label: 'Assigned' },
                    { value: 'TRANSFER', label: 'Transferred' },
                    { value: 'RECOVER', label: 'Recovered' },
                  ]}
                />
              </div>
            <div className="order-1 space-y-2">
              <Label htmlFor="inventory-changes-offices-trigger">Offices</Label>
              <div className="relative" ref={officesDropdownRef}>
                <button
                  id="inventory-changes-offices-trigger"
                  type="button"
                  aria-expanded={officesDropdownOpen}
                  aria-controls="inventory-changes-office-options"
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
                        ? offices.find(o => o.id === filters.officeIds[0])?.name || 'Selected'
                        : `${filters.officeIds.length} selected`
                      : 'All'}
                  </span>
                  <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${officesDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {officesDropdownOpen && (
                  <div id="inventory-changes-office-options" className="absolute z-50 w-full mt-1 overflow-hidden rounded-md border bg-background shadow-lg">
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
                            className="w-4 h-4 rounded border-gray-300"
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
            <div className="order-3 space-y-2">
              <Label htmlFor="filter-date-from">Date from</Label>
                <DateInput
                  id="filter-date-from"
                  value={filters.dateFrom}
                  aria-invalid={dateRangeInvalid}
                  aria-describedby={dateRangeInvalid ? 'inventory-changes-date-error' : undefined}
                  onChange={(value) => updateFilters({ ...filters, dateFrom: value })}
                  className="w-full"
                />
              </div>
            <div className="order-4 space-y-2">
              <Label htmlFor="filter-date-to">Date to</Label>
                <DateInput
                  id="filter-date-to"
                  value={filters.dateTo}
                  aria-invalid={dateRangeInvalid}
                  aria-describedby={dateRangeInvalid ? 'inventory-changes-date-error' : undefined}
                  onChange={(value) => updateFilters({ ...filters, dateTo: value })}
                  className="w-full"
                />
              </div>
            <DateRangePresets
              id="inventory-changes-quick-range"
              value={{ from: filters.dateFrom, to: filters.dateTo }}
              onChange={({ from, to }) => updateFilters({ ...filters, dateFrom: from, dateTo: to })}
            />
            <div className="order-5 space-y-2">
              <Label htmlFor="search-changes">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="search-changes"
                  type="text"
                  placeholder={searchPlaceholder('inventoryChanges')}
                  value={searchQuery}
                  onChange={(e) => updateSearchQuery(e.target.value)}
                  className="pl-9"
                />
                {searchQuery && (
                  <button type="button"
                    aria-label="Clear inventory changes search"
                    onClick={() => updateSearchQuery('')}
                    className="absolute right-2 top-2.5"
                  >
                    <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                  </button>
                )}
              </div>
            </div>
            {hasActiveFilters && (
              <Button type="button" variant="outline" onClick={clearFilters} className="order-6 h-10">
                Clear
              </Button>
            )}
          </div>
          <ActiveFilterChips filters={activeFilterChips} onClear={clearFilters} />
          {dateRangeInvalid ? <p id="inventory-changes-date-error" role="alert" className="pt-3 text-sm text-destructive">Date from must be on or before date to. No request will be made until the range is valid.</p> : null}
      </section>

      {/* Inventory Changes Table */}
      <section className="border-y border-border/70 bg-background">
        <div className="px-1 py-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-base font-semibold">Inventory changes</div>
              <div className="text-sm text-muted-foreground">
                Showing {paginatedGroups.length} of {totalGroups} {totalGroups !== 1 ? 'changes' : 'change'}
              </div>
            </div>
          </div>
        </div>
        <div className="pb-4">
          {dateRangeInvalid ? (
            <div className="py-12 text-center text-muted-foreground"><Calendar className="mx-auto mb-4 h-12 w-12 opacity-50" /><p>Choose a valid date range</p></div>
          ) : paginatedGroups.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Package className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>{hasActiveFilters ? 'No inventory changes match the current filters' : 'No inventory changes yet'}</p>
              {hasActiveFilters ? <Button type="button" variant="outline" size="sm" className="mt-4" onClick={clearFilters}>Clear all filters</Button> : null}
            </div>
          ) : (
            <>
            <div className="space-y-3 md:hidden">
              {paginatedGroups.map((group) => (
                <button
                  key={`${getInventoryChangeGroupKey(group)}-mobile`}
                  type="button"
                  className="w-full rounded-lg border border-border/80 bg-card p-3 text-left shadow-sm transition-[border-color,background-color] hover:border-primary/30 hover:bg-muted/25"
                  onClick={() => handleRowClick(group)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-muted-foreground">Office location</div>
                      <div className="mt-1 text-sm font-semibold">{group.office}</div>
                    </div>
                    <div className="shrink-0 rounded-md border border-primary/15 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary tabular-nums">
                      {group.changes.length} {group.changes.length === 1 ? 'item' : 'items'}
                    </div>
                  </div>
                  <div className="mt-3 space-y-2 border-t border-border/70 pt-3 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">Action taken</span>
                      <DetailPill variant={getInventoryActionPillVariant(group.action)} className="gap-1.5 py-1">
                        {getActionLabel(group.action, group.changes[0])}
                      </DetailPill>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">Change date</span>
                      <span className="text-right font-medium tabular-nums">{format(new Date(group.changeDate), 'MMM dd, yyyy, h:mm a')}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <div className="hidden overflow-hidden rounded-md border border-border/80 md:block">
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow className="bg-muted/50">
                      <TableHead className="w-[28%] text-xs font-medium">Office Location</TableHead>
                      <TableHead className="w-[22%] text-xs font-medium">Action taken</TableHead>
                      <TableHead className="w-[22%] text-xs font-medium">Change Date</TableHead>
                      <TableHead className="w-[16%] text-xs font-medium">Total Changes</TableHead>
                      <TableHead className="w-[12%] text-right text-xs font-medium">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedGroups.map((group) => (
                      <TableRow
                        key={getInventoryChangeGroupKey(group)}
                        className="hover:bg-muted/50 dark:hover:bg-muted/20 transition-colors"
                      >
                        <TableCell className="font-medium">{group.office}</TableCell>
                        <TableCell>
                          <DetailPill variant={getInventoryActionPillVariant(group.action)} className="gap-1.5 py-1">
                            {getActionLabel(group.action, group.changes[0])}
                          </DetailPill>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {format(new Date(group.changeDate), 'MMM dd, yyyy, h:mm a')}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-md font-semibold text-sm">
                            {group.changes.length} {group.changes.length === 1 ? 'item' : 'items'}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button type="button" variant="ghost" size="sm" aria-label={`View inventory change details for ${group.office}`} onClick={() => handleRowClick(group)}>View details</Button>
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
                <SharedPagination page={effectivePage} pageCount={totalPages} pageSize={itemsPerPage} totalItems={totalGroups} itemLabel="changes" onPageChange={setCurrentPage} disabled={paginationPending} className="mt-4" />
              )}
        </div>
      </section>

      <DetailSidePanel
        size="wide"
        open={detailOpen}
        onOpenChange={setDetailOpen}
        title="Inventory change details"
        description={
          selectedGroup ? (
            <span>
              <ActionLabel action={selectedGroup.action} change={selectedGroup.changes[0]} /> in {selectedGroup.office} on {format(new Date(selectedGroup.changeDate), 'MMM dd, yyyy, h:mm a')}
            </span>
          ) : undefined
        }
        contentClassName="p-4"
      >
          {selectedGroup && (
              <div className="mb-4 grid gap-3 rounded-lg border border-border/70 bg-muted/20 p-3 md:grid-cols-3">
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Office</div>
                  <div className="text-sm font-medium">{selectedGroup.office}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Action</div>
                  <div className="text-sm font-medium">
                    <DetailPill variant={getInventoryActionPillVariant(selectedGroup.action)} className="gap-1.5 py-1">
                      <ActionLabel action={selectedGroup.action} change={selectedGroup.changes[0]} />
                    </DetailPill>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Date</div>
                  <div className="text-sm font-medium">{format(new Date(selectedGroup.changeDate), 'MMM dd, yyyy, h:mm a')}</div>
                </div>
              </div>
            )}
          {selectedGroup && (
            <div className="space-y-4">
              {(() => {
                const added = selectedGroup.changes.filter((change) => change.action === 'CREATE')
                const removed = selectedGroup.changes.filter((change) => change.action === 'DELETE')
                const assigned = selectedGroup.changes.filter((change) => change.action === 'ASSIGN')
                const transferred = selectedGroup.changes.filter((change) => change.action === 'TRANSFER')
                const recovered = selectedGroup.changes.filter((change) => change.action === 'RECOVER')
                const updated = selectedGroup.changes.filter((change) => change.action === 'UPDATE')
                const licenseUpdates = updated.filter((change) => getChangeDetails(change)?.inventoryType === 'License')
                const standardUpdates = updated.filter((change) => getChangeDetails(change)?.inventoryType !== 'License')

                const addedRows = added.map((change) => {
                  const details = getChangeDetails(change) || {}
                  return [
                    getInventoryItemLabel(change, details),
                    getOfficeName(change, details),
                    <TicketLinks key="tickets" details={details} ticketKeys={['purchaseTicket', 'requestTicket']} jiraBaseUrl={jiraBaseUrl} />,
                    getChangedByLink(change),
                  ]
                })

                const removedRows = removed.map((change) => {
                  const details = getChangeDetails(change) || {}
                  return [
                    getInventoryItemLabel(change, details),
                    getOfficeName(change, details),
                    <TicketLinks key="tickets" details={details} ticketKeys={['purchaseTicket', 'requestTicket']} jiraBaseUrl={jiraBaseUrl} />,
                    getChangedByLink(change),
                  ]
                })

                const assignedRows = assigned.map((change) => {
                  const details = getChangeDetails(change) || {}
                  const employee = getDetailEmployeeLink(details, 'employee')
                  return [
                    getInventoryItemLabel(change, details),
                    employee,
                    getOfficeName(change, details),
                    <TicketLinks key="tickets" details={details} ticketKeys={['requestTicket', 'purchaseTicket']} jiraBaseUrl={jiraBaseUrl} />,
                    getChangedByLink(change),
                  ]
                })

                const transferredRows = transferred.map((change) => {
                  const details = getChangeDetails(change) || {}
                  const fromEmployee = getDetailEmployeeLink(details, 'fromEmployee')
                  const toEmployee = getDetailEmployeeLink(details, 'toEmployee')
                  return [
                    getInventoryItemLabel(change, details),
                    fromEmployee,
                    toEmployee,
                    getChangedByLink(change),
                  ]
                })

                const recoveredRows = recovered.map((change) => {
                  const details = getChangeDetails(change) || {}
                  const fromEmployee = getDetailEmployeeLink(details, 'fromEmployee')
                  const toOffice = details.toOffice?.name || details.toOfficeName || getOfficeName(change, details)
                  return [
                    getInventoryItemLabel(change, details),
                    fromEmployee,
                    toOffice,
                    formatTitleCase(details.recoveryType) || '-',
                    <TicketLinks key="tickets" details={details} ticketKeys={['offboardingTicket']} jiraBaseUrl={jiraBaseUrl} />,
                    getChangedByLink(change),
                  ]
                })

                const updateRows = standardUpdates.flatMap((change) => {
                  const details = getChangeDetails(change) || {}
                  const diffs = getUpdateDiffs(details)
                  const equipmentLabel = getInventoryItemLabel(change, details)

                  if (diffs.length === 0) {
                    return [[equipmentLabel, 'Updated', '-', '-', getChangedByLink(change)]]
                  }

                  return diffs.map((diff) => [
                    equipmentLabel,
                    diff.label,
                    diff.from,
                    diff.to,
                    getChangedByLink(change),
                  ])
                })
                const licenseUpdateRows = licenseUpdates.map((change) => {
                  const details = getChangeDetails(change) || {}
                  return [getInventoryItemLabel(change, details), formatStatusLabel(details.status || details.newStatus) || '-', details.startDate ? String(details.startDate).slice(0, 10) : '-', details.expirationDate ? String(details.expirationDate).slice(0, 10) : 'No expiration', details.unitCost == null ? '-' : `${details.unitCost} ${details.currency || ''}`.trim(), getChangedByLink(change)]
                })

                const hasDetails =
                  addedRows.length > 0 ||
                  removedRows.length > 0 ||
                  assignedRows.length > 0 ||
                  transferredRows.length > 0 ||
                  recoveredRows.length > 0 ||
                  updateRows.length > 0
                  || licenseUpdateRows.length > 0

                if (!hasDetails) {
                  const equipmentCounts = selectedGroup.changes.reduce((acc, change) => {
                    const details = getChangeDetails(change) || {}
                    const equipmentName = getEquipmentModel(change, details)
                    if (!acc[equipmentName]) {
                      acc[equipmentName] = 0
                    }
                    acc[equipmentName]++
                    return acc
                  }, {} as Record<string, number>)

                  return (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Package className="h-4 w-4" />
                    Inventory Items ({selectedGroup.changes.length})
                  </h3>
                </div>
                <div className="overflow-hidden rounded-lg border border-border/80">
                  <Table className="table-fixed">
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-[72%] text-xs font-medium">Item</TableHead>
                        <TableHead className="w-[28%] text-right text-xs font-medium">Quantity</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                            {Object.entries(equipmentCounts).map(([equipmentName, quantity]) => (
                          <TableRow key={equipmentName} className="hover:bg-muted/50">
                            <TableCell className="text-sm">{equipmentName}</TableCell>
                            <TableCell className="text-sm text-right font-medium">{quantity}</TableCell>
                          </TableRow>
                            ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
                  )
                }

                return (
                  <div className="space-y-5">
                    <BucketTable
                      title="Added to Inventory"
                      columns={[
                        { label: 'Item' },
                        { label: 'Office' },
                        { label: 'Tickets' },
                        { label: 'Engineer' },
                      ]}
                      rows={addedRows}
                    />
                    <BucketTable
                      title="Removed from Inventory"
                      columns={[
                        { label: 'Item' },
                        { label: 'Office' },
                        { label: 'Tickets' },
                        { label: 'Engineer' },
                      ]}
                      rows={removedRows}
                    />
                    <BucketTable
                      title="Assigned to Employee"
                      columns={[
                        { label: 'Item' },
                        { label: 'Employee' },
                        { label: 'Office' },
                        { label: 'Tickets' },
                        { label: 'Engineer' },
                      ]}
                      rows={assignedRows}
                    />
                    <BucketTable
                      title="Transferred"
                      columns={[
                        { label: 'Item' },
                        { label: 'From' },
                        { label: 'To' },
                        { label: 'Engineer' },
                      ]}
                      rows={transferredRows}
                    />
                    <BucketTable
                      title="Recovered"
                      columns={[
                        { label: 'Item' },
                        { label: 'From' },
                        { label: 'To Office' },
                        { label: 'Type' },
                        { label: 'Ticket' },
                        { label: 'Engineer' },
                      ]}
                      rows={recoveredRows}
                    />
                    <BucketTable
                      title="Updated Licenses"
                      columns={[{ label: 'Product' }, { label: 'Status' }, { label: 'Start' }, { label: 'Expires' }, { label: 'Cost' }, { label: 'Engineer' }]}
                      rows={licenseUpdateRows}
                    />
                    <BucketTable
                      title="Updated"
                      columns={[
                        { label: 'Equipment' },
                        { label: 'Field' },
                        { label: 'From' },
                        { label: 'To' },
                        { label: 'Engineer' },
                      ]}
                      rows={updateRows}
                    />
                  </div>
                )
              })()}
            </div>
          )}
      </DetailSidePanel>
    </div>
  )
}

export default function InventoryChangesPage() {
  return useInventoryChangesPage()
}
