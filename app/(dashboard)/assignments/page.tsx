'use client'

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import {
  Buildings,
  CalendarBlank,
  CaretLeft,
  CaretRight,
  ClipboardText,
  MagnifyingGlass,
  Package,
  UserCheck,
  X,
} from '@phosphor-icons/react'
import { AssignmentDetailDrawer } from '@/components/assignments/assignment-detail-drawer'
import { AssignmentMobileCard } from '@/components/assignments/assignment-mobile-card'
import { EmployeeAvatar } from '@/components/assignments/employee-avatar'
import { OfficeFilterDropdown } from '@/components/assignments/office-filter-dropdown'
import type { Assignment, AssignmentFilters, GroupedAssignment } from '@/components/assignments/types'
import { getAssignmentWindow, getTicketCount, handleKeyboardOpen } from '@/components/assignments/assignment-utils'
import { HistoryMetricCard } from '@/components/history/history-metric-card'
import { DateRangePresets } from '@/components/history/date-range-presets'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useJiraConfig } from '@/lib/hooks/use-jira-config'
import { useUrlParams } from '@/lib/url-params'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'

const EMPTY_FILTERS: AssignmentFilters = {
  officeIds: [],
  dateFrom: '',
  dateTo: '',
}
const EMPTY_ASSIGNMENTS: Assignment[] = []

interface AssignmentsPageResponse {
  items: Assignment[]
  pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number }
  summary: { totalAssignments: number; employeeGroups: number; officeCount: number; latest: string | null }
}

function useAssignmentsPage() {
  const urlParams = useUrlParams()
  const { enabled: jiraEnabled, baseUrl: jiraBaseUrl } = useJiraConfig()
  const [currentPage, setCurrentPage] = useState(() => {
    const pageFromUrl = parseInt(urlParams.getParam('page', '1'), 10)
    return pageFromUrl > 0 ? pageFromUrl : 1
  })
  const [filters, setFilters] = useState<AssignmentFilters>(() => ({
    officeIds: urlParams.getArrayParam('offices'),
    dateFrom: urlParams.getParam('dateFrom', ''),
    dateTo: urlParams.getParam('dateTo', ''),
  }))
  const [searchQuery, setSearchQuery] = useState(() => urlParams.getParam('search', ''))
  const deferredSearch = useDeferredValue(searchQuery)
  const assignmentsQueryKey = ['assignments', 'history', currentPage, filters, deferredSearch] as const
  const { data: assignmentsResponse, isLoading: assignmentsLoading, isFetching: assignmentsFetching, isPlaceholderData: assignmentsPlaceholder } = useQuery<AssignmentsPageResponse>({
    queryKey: assignmentsQueryKey,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ view: 'groups', page: String(currentPage), pageSize: String(DEFAULT_PAGE_SIZE) })
      if (filters.officeIds.length) params.set('officeIds', filters.officeIds.join(','))
      if (filters.dateFrom) params.set('dateFrom', filters.dateFrom)
      if (filters.dateTo) params.set('dateTo', filters.dateTo)
      if (deferredSearch.trim()) params.set('search', deferredSearch.trim())
      const assignmentsRes = await fetch(`/api/assignments?${params}`, { signal })
      if (!assignmentsRes.ok) {
        throw new Error('Failed to fetch assignments')
      }
      return assignmentsRes.json()
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      assignmentsQueryKey,
      2,
    ),
  })
  const assignments = assignmentsResponse?.items || EMPTY_ASSIGNMENTS
  const { data: offices = [], isLoading: officesLoading } = useQuery<Array<{ id: string; name: string }>>({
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
  const loading = assignmentsLoading || officesLoading
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedGroup, setSelectedGroup] = useState<GroupedAssignment | null>(null)
  const itemsPerPage = DEFAULT_PAGE_SIZE

  const [officesDropdownOpen, setOfficesDropdownOpen] = useState(false)

  useEffect(() => {
    urlParams.updateUrl({
      offices: filters.officeIds.length > 0 ? filters.officeIds.join(',') : null,
      dateFrom: filters.dateFrom || null,
      dateTo: filters.dateTo || null,
      search: searchQuery || null,
      page: currentPage !== 1 ? String(currentPage) : null,
    }, { mode: 'history' })
  }, [filters, searchQuery, currentPage]) // eslint-disable-line react-doctor/exhaustive-deps

  const groupedAssignments = useMemo(() => {
    return assignments.reduce((acc, assignment) => {
      const employeeId = assignment.employee.id
      if (!acc[employeeId]) {
        acc[employeeId] = {
          employeeId,
          employee: assignment.employee,
          assignments: [],
          equipmentCount: 0,
        }
      }
      acc[employeeId].assignments.push(assignment)
      acc[employeeId].equipmentCount += 1
      return acc
    }, {} as Record<string, GroupedAssignment>)
  }, [assignments])

  const groupedAssignmentList = useMemo(() => {
    return Object.values(groupedAssignments).sort((a, b) => a.employee.name.localeCompare(b.employee.name))
  }, [groupedAssignments])

  const totalPages = assignmentsResponse?.pageInfo.totalPages ?? 1
  const effectivePage = assignmentsResponse?.pageInfo.page ?? currentPage
  // Clamp stale URL pages after filters or data refreshes change the result set.
  // react-doctor-disable-next-line react-doctor/no-set-state-in-effect -- pagination state must follow the available page range.
  useEffect(() => {
    if (!assignmentsResponse || assignmentsPlaceholder) return
    const nextPage = Math.max(totalPages, 1)
    if (currentPage > nextPage) setCurrentPage(nextPage)
  }, [assignmentsPlaceholder, assignmentsResponse, currentPage, totalPages])
  const currentGroups = groupedAssignmentList

  const filteredAssignmentCount = assignmentsResponse?.summary.totalAssignments ?? 0
  const visibleOfficeCount = assignmentsResponse?.summary.officeCount ?? 0
  const latestFilteredAssignment = assignmentsResponse?.summary.latest ? new Date(assignmentsResponse.summary.latest) : null
  const hasActiveFilters = filters.officeIds.length > 0 || Boolean(filters.dateFrom || filters.dateTo || searchQuery)

  const handleRowClick = (group: GroupedAssignment) => {
    setSelectedGroup(group)
    setDetailOpen(true)
  }

  const updateFilters = (nextFilters: AssignmentFilters) => {
    setFilters(nextFilters)
    setCurrentPage(1)
  }

  const updateSearchQuery = (nextQuery: string) => {
    setSearchQuery(nextQuery)
    setCurrentPage(1)
  }

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS)
    setSearchQuery('')
    setCurrentPage(1)
  }

  if (loading) {
    return (
      <div className="w-full space-y-4 px-4 py-4 sm:px-6 lg:px-8">
        <div className="rounded-lg border border-border/70 bg-card p-4">
          <div className="h-5 w-48 animate-pulse rounded bg-muted" />
          <div className="mt-2 h-4 w-72 animate-pulse rounded bg-muted/70" />
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="rounded-lg border border-border/70 bg-card p-4">
              <div className="h-4 w-24 animate-pulse rounded bg-muted" />
              <div className="mt-3 h-7 w-16 animate-pulse rounded bg-muted/70" />
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-border/70 bg-card p-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3 border-b border-border/60 py-3 last:border-0">
              <div className="h-9 w-9 animate-pulse rounded-md bg-muted" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-1/3 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-muted/70" />
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="w-full space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <section className="rounded-lg border border-border/70 bg-card">
        <div className="flex flex-col gap-4 p-4 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
              <ClipboardText className="h-5 w-5" weight="duotone" />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight">Assignments History</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Equipment assignment ledger grouped by employee, office, engineer, and ticket reference.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <HistoryMetricCard
          label="Visible employees"
          value={(assignmentsResponse?.pageInfo.totalItems ?? 0).toLocaleString()}
          caption={`${assignmentsResponse?.summary.employeeGroups ?? 0} total employee groups`}
          icon={UserCheck}
          tone="accent"
        />
        <HistoryMetricCard
          label="Assigned items"
          value={filteredAssignmentCount.toLocaleString()}
          caption={`${filteredAssignmentCount.toLocaleString()} total assignment records`}
          icon={Package}
        />
        <HistoryMetricCard
          label="Office coverage"
          value={visibleOfficeCount.toLocaleString()}
          caption={filters.officeIds.length > 0 ? `${filters.officeIds.length} selected filter${filters.officeIds.length !== 1 ? 's' : ''}` : 'All offices included'}
          icon={Buildings}
        />
        <HistoryMetricCard
          label="Latest assignment"
          value={latestFilteredAssignment ? format(latestFilteredAssignment, 'MMM dd') : '-'}
          caption={latestFilteredAssignment ? format(latestFilteredAssignment, 'yyyy, h:mm a') : 'No visible records'}
          icon={CalendarBlank}
        />
      </section>

      <section className="rounded-lg border border-border/70 bg-card">
        <div className="grid gap-3 p-4 lg:grid-cols-[220px_160px_160px_160px_minmax(240px,1fr)_auto] lg:items-end">
          <div className="space-y-2">
            <Label htmlFor="offices" className="text-xs font-medium text-muted-foreground">
              Offices
            </Label>
            <OfficeFilterDropdown
              offices={offices}
              filters={filters}
              open={officesDropdownOpen}
              onOpenChange={setOfficesDropdownOpen}
              onFiltersChange={updateFilters}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="filter-date-from" className="text-xs font-medium text-muted-foreground">
              Date from
            </Label>
            <DateInput
              id="filter-date-from"
              value={filters.dateFrom}
              onChange={(value) => updateFilters({ ...filters, dateFrom: value })}
              className="w-full"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="filter-date-to" className="text-xs font-medium text-muted-foreground">
              Date to
            </Label>
            <DateInput
              id="filter-date-to"
              value={filters.dateTo}
              onChange={(value) => updateFilters({ ...filters, dateTo: value })}
              className="w-full"
            />
          </div>

          <DateRangePresets
            id="assignments-quick-range"
            value={{ from: filters.dateFrom, to: filters.dateTo }}
            onChange={({ from, to }) => updateFilters({ ...filters, dateFrom: from, dateTo: to })}
          />

          <div className="space-y-2">
            <Label htmlFor="search-assignments" className="text-xs font-medium text-muted-foreground">
              Search
            </Label>
            <div className="relative">
              <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="search-assignments"
                type="text"
                placeholder="Employee, serial number, engineer..."
                value={searchQuery}
                onChange={(event) => updateSearchQuery(event.target.value)}
                className="pl-9 pr-9"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => updateSearchQuery('')}
                  className="absolute right-2 top-1/2 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                <X className="h-4 w-4" />
                Clear
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className={`border-y border-border/70 bg-background transition-opacity ${assignmentsFetching && !assignmentsLoading ? 'opacity-70' : ''}`}>
        <div className="px-1 py-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-base font-semibold">Assignment ledger</div>
              <div className="text-sm text-muted-foreground">
                Showing {currentGroups.length} of {assignmentsResponse?.pageInfo.totalItems ?? 0} employee groups
              </div>
            </div>
          </div>
        </div>

        <div className="pb-4">
          {groupedAssignmentList.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-16 text-center text-muted-foreground">
              <Package className="mb-4 h-10 w-10 opacity-50" />
              <div className="text-sm font-medium text-foreground">No assignments found</div>
              <div className="mt-1 text-sm">Adjust search or filters to widen the ledger.</div>
            </div>
          ) : (
            <>
            <div className="hidden overflow-hidden rounded-md border border-border/80 md:block">
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-[24%] text-xs font-medium">Employee</TableHead>
                    <TableHead className="w-[24%] text-xs font-medium">Office</TableHead>
                    <TableHead className="w-[18%] text-xs font-medium">Assigned Items</TableHead>
                    <TableHead className="w-[14%] text-xs font-medium">Window</TableHead>
                    <TableHead className="w-[20%] text-xs font-medium">Tickets</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {currentGroups.map((group) => {
                    const assignmentWindow = getAssignmentWindow(group)
                    const ticketCount = getTicketCount(group)

                    return (
                      <TableRow
                        key={group.employeeId}
                        role="button"
                        tabIndex={0}
                        className="cursor-pointer transition-[background-color,border-color] duration-100 hover:bg-primary/[0.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        onClick={() => handleRowClick(group)}
                        onKeyDown={(event) => handleKeyboardOpen(event, () => handleRowClick(group))}
                      >
                        <TableCell className="font-medium">
                          <div className="flex min-w-0 items-center gap-3">
                            <EmployeeAvatar name={group.employee.name} />
                            <div className="min-w-0">
                              <a
                                href={`/employees/${group.employeeId}`}
                                onClick={(event) => event.stopPropagation()}
                                className="block truncate text-sm font-medium hover:text-primary hover:underline"
                              >
                                {group.employee.name}
                              </a>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <Buildings className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{group.employee.office.name}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-gray-100 px-2.5 py-1 text-sm font-semibold text-gray-700 tabular-nums dark:bg-gray-800 dark:text-gray-300">
                            {group.equipmentCount} assigned item{group.equipmentCount !== 1 ? 's' : ''}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground tabular-nums">
                          {assignmentWindow.compact}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex min-w-8 justify-center rounded-md border border-border/70 bg-background px-2 py-1 text-xs font-semibold tabular-nums text-muted-foreground">
                            {ticketCount}
                          </span>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-3 p-3 md:hidden">
              {currentGroups.map((group) => (
                <AssignmentMobileCard
                  key={group.employeeId}
                  group={group}
                  onOpen={() => handleRowClick(group)}
                />
              ))}
            </div>
            </>
          )}

          {totalPages > 1 && (
            <SharedPagination page={effectivePage} pageCount={totalPages} pageSize={itemsPerPage} totalItems={assignmentsResponse?.pageInfo.totalItems ?? 0} itemLabel="assignments" onPageChange={setCurrentPage} disabled={assignmentsFetching && assignmentsPlaceholder} />
          )}
        </div>
      </section>

      <AssignmentDetailDrawer
        group={selectedGroup}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        jiraEnabled={jiraEnabled}
        jiraBaseUrl={jiraBaseUrl}
      />
    </div>
  )
}

export default function AssignmentsPage() {
  return useAssignmentsPage()
}
