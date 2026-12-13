'use client'


import { useEffect, useState } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { Input } from '@/components/ui/input'
import { format } from 'date-fns'
import {
  Buildings,
  Calendar,
  CaretLeft,
  CaretRight,
  FunnelSimple,
  Key,
  LinkSimple,
  MagnifyingGlass,
  Package,
  SpinnerGap,
  UserMinus,
} from '@phosphor-icons/react'
import { OffboardsFiltersSection } from '@/components/reports/offboards-filters-dropdown'
import { useJiraConfig, createJiraLink } from '@/lib/hooks/use-jira-config'
import { CopyButton } from '@/components/ui/copy-button'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { useUrlParams } from '@/lib/url-params'
import { useQuery } from '@tanstack/react-query'
import { DetailSidePanel, DetailSidePanelSections } from '@/components/history/detail-side-panel'
import { HistoryMetricCard } from '@/components/history/history-metric-card'
import { EmployeeAvatar } from '@/components/assignments/employee-avatar'
import { ActiveFilterChips } from '@/components/history/active-filter-chips'
import { HistoryPageLoading } from '@/components/history/history-page-loading'
import { HistoryEmployeeLink, HistoryEngineerLink } from '@/components/reports/history-person-links'
import { EquipmentIdentityTooltip } from '@/components/history/equipment-identity-tooltip'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'

const ChevronLeft = CaretLeft
const ChevronRight = CaretRight
const ExternalLink = LinkSimple
const Filter = FunnelSimple
const Loader2 = SpinnerGap
const Search = MagnifyingGlass

interface OffboardEmployee {
  employeeId: string
  employeeName: string
  jobTitle: string
  office: { id: string; name: string }
  startDate: string
  endDate: string
  requestTicket?: string | null
  offboardingTicket?: string | null
  equipmentCount: number
  licenseCount: number
  offboardedBy: string
  offboardedById: string | null
  date: string
}

interface OffboardDetail {
  employee: {
    id: string
    name: string
    jobTitle: string
    office: { id: string; name: string }
    startDate: string
    endDate: string | null
    requestTicket: string | null
    offboardingTicket: string | null
    offboardedBy: string
    offboardedById: string | null
  }
  equipment: Array<{
    id: string
    type: string
    assetTag: string | null
    serialNumber: string | null
    imei: string | null
    assignmentDate: string
    purchaseTicket: string | null
  }>
  licenses: Array<{
    id: string
    name: string
    category: string
    assignmentDate: string
  }>
}

const ITEMS_PER_PAGE = DEFAULT_PAGE_SIZE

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

interface Office {
  id: string
  name: string
}

function useOffboardsHistoryPage() {
  const urlParams = useUrlParams()
  const { enabled: jiraEnabled, baseUrl: jiraBaseUrl } = useJiraConfig()
  const [currentPage, setCurrentPage] = useState(() => {
    const pageFromUrl = parseInt(urlParams.getParam('page', '1'), 10)
    return pageFromUrl > 0 ? pageFromUrl : 1
  })
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailData, setDetailData] = useState<OffboardDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, setFilters] = useState<OffboardsFilters>(() => ({
    search: urlParams.getParam('search', ''),
    officeIds: urlParams.getArrayParam('offices'),
    jobTitle: urlParams.getParam('jobTitle', ''),
    startDateFrom: urlParams.getParam('startDateFrom', ''),
    startDateTo: urlParams.getParam('startDateTo', ''),
    endDateFrom: urlParams.getParam('endDateFrom', ''),
    endDateTo: urlParams.getParam('endDateTo', ''),
    equipmentCountMin: urlParams.getParam('equipmentCountMin', ''),
    equipmentCountMax: urlParams.getParam('equipmentCountMax', ''),
    licenseCountMin: urlParams.getParam('licenseCountMin', ''),
    licenseCountMax: urlParams.getParam('licenseCountMax', ''),
    offboardedBy: urlParams.getParam('offboardedBy', ''),
  }))
  const [appliedFilters, setAppliedFilters] = useState<OffboardsFilters>(() => ({
    search: urlParams.getParam('search', ''),
    officeIds: urlParams.getArrayParam('offices'),
    jobTitle: urlParams.getParam('jobTitle', ''),
    startDateFrom: urlParams.getParam('startDateFrom', ''),
    startDateTo: urlParams.getParam('startDateTo', ''),
    endDateFrom: urlParams.getParam('endDateFrom', ''),
    endDateTo: urlParams.getParam('endDateTo', ''),
    equipmentCountMin: urlParams.getParam('equipmentCountMin', ''),
    equipmentCountMax: urlParams.getParam('equipmentCountMax', ''),
    licenseCountMin: urlParams.getParam('licenseCountMin', ''),
    licenseCountMax: urlParams.getParam('licenseCountMax', ''),
    offboardedBy: urlParams.getParam('offboardedBy', ''),
  }))

  const { data: offices = [] } = useQuery<Office[]>({
    queryKey: ['offices'],
    queryFn: async () => {
      const res = await fetch('/api/offices')
      if (!res.ok) {
        throw new Error('Failed to fetch offices')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
  })

  const offboardsQueryKey = ['reports', 'offboards', appliedFilters, currentPage] as const
  const { data: offboardsData, isLoading: loading, isFetching, isPlaceholderData, isError, error, refetch } = useQuery<{
    employees: OffboardEmployee[]
    total: number
    page: number
  }>({
    queryKey: offboardsQueryKey,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        page: currentPage.toString(),
        limit: ITEMS_PER_PAGE.toString(),
      })

      if (appliedFilters.search) params.append('search', appliedFilters.search)
      if (appliedFilters.officeIds.length > 0) params.append('officeIds', appliedFilters.officeIds.join(','))
      if (appliedFilters.jobTitle) params.append('jobTitle', appliedFilters.jobTitle)
      if (appliedFilters.startDateFrom) params.append('startDateFrom', appliedFilters.startDateFrom)
      if (appliedFilters.startDateTo) params.append('startDateTo', appliedFilters.startDateTo)
      if (appliedFilters.endDateFrom) params.append('endDateFrom', appliedFilters.endDateFrom)
      if (appliedFilters.endDateTo) params.append('endDateTo', appliedFilters.endDateTo)
      if (appliedFilters.equipmentCountMin) params.append('equipmentCountMin', appliedFilters.equipmentCountMin)
      if (appliedFilters.equipmentCountMax) params.append('equipmentCountMax', appliedFilters.equipmentCountMax)
      if (appliedFilters.licenseCountMin) params.append('licenseCountMin', appliedFilters.licenseCountMin)
      if (appliedFilters.licenseCountMax) params.append('licenseCountMax', appliedFilters.licenseCountMax)
      if (appliedFilters.offboardedBy) params.append('offboardedBy', appliedFilters.offboardedBy)

      const res = await fetch(`/api/reports/offboards?${params.toString()}`, { signal })
      if (!res.ok) {
        throw new Error('Failed to fetch offboards history')
      }
      const data = await res.json()
      return {
        employees: data.employees || [],
        total: data.pagination?.total || 0,
        page: data.pagination?.page || currentPage,
      }
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      offboardsQueryKey,
      3,
    ),
  })
  const employees = offboardsData?.employees ?? []
  const total = offboardsData?.total ?? 0
  const effectivePage = offboardsData?.page ?? currentPage
  const paginationPending = isFetching && isPlaceholderData

  // Update URL when applied filters change
  useEffect(() => {
    urlParams.updateUrl({
      search: appliedFilters.search || null,
      offices: appliedFilters.officeIds.length > 0 ? appliedFilters.officeIds.join(',') : null,
      jobTitle: appliedFilters.jobTitle || null,
      startDateFrom: appliedFilters.startDateFrom || null,
      startDateTo: appliedFilters.startDateTo || null,
      endDateFrom: appliedFilters.endDateFrom || null,
      endDateTo: appliedFilters.endDateTo || null,
      equipmentCountMin: appliedFilters.equipmentCountMin || null,
      equipmentCountMax: appliedFilters.equipmentCountMax || null,
      licenseCountMin: appliedFilters.licenseCountMin || null,
      licenseCountMax: appliedFilters.licenseCountMax || null,
      offboardedBy: appliedFilters.offboardedBy || null,
      page: currentPage !== 1 ? String(currentPage) : null,
    })
  }, [appliedFilters, currentPage]) // eslint-disable-line react-doctor/exhaustive-deps

  const fetchDetail = async (employeeId: string) => {
    try {
      setSelectedEmployeeId(employeeId)
      setDetailOpen(true)
      setDetailError('')
      setDetailData(null)
      setLoadingDetail(true)
      const res = await fetch(`/api/reports/offboards/${employeeId}`)
      if (res.ok) {
        const data = await res.json()
        setDetailData(data)
        setDetailOpen(true)
      } else {
        setDetailError('Employee details could not be loaded.')
      }
    } catch (error) {
      console.error('Failed to fetch detail:', error)
      setDetailError('Employee details could not be loaded. Check your connection and try again.')
    } finally {
      setLoadingDetail(false)
    }
  }

  const handleRowClick = (employeeId: string) => {
    fetchDetail(employeeId)
  }

  const totalPages = Math.ceil(total / ITEMS_PER_PAGE)

  if (loading) {
    return <HistoryPageLoading title="Offboarding history" description="Employee exits, recovered assets, and license cleanup." />
  }

  if (isError && !offboardsData) {
    return (
      <div className="w-full px-4 py-4 md:px-6 md:py-6">
        <div className="rounded-lg border border-border/80 bg-card p-8 text-center">
          <h1 className="text-2xl font-semibold">Offboarding history couldn&apos;t be loaded</h1>
          <p className="mt-2 text-sm text-muted-foreground">{error instanceof Error ? error.message : 'Check your connection and try again.'}</p>
          <Button type="button" className="mt-4" onClick={() => refetch()}>Retry</Button>
        </div>
      </div>
    )
  }

  const hasActiveFilters =
    appliedFilters.search ||
    appliedFilters.officeIds.length > 0 ||
    appliedFilters.jobTitle ||
    appliedFilters.startDateFrom ||
    appliedFilters.startDateTo ||
    appliedFilters.endDateFrom ||
    appliedFilters.endDateTo ||
    appliedFilters.equipmentCountMin ||
    appliedFilters.equipmentCountMax ||
    appliedFilters.licenseCountMin ||
    appliedFilters.licenseCountMax ||
    appliedFilters.offboardedBy

  const handleApplyFilters = () => {
    setAppliedFilters(filters)
    setCurrentPage(1)
  }
  const replaceAppliedFilters = (nextFilters: OffboardsFilters) => {
    setFilters(nextFilters)
    setAppliedFilters(nextFilters)
    setCurrentPage(1)
  }
  const activeFilterChips = [
    appliedFilters.search ? { key: 'search', label: `Search: ${appliedFilters.search}`, onRemove: () => replaceAppliedFilters({ ...appliedFilters, search: '' }) } : null,
    appliedFilters.officeIds.length > 0 ? { key: 'offices', label: `Offices: ${appliedFilters.officeIds.length}`, onRemove: () => replaceAppliedFilters({ ...appliedFilters, officeIds: [] }) } : null,
    appliedFilters.jobTitle ? { key: 'job', label: `Job title: ${appliedFilters.jobTitle}`, onRemove: () => replaceAppliedFilters({ ...appliedFilters, jobTitle: '' }) } : null,
    appliedFilters.startDateFrom || appliedFilters.startDateTo ? { key: 'start', label: `Start date: ${appliedFilters.startDateFrom || 'Any'} – ${appliedFilters.startDateTo || 'Any'}`, onRemove: () => replaceAppliedFilters({ ...appliedFilters, startDateFrom: '', startDateTo: '' }) } : null,
    appliedFilters.endDateFrom || appliedFilters.endDateTo ? { key: 'end', label: `End date: ${appliedFilters.endDateFrom || 'Any'} – ${appliedFilters.endDateTo || 'Any'}`, onRemove: () => replaceAppliedFilters({ ...appliedFilters, endDateFrom: '', endDateTo: '' }) } : null,
    appliedFilters.equipmentCountMin || appliedFilters.equipmentCountMax ? { key: 'equipment', label: `Equipment: ${appliedFilters.equipmentCountMin || '0'} – ${appliedFilters.equipmentCountMax || 'Any'}`, onRemove: () => replaceAppliedFilters({ ...appliedFilters, equipmentCountMin: '', equipmentCountMax: '' }) } : null,
    appliedFilters.licenseCountMin || appliedFilters.licenseCountMax ? { key: 'licenses', label: `Licenses: ${appliedFilters.licenseCountMin || '0'} – ${appliedFilters.licenseCountMax || 'Any'}`, onRemove: () => replaceAppliedFilters({ ...appliedFilters, licenseCountMin: '', licenseCountMax: '' }) } : null,
    appliedFilters.offboardedBy ? { key: 'engineer', label: `Engineer: ${appliedFilters.offboardedBy}`, onRemove: () => replaceAppliedFilters({ ...appliedFilters, offboardedBy: '' }) } : null,
  ].filter((chip): chip is NonNullable<typeof chip> => chip !== null)

  const visibleRecoveredItems = employees.reduce(
    (count, employee) => count + employee.equipmentCount + employee.licenseCount,
    0
  )
  const visibleOfficeCount = new Set(employees.map((employee) => employee.office.name)).size
  const latestOffboardDate = employees[0]?.date || employees[0]?.endDate || null

  return (
    <div className="w-full space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <section className="rounded-lg border border-border/80 bg-card px-4 py-4 shadow-sm md:px-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
              <UserMinus className="h-5 w-5" weight="duotone" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Offboarding history</h1>
              <p className="mt-1 text-sm text-muted-foreground">Employee exits, recovered assets, and license cleanup.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            <span className="rounded-md border border-border/70 bg-background px-2.5 py-1">
              Page {currentPage} of {Math.max(totalPages, 1)}
            </span>
            <span className="rounded-md border border-border/70 bg-background px-2.5 py-1">
              {total} offboard records
            </span>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <HistoryMetricCard
          label="Visible employees"
          value={employees.length}
          caption={`Showing ${employees.length} of ${total}`}
          icon={UserMinus}
        />
        <HistoryMetricCard
          label="Recovered items"
          value={visibleRecoveredItems}
          caption="Equipment and licenses in view"
          icon={Package}
        />
        <HistoryMetricCard
          label="Office coverage"
          value={visibleOfficeCount}
          caption="Offices represented on this page"
          icon={Buildings}
        />
        <HistoryMetricCard
          label="Latest offboard"
          value={latestOffboardDate ? format(new Date(latestOffboardDate), 'MMM dd') : '-'}
          caption={latestOffboardDate ? format(new Date(latestOffboardDate), 'yyyy, h:mm a') : 'No offboarding records'}
          icon={Calendar}
        />
      </section>

      <section className="border-y border-border/70 bg-background">
        {isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
            <span>Latest offboarding data could not be refreshed. Showing the last available results.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
          </div>
        ) : null}
        <div className="px-1 py-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-base font-semibold">Offboarded employees</div>
              <div className="text-sm text-muted-foreground">
                Showing {employees.length} of {total} {total !== 1 ? 'employees' : 'employee'}
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="offboards-search"
                aria-label="Search offboarding history"
                placeholder="Search employees..."
                value={filters.search}
                onChange={(e) => {
                  const nextFilters = { ...filters, search: e.target.value }
                  setFilters(nextFilters)
                  setAppliedFilters(nextFilters)
                  setCurrentPage(1)
                }}
                className="max-w-sm pl-9"
              />
            </div>
            <Button
              id="offboards-filters-trigger"
              variant="outline"
              size="sm"
              aria-expanded={filtersOpen}
              aria-controls="offboards-advanced-filters"
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <Filter className="h-4 w-4 mr-2" />
              Filters
              {hasActiveFilters && (
                <span className="ml-2 bg-primary text-primary-foreground rounded-full px-2 py-0.5 text-xs">
                  Active
                </span>
              )}
            </Button>
          </div>
          <div id="offboards-advanced-filters">
            <OffboardsFiltersSection
              open={filtersOpen}
              filters={filters}
              onFiltersChange={setFilters}
              onApplyFilters={handleApplyFilters}
              onClearFilters={(clearedFilters) => {
                setAppliedFilters(clearedFilters)
                setCurrentPage(1)
              }}
              offices={offices}
            />
          </div>
          <ActiveFilterChips filters={activeFilterChips} onClear={() => replaceAppliedFilters({ search: '', officeIds: [], jobTitle: '', startDateFrom: '', startDateTo: '', endDateFrom: '', endDateTo: '', equipmentCountMin: '', equipmentCountMax: '', licenseCountMin: '', licenseCountMax: '', offboardedBy: '' })} />
        </div>
        <div className="pb-4">
          {employees.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <UserMinus className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>{hasActiveFilters ? 'No offboarding records match the current filters' : 'No offboarding records yet'}</p>
              {hasActiveFilters ? (
                <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => {
                  const cleared = { search: '', officeIds: [], jobTitle: '', startDateFrom: '', startDateTo: '', endDateFrom: '', endDateTo: '', equipmentCountMin: '', equipmentCountMax: '', licenseCountMin: '', licenseCountMax: '', offboardedBy: '' }
                  setFilters(cleared)
                  setAppliedFilters(cleared)
                  setCurrentPage(1)
                }}>Clear all filters</Button>
              ) : null}
            </div>
          ) : (
            <>
            <div className="space-y-2 md:hidden">
              {employees.map((employee) => (
                <button
                  type="button"
                  key={employee.employeeId}
                  onClick={() => handleRowClick(employee.employeeId)}
                  className="w-full rounded-lg border border-border/80 bg-card p-3 text-left transition-[border-color,background-color] hover:border-primary/30"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{employee.employeeName}</div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">{employee.jobTitle}</div>
                    </div>
                    <div className="shrink-0 text-right text-xs text-muted-foreground">
                      {format(new Date(employee.endDate), 'MMM dd')}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <span className="truncate">{employee.office.name}</span>
                    <span className="shrink-0">{employee.equipmentCount} eq / {employee.licenseCount} lic</span>
                  </div>
                </button>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-md border border-border/80 md:block">
              <Table className="min-w-[1200px] table-fixed">
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-[16%] text-xs font-medium">Employee</TableHead>
                    <TableHead className="w-[13%] text-xs font-medium">Job title</TableHead>
                    <TableHead className="w-[10%] text-xs font-medium">Start date</TableHead>
                    <TableHead className="w-[10%] text-xs font-medium">End date</TableHead>
                    <TableHead className="w-[13%] text-xs font-medium">Office</TableHead>
                    <TableHead className="w-[8%] text-xs font-medium">Equipment</TableHead>
                    <TableHead className="w-[7%] text-xs font-medium">Licenses</TableHead>
                    <TableHead className="w-[13%] text-xs font-medium">Engineer</TableHead>
                    <TableHead className="w-[10%] min-w-[110px] text-right text-xs font-medium">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {employees.map((employee) => (
                    <TableRow
                      key={employee.employeeId}
                      className="hover:bg-muted/50 transition-colors"
                    >
                      <TableCell>
                        <div className="flex min-w-0 items-center gap-3">
                          <EmployeeAvatar name={employee.employeeName} />
                          <HistoryEmployeeLink employeeId={employee.employeeId} name={employee.employeeName} className="min-w-0 truncate" />
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{employee.jobTitle}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {format(new Date(employee.startDate), 'MMM dd, yyyy')}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {format(new Date(employee.endDate), 'MMM dd, yyyy')}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{employee.office.name}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                          {employee.equipmentCount}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                          {employee.licenseCount}
                        </span>
                      </TableCell>
                      <TableCell className="truncate text-muted-foreground">
                        <HistoryEngineerLink userId={employee.offboardedById} name={employee.offboardedBy} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button type="button" variant="ghost" size="sm" aria-label={`View offboarding details for ${employee.employeeName}`} onClick={() => handleRowClick(employee.employeeId)}>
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

          {totalPages > 1 && (
            <SharedPagination page={effectivePage} pageCount={totalPages} pageSize={ITEMS_PER_PAGE} totalItems={total} itemLabel="employees" onPageChange={setCurrentPage} disabled={paginationPending} className="mt-4" />
          )}
        </div>
      </section>

      <DetailSidePanel
        open={detailOpen}
        onOpenChange={setDetailOpen}
        title="Offboarding Details"
        description={
          detailData?.employee.name
            ? `Complete information for ${detailData.employee.name}`
            : 'Complete offboarding information'
        }
        size="standard"
        contentClassName="px-3 py-3 sm:px-4 sm:py-4"
      >

          {loadingDetail ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : detailError ? (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4">
              <p className="font-medium">Details couldn&apos;t be loaded</p>
              <p className="mt-1 text-sm text-muted-foreground">{detailError}</p>
              <div className="mt-4 flex gap-2">
                <Button type="button" size="sm" onClick={() => fetchDetail(selectedEmployeeId)}>Retry</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setDetailOpen(false)}>Close</Button>
              </div>
            </div>
          ) : detailData ? (
            <DetailSidePanelSections>
              {/* Employee Information */}
              <div className="space-y-3">
                <h3 className="text-lg font-semibold">Employee Information</h3>
                <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                  <div>
                    <div className="text-muted-foreground">Name</div>
                    <div className="font-medium">{detailData.employee.name}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Job Title</div>
                    <div className="font-medium">{detailData.employee.jobTitle}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Office</div>
                    <div className="font-medium">{detailData.employee.office.name}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Start Date</div>
                    <div className="font-medium">
                      {format(new Date(detailData.employee.startDate), 'MMM dd, yyyy')}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">End Date</div>
                    <div className="font-medium">
                      {detailData.employee.endDate
                        ? format(new Date(detailData.employee.endDate), 'MMM dd, yyyy')
                        : '-'}
                    </div>
                  </div>
                  {detailData.employee.requestTicket && (
                    <div>
                      <div className="text-muted-foreground">Onboarding Ticket</div>
                      <div className="font-medium">
                        <div className="flex items-center gap-1.5">
                          {jiraEnabled && jiraBaseUrl ? (
                            <>
                              <a
                                href={createJiraLink(detailData.employee.requestTicket, jiraBaseUrl) || '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline flex items-center gap-1"
                              >
                                {detailData.employee.requestTicket}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                              <CopyButton text={detailData.employee.requestTicket} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                            </>
                          ) : (
                            <>
                              <span>{detailData.employee.requestTicket}</span>
                              <CopyButton text={detailData.employee.requestTicket} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                  {detailData.employee.offboardingTicket && (
                    <div>
                      <div className="text-muted-foreground">Offboarding Ticket</div>
                      <div className="font-medium">
                        <div className="flex items-center gap-1.5">
                          {jiraEnabled && jiraBaseUrl ? (
                            <>
                              <a
                                href={createJiraLink(detailData.employee.offboardingTicket, jiraBaseUrl) || '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline flex items-center gap-1"
                              >
                                {detailData.employee.offboardingTicket}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                              <CopyButton text={detailData.employee.offboardingTicket} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                            </>
                          ) : (
                            <>
                              <span>{detailData.employee.offboardingTicket}</span>
                              <CopyButton text={detailData.employee.offboardingTicket} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                  <div>
                    <div className="text-muted-foreground">Offboarded By</div>
                    <div className="font-medium">
                      <HistoryEngineerLink userId={detailData.employee.offboardedById} name={detailData.employee.offboardedBy} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Equipment */}
              <div className="space-y-3">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <Package className="h-5 w-5" />
                  Equipment ({detailData.equipment.length} {detailData.equipment.length !== 1 ? 'items' : 'item'})
                </h3>
                {detailData.equipment.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No equipment assigned</p>
                ) : (
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Type</TableHead>
                          <TableHead>Assignment Date</TableHead>
                          <TableHead>Purchase Ticket</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detailData.equipment.map((eq) => (
                          <TableRow key={eq.id}>
                            <TableCell className="font-medium"><EquipmentIdentityTooltip name={eq.type} identifiers={{ assetTag: eq.assetTag, serialNumber: eq.serialNumber, imei: eq.imei }} /></TableCell>
                            <TableCell className="text-muted-foreground">
                              {format(new Date(eq.assignmentDate), 'MMM dd, yyyy')}
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {eq.purchaseTicket ? (
                                <div className="flex items-center gap-1.5">
                                  {jiraEnabled && jiraBaseUrl ? (
                                    <>
                                      <a
                                        href={createJiraLink(eq.purchaseTicket, jiraBaseUrl) || '#'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-primary hover:underline flex items-center gap-1"
                                      >
                                        {eq.purchaseTicket}
                                        <ExternalLink className="h-3 w-3" />
                                      </a>
                                      <CopyButton text={eq.purchaseTicket} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                                    </>
                                  ) : (
                                    <>
                                      <span>{eq.purchaseTicket}</span>
                                      <CopyButton text={eq.purchaseTicket} variant="ghost" size="icon" className="h-3.5 w-3.5 opacity-60 hover:opacity-100" />
                                    </>
                                  )}
                                </div>
                              ) : (
                                '-'
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>

              {/* Licenses */}
              <div className="space-y-3">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <Key className="h-5 w-5" />
                  Licenses ({detailData.licenses.length} {detailData.licenses.length !== 1 ? 'items' : 'item'})
                </h3>
                {detailData.licenses.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No licenses assigned</p>
                ) : (
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Name</TableHead>
                          <TableHead>Category</TableHead>
                          <TableHead>Assignment Date</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detailData.licenses.map((lic) => (
                          <TableRow key={lic.id}>
                            <TableCell className="font-medium">{lic.name}</TableCell>
                            <TableCell className="text-muted-foreground">{lic.category}</TableCell>
                            <TableCell className="text-muted-foreground">
                              {format(new Date(lic.assignmentDate), 'MMM dd, yyyy')}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </DetailSidePanelSections>
          ) : null}
      </DetailSidePanel>
    </div>
  )
}

export default function OffboardsHistoryPage() {
  return useOffboardsHistoryPage()
}
