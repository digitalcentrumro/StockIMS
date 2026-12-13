'use client'

import { useEffect, useState } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { format } from 'date-fns'
import { Buildings, CalendarBlank, CaretLeft, CaretRight, ClockCounterClockwise, Eye, MagnifyingGlass, Package } from '@phosphor-icons/react'
import { EquipmentHistoryModal } from '@/components/equipment/equipment-history-modal'
import { CopyButton } from '@/components/ui/copy-button'
import { useQuery } from '@tanstack/react-query'
import { DetailPill, type DetailPillVariant } from '@/components/ui/detail-pill'
import { formatEquipmentStatusLabel } from '@/lib/equipment-display'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { HistoryMetricCard } from '@/components/history/history-metric-card'
import { useUrlParams } from '@/lib/url-params'
import { ActiveFilterChips } from '@/components/history/active-filter-chips'
import { DateRangePresets } from '@/components/history/date-range-presets'
import { HistoryPageLoading } from '@/components/history/history-page-loading'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import {
  buildEquipmentHistorySearchParams,
  createEquipmentHistoryQueryKey,
  type EquipmentHistoryFilters,
} from '@/lib/equipment-history-query'

interface Equipment {
  id: string
  serialNumber: string | null
  equipmentType: {
    name: string
    category: string
  }
  office: {
    id: string
    name: string
  }
  status: string
  updatedAt?: string
  createdAt?: string
}

const ITEMS_PER_PAGE = DEFAULT_PAGE_SIZE

const getEquipmentStatusVariant = (status: string): DetailPillVariant => {
  if (status === 'IN_STOCK' || status === 'RECOVERED') return 'success'
  if (status === 'IN_REPAIR') return 'warning'
  if (status === 'ASSIGNED' || status === 'TRANSFERRED') return 'info'
  if (status === 'RETIRED') return 'neutral'
  return 'warning'
}

function useEquipmentHistoryPage() {
  const urlParams = useUrlParams()
  const [searchQuery, setSearchQuery] = useState(() => urlParams.getParam('search', ''))
  const [statusFilter, setStatusFilter] = useState(() => urlParams.getParam('status', ''))
  const [officeFilter, setOfficeFilter] = useState(() => urlParams.getParam('office', ''))
  const [dateFrom, setDateFrom] = useState(() => urlParams.getParam('dateFrom', ''))
  const [dateTo, setDateTo] = useState(() => urlParams.getParam('dateTo', ''))
  const [currentPage, setCurrentPage] = useState(() => {
    const page = Number(urlParams.getParam('page', '1'))
    return Number.isInteger(page) && page > 0 ? page : 1
  })
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null)
  const [historyModalOpen, setHistoryModalOpen] = useState(false)

  const dateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo)
  const equipmentHistoryFilters: EquipmentHistoryFilters = {
    search: searchQuery,
    status: statusFilter,
    officeId: officeFilter,
    dateFrom,
    dateTo,
  }
  const equipmentHistoryQueryKey = createEquipmentHistoryQueryKey(equipmentHistoryFilters, currentPage)
  const { data: equipmentResponse, isLoading: loading, isFetching, isPlaceholderData, isError, error, refetch } = useQuery<{
    equipment: Equipment[]
    total: number
    page: number
  }>({
    queryKey: equipmentHistoryQueryKey,
    enabled: !dateRangeInvalid,
    queryFn: async ({ signal }) => {
      const params = buildEquipmentHistorySearchParams(
        equipmentHistoryFilters,
        currentPage,
        ITEMS_PER_PAGE,
        new Date().getTimezoneOffset(),
      )

      const res = await fetch(`/api/equipment?${params.toString()}`, { signal })
      if (!res.ok) {
        throw new Error('Failed to fetch equipment')
      }
      const data = await res.json()
      if (data.equipment) {
        return {
          equipment: data.equipment || [],
          total: data.pagination?.total || data.equipment.length,
          page: data.pagination?.page || currentPage,
        }
      }
      if (Array.isArray(data)) {
        return {
          equipment: data,
          total: data.length,
          page: currentPage,
        }
      }
      return { equipment: [], total: 0, page: currentPage }
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      equipmentHistoryQueryKey,
      -1,
    ),
  })

  const { data: offices = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ['offices', 'equipment-history-filter'],
    queryFn: async () => {
      const response = await fetch('/api/offices')
      if (!response.ok) throw new Error('Failed to fetch offices')
      const data = await response.json()
      return Array.isArray(data) ? data : []
    },
  })

  const { data: stats } = useQuery<{ total: number; inStock: number; assigned: number; retired: number }>({
    queryKey: ['equipment-history', 'stats', officeFilter],
    queryFn: async () => {
      const response = await fetch(`/api/equipment/stats${officeFilter ? `?officeId=${encodeURIComponent(officeFilter)}` : ''}`)
      if (!response.ok) throw new Error('Failed to fetch equipment statistics')
      const data = await response.json()
      return data.summary || data
    },
  })

  const equipment = equipmentResponse?.equipment ?? []
  const total = equipmentResponse?.total ?? 0
  const totalPages = Math.ceil(total / ITEMS_PER_PAGE)
  const effectivePage = equipmentResponse?.page ?? currentPage
  const paginationPending = isFetching && isPlaceholderData
  const hasActiveFilters = Boolean(searchQuery || statusFilter || officeFilter || dateFrom || dateTo)

  useEffect(() => {
    urlParams.updateUrl({
      search: searchQuery || null,
      status: statusFilter || null,
      office: officeFilter || null,
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
      page: currentPage === 1 ? null : String(currentPage),
    }, { mode: 'history' })
  }, [searchQuery, statusFilter, officeFilter, dateFrom, dateTo, currentPage]) // eslint-disable-line react-doctor/exhaustive-deps
  const clearFilters = () => {
    setSearchQuery('')
    setStatusFilter('')
    setOfficeFilter('')
    setDateFrom('')
    setDateTo('')
    setCurrentPage(1)
  }
  const activeFilterChips = [
    searchQuery ? { key: 'search', label: `Serial: ${searchQuery}`, onRemove: () => { setSearchQuery(''); setCurrentPage(1) } } : null,
    statusFilter ? { key: 'status', label: `Status: ${formatEquipmentStatusLabel(statusFilter)}`, onRemove: () => { setStatusFilter(''); setCurrentPage(1) } } : null,
    officeFilter ? { key: 'office', label: `Office: ${offices.find((office) => office.id === officeFilter)?.name || 'Selected'}`, onRemove: () => { setOfficeFilter(''); setCurrentPage(1) } } : null,
    dateFrom ? { key: 'from', label: `From: ${dateFrom}`, onRemove: () => { setDateFrom(''); setCurrentPage(1) } } : null,
    dateTo ? { key: 'to', label: `To: ${dateTo}`, onRemove: () => { setDateTo(''); setCurrentPage(1) } } : null,
  ].filter((chip): chip is NonNullable<typeof chip> => chip !== null)

  const handleViewHistory = (equipmentId: string) => {
    setSelectedEquipmentId(equipmentId)
    setHistoryModalOpen(true)
  }

  if (loading) {
    return <HistoryPageLoading title="Equipment history" description="Search equipment and inspect its complete modification timeline." />
  }

  return (
    <div className="w-full space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <section className="rounded-lg border border-border/70 bg-card">
        <div className="flex flex-col gap-4 p-4 md:flex-row md:items-start md:justify-between">
          <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
            <ClockCounterClockwise className="h-5 w-5" weight="duotone" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Equipment history</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Search equipment and inspect its complete modification timeline.</p>
          </div>
          </div>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <HistoryMetricCard label="Equipment records" value={(stats?.total ?? total).toLocaleString()} caption="Accessible inventory" icon={Package} tone="accent" />
        <HistoryMetricCard label="In stock" value={(stats?.inStock ?? 0).toLocaleString()} caption="Currently available" icon={ClockCounterClockwise} />
        <HistoryMetricCard label="Assigned" value={(stats?.assigned ?? 0).toLocaleString()} caption="Currently allocated" icon={Buildings} />
        <HistoryMetricCard label="Retired" value={(stats?.retired ?? 0).toLocaleString()} caption="End-of-life records" icon={CalendarBlank} />
      </section>

      <section className="rounded-lg border border-border/70 bg-card">
          <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-[180px_180px_150px_150px_190px_minmax(260px,1fr)_auto] xl:items-end">
            <div className="order-6 space-y-2 md:col-span-2 xl:col-span-1">
              <Label htmlFor="search" className="text-xs font-medium text-muted-foreground">Serial number</Label>
              <div className="relative">
                <MagnifyingGlass className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="search"
                  placeholder="Enter serial number..."
                  className="pl-9"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value)
                    setCurrentPage(1)
                  }}
                />
              </div>
            </div>
            <div className="order-2 space-y-2">
              <Label htmlFor="status" className="text-xs font-medium text-muted-foreground">Status</Label>
              <FilterDropdown
                id="status"
                ariaLabel="Filter equipment history by status"
                value={statusFilter}
                onChange={(value) => {
                  setStatusFilter(value)
                  setCurrentPage(1)
                }}
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'IN_STOCK', label: 'In Stock' },
                  { value: 'ASSIGNED', label: 'Assigned' },
                  { value: 'TRANSFERRED', label: 'Needs Retrieval' },
                  { value: 'IN_REPAIR', label: 'In Repair' },
                  { value: 'RECOVERED', label: 'Recovered' },
                  { value: 'RETIRED', label: 'Retired' },
                ]}
              />
            </div>
            <div className="order-1 space-y-2">
              <Label htmlFor="equipment-history-office" className="text-xs font-medium text-muted-foreground">Office</Label>
              <FilterDropdown id="equipment-history-office" ariaLabel="Filter equipment history by office" value={officeFilter} onChange={(value) => { setOfficeFilter(value); setCurrentPage(1) }} options={[{ value: '', label: 'All offices' }, ...offices.map((office) => ({ value: office.id, label: office.name }))]} />
            </div>
            <div className="order-3 space-y-2">
              <Label htmlFor="date-from" className="text-xs font-medium text-muted-foreground">From</Label>
              <Input id="date-from" type="date" value={dateFrom} aria-invalid={dateRangeInvalid} aria-describedby={dateRangeInvalid ? 'equipment-history-date-error' : undefined} onChange={(event) => { setDateFrom(event.target.value); setCurrentPage(1) }} />
            </div>
            <div className="order-4 space-y-2">
              <Label htmlFor="date-to" className="text-xs font-medium text-muted-foreground">To</Label>
              <Input id="date-to" type="date" value={dateTo} aria-invalid={dateRangeInvalid} aria-describedby={dateRangeInvalid ? 'equipment-history-date-error' : undefined} onChange={(event) => { setDateTo(event.target.value); setCurrentPage(1) }} />
            </div>
            <DateRangePresets
              id="equipment-history-quick-range"
              className="order-5"
              value={{ from: dateFrom, to: dateTo }}
              onChange={({ from, to }) => { setDateFrom(from); setDateTo(to); setCurrentPage(1) }}
            />
            <Button type="button" variant="ghost" className="order-7" onClick={clearFilters} disabled={!hasActiveFilters}>Clear</Button>
          </div>
          <ActiveFilterChips filters={activeFilterChips} onClear={clearFilters} />
          {dateRangeInvalid ? <p id="equipment-history-date-error" role="alert" className="px-4 pb-4 text-sm text-destructive">From must be on or before To. No request will be made until the range is valid.</p> : null}
      </section>

      <div className="rounded-lg border border-border/80 bg-card shadow-sm">
        <div className="flex flex-col gap-1 border-b border-border/80 px-4 py-3 md:flex-row md:items-center md:justify-between">
          <h2 className="text-base font-semibold">Equipment</h2>
          <p className="text-sm text-muted-foreground">{total} records</p>
        </div>
        <div className="p-4">
          {dateRangeInvalid ? (
            <div className="py-12 text-center text-muted-foreground">
              <CalendarBlank className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <p className="text-lg font-medium">Choose a valid date range</p>
              <p className="mt-2 text-sm">From must be on or before To.</p>
            </div>
          ) : isError ? (
            <div role="alert" className="py-12 text-center">
              <p className="text-lg font-medium">Equipment history couldn&apos;t be loaded</p>
              <p className="mt-2 text-sm text-muted-foreground">{error instanceof Error ? error.message : 'Check your connection and try again.'}</p>
              <Button type="button" className="mt-4" onClick={() => refetch()}>Retry</Button>
            </div>
          ) : equipment.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Package className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p className="text-lg font-medium">{hasActiveFilters ? 'No equipment matches the current filters' : 'No equipment records yet'}</p>
              {hasActiveFilters ? <Button type="button" variant="outline" size="sm" className="mt-4" onClick={clearFilters}>Clear all filters</Button> : null}
            </div>
          ) : (
            <>
              <div className="space-y-2 md:hidden">
                {equipment.map((eq) => (
                  <button
                    type="button"
                    key={eq.id}
                    onClick={() => handleViewHistory(eq.id)}
                    className="w-full rounded-lg border border-border/80 bg-card p-3 text-left transition-[border-color,background-color] hover:border-primary/30"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{eq.equipmentType.name}</div>
                        <div className="mt-0.5 truncate text-xs text-muted-foreground">{eq.serialNumber || 'No serial'}</div>
                      </div>
                      <DetailPill variant={getEquipmentStatusVariant(eq.status)} className="shrink-0 gap-1.5 py-1">
                        {formatEquipmentStatusLabel(eq.status)}
                      </DetailPill>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                      <span className="truncate">{eq.office.name}</span>
                      <span className="shrink-0">
                        {eq.updatedAt ? format(new Date(eq.updatedAt), 'MMM dd') : 'N/A'}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="w-[22%] text-xs font-medium">Equipment type</TableHead>
                      <TableHead className="w-[14%] text-xs font-medium">Category</TableHead>
                      <TableHead className="w-[18%] text-xs font-medium">Serial number</TableHead>
                      <TableHead className="w-[15%] text-xs font-medium">Office</TableHead>
                      <TableHead className="w-[12%] text-xs font-medium">Status</TableHead>
                      <TableHead className="w-[13%] text-xs font-medium">Last modified</TableHead>
                      <TableHead className="w-[6%] text-right text-xs font-medium">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {equipment.map((eq) => (
                      <TableRow key={eq.id}>
                        <TableCell className="font-medium">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate">{eq.equipmentType.name}</span>
                            <CopyButton text={eq.equipmentType.name} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                          </div>
                        </TableCell>
                        <TableCell>{eq.equipmentType.category}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            {eq.serialNumber || 'N/A'}
                            {eq.serialNumber && (
                              <CopyButton text={eq.serialNumber} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                            )}
                          </div>
                        </TableCell>
                        <TableCell>{eq.office.name}</TableCell>
                        <TableCell>
                          <DetailPill variant={getEquipmentStatusVariant(eq.status)} className="gap-1.5 py-1">
                            {formatEquipmentStatusLabel(eq.status)}
                          </DetailPill>
                        </TableCell>
                        <TableCell>
                          {eq.updatedAt ? format(new Date(eq.updatedAt), 'MMM dd, yyyy HH:mm') : 'N/A'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`View history for ${eq.equipmentType.name}${eq.serialNumber ? ` ${eq.serialNumber}` : ''}`}
                            onClick={() => handleViewHistory(eq.id)}
                          >
                            <Eye className="mr-2 h-4 w-4" />
                            View
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <SharedPagination page={effectivePage} pageCount={totalPages} pageSize={ITEMS_PER_PAGE} totalItems={total} itemLabel="equipment" onPageChange={setCurrentPage} disabled={paginationPending} className="mt-4" />
              )}
            </>
          )}
        </div>
      </div>

      {/* Equipment History Modal */}
      <EquipmentHistoryModal
        equipmentId={selectedEquipmentId}
        open={historyModalOpen}
        onOpenChange={setHistoryModalOpen}
      />
    </div>
  )
}

export default function EquipmentHistoryPage() {
  return useEquipmentHistoryPage()
}
