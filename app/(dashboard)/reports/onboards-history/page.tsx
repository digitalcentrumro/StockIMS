import { dehydrate, HydrationBoundary } from '@tanstack/react-query'
import OnboardsHistoryClient from './onboards-history-client'
import { getCurrentUserPermissions } from '@/lib/permissions'
import { createStockimsQueryClient } from '@/lib/query-client'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import {
  buildOnboardsReportSearchParams,
  onboardsReportQueryKey,
  type OnboardsFilters,
} from '@/lib/onboards-report-query'
import { getOnboardsReport } from '@/lib/server/onboards-report'

type SearchParams = Record<string, string | string[] | undefined>

function firstParam(searchParams: SearchParams, key: string) {
  const value = searchParams[key]
  return Array.isArray(value) ? value[0] || '' : value || ''
}

function filtersFromSearchParams(searchParams: SearchParams): OnboardsFilters {
  return {
    search: firstParam(searchParams, 'search'),
    officeIds: firstParam(searchParams, 'offices').split(',').filter(Boolean),
    jobTitle: firstParam(searchParams, 'jobTitle'),
    startDateFrom: firstParam(searchParams, 'startDateFrom'),
    startDateTo: firstParam(searchParams, 'startDateTo'),
    equipmentCountMin: firstParam(searchParams, 'equipmentCountMin'),
    equipmentCountMax: firstParam(searchParams, 'equipmentCountMax'),
    licenseCountMin: firstParam(searchParams, 'licenseCountMin'),
    licenseCountMax: firstParam(searchParams, 'licenseCountMax'),
    onboardedBy: firstParam(searchParams, 'onboardedBy'),
  }
}

export default async function OnboardsHistoryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const resolvedSearchParams = await searchParams
  const page = Math.max(1, Number.parseInt(firstParam(resolvedSearchParams, 'page') || '1', 10) || 1)
  const filters = filtersFromSearchParams(resolvedSearchParams)
  const permissions = await getCurrentUserPermissions()

  if (!permissions || (!permissions.hasFullAccess && permissions.permissions['reports.view'] !== true)) {
    return <OnboardsHistoryClient />
  }

  const queryClient = createStockimsQueryClient()
  const queryKey = onboardsReportQueryKey(filters, page)
  const reportParams = buildOnboardsReportSearchParams(filters, page, DEFAULT_PAGE_SIZE)

  await queryClient.prefetchQuery({
    queryKey,
    queryFn: async () => {
      const report = await getOnboardsReport(reportParams, permissions)
      return {
        employees: report.employees,
        total: report.pagination.total,
        page: report.pagination.page,
      }
    },
  })

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <OnboardsHistoryClient />
    </HydrationBoundary>
  )
}
