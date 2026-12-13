import { dehydrate, HydrationBoundary } from '@tanstack/react-query'
import InventoryChangesClient from './inventory-changes-client'
import { getCurrentUserPermissions } from '@/lib/permissions'
import { createStockimsQueryClient } from '@/lib/query-client'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import {
  buildInventoryChangesSearchParams,
  createInventoryChangesQueryKey,
  type InventoryChangesFilters,
} from '@/lib/inventory-changes-query'
import { getInventoryChangesReport } from '@/lib/server/inventory-changes-report'

type SearchParams = Record<string, string | string[] | undefined>

function firstParam(searchParams: SearchParams, key: string) {
  const value = searchParams[key]
  return Array.isArray(value) ? value[0] || '' : value || ''
}

function csvParam(searchParams: SearchParams, key: string) {
  return firstParam(searchParams, key).split(',').map((value) => value.trim()).filter(Boolean)
}

export default async function InventoryChangesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const resolvedSearchParams = await searchParams
  const filters: InventoryChangesFilters = {
    action: firstParam(resolvedSearchParams, 'action'),
    officeIds: csvParam(resolvedSearchParams, 'offices'),
    dateFrom: firstParam(resolvedSearchParams, 'dateFrom'),
    dateTo: firstParam(resolvedSearchParams, 'dateTo'),
    search: firstParam(resolvedSearchParams, 'search'),
  }
  const page = Math.max(1, Number.parseInt(firstParam(resolvedSearchParams, 'page') || '1', 10) || 1)
  const permissions = await getCurrentUserPermissions()

  if (
    !permissions
    || (!permissions.hasFullAccess && permissions.permissions['audit.view'] !== true)
    || filters.dateFrom
    || filters.dateTo
  ) {
    return <InventoryChangesClient />
  }

  const queryClient = createStockimsQueryClient()
  const queryKey = createInventoryChangesQueryKey(filters, page, DEFAULT_PAGE_SIZE)
  const params = buildInventoryChangesSearchParams(filters, page, DEFAULT_PAGE_SIZE)

  await queryClient.prefetchQuery({
    queryKey,
    queryFn: async () => structuredClone(await getInventoryChangesReport(params)),
  })

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <InventoryChangesClient />
    </HydrationBoundary>
  )
}
