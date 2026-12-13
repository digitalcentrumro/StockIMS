export interface InventoryChangesFilters {
  action: string
  officeIds: string[]
  dateFrom: string
  dateTo: string
  search: string
}

export function createInventoryChangesQueryKey(
  filters: InventoryChangesFilters,
  page: number,
  limit: number,
) {
  return [
    'inventory-changes',
    page,
    limit,
    filters.action,
    filters.officeIds.join(','),
    filters.dateFrom,
    filters.dateTo,
    filters.search,
  ] as const
}

export function buildInventoryChangesSearchParams(
  filters: InventoryChangesFilters,
  page: number,
  limit: number,
  timezoneOffset?: number,
) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (filters.action) params.set('action', filters.action)
  if (filters.officeIds.length > 0) params.set('offices', filters.officeIds.join(','))
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom)
  if (filters.dateTo) params.set('dateTo', filters.dateTo)
  if ((filters.dateFrom || filters.dateTo) && Number.isFinite(timezoneOffset)) {
    params.set('timezoneOffset', String(timezoneOffset))
  }
  if (filters.search.trim()) params.set('search', filters.search.trim())
  return params
}
