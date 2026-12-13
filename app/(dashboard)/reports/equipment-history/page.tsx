import { dehydrate, HydrationBoundary } from '@tanstack/react-query'
import EquipmentHistoryClient from './equipment-history-client'
import { getCurrentUserPermissions } from '@/lib/permissions'
import { createStockimsQueryClient } from '@/lib/query-client'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import {
  buildEquipmentHistorySearchParams,
  createEquipmentHistoryQueryKey,
  type EquipmentHistoryFilters,
} from '@/lib/equipment-history-query'
import { getEquipmentList } from '@/lib/server/equipment-list'

type SearchParams = Record<string, string | string[] | undefined>

function firstParam(searchParams: SearchParams, key: string) {
  const value = searchParams[key]
  return Array.isArray(value) ? value[0] || '' : value || ''
}

export default async function EquipmentHistoryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const resolvedSearchParams = await searchParams
  const filters: EquipmentHistoryFilters = {
    search: firstParam(resolvedSearchParams, 'search'),
    status: firstParam(resolvedSearchParams, 'status'),
    officeId: firstParam(resolvedSearchParams, 'office'),
    dateFrom: firstParam(resolvedSearchParams, 'dateFrom'),
    dateTo: firstParam(resolvedSearchParams, 'dateTo'),
  }
  const page = Math.max(1, Number.parseInt(firstParam(resolvedSearchParams, 'page') || '1', 10) || 1)
  const permissions = await getCurrentUserPermissions()

  if (
    !permissions
    || (!permissions.hasFullAccess && permissions.permissions['equipment.view'] !== true)
    || filters.dateFrom
    || filters.dateTo
  ) {
    return <EquipmentHistoryClient />
  }

  const queryClient = createStockimsQueryClient()
  const queryKey = createEquipmentHistoryQueryKey(filters, page)
  const params = buildEquipmentHistorySearchParams(filters, page, DEFAULT_PAGE_SIZE)

  await queryClient.prefetchQuery({
    queryKey,
    queryFn: async () => {
      const result = await getEquipmentList(params, permissions)
      return {
        equipment: structuredClone(result.equipment),
        total: result.total,
        page: result.page,
      }
    },
  })

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <EquipmentHistoryClient />
    </HydrationBoundary>
  )
}
