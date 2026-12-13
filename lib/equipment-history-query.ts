export interface EquipmentHistoryFilters {
  search: string
  status: string
  officeId: string
  dateFrom: string
  dateTo: string
}

export function createEquipmentHistoryQueryKey(filters: EquipmentHistoryFilters, page: number) {
  return [
    'reports',
    'equipment-history',
    filters.search,
    filters.status,
    filters.officeId,
    filters.dateFrom,
    filters.dateTo,
    page,
  ] as const
}

export function buildEquipmentHistorySearchParams(
  filters: EquipmentHistoryFilters,
  page: number,
  limit: number,
  timezoneOffset?: number,
) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (filters.search) params.set('serialNumber', filters.search)
  if (filters.status) params.set('status', filters.status)
  if (filters.officeId) params.set('officeId', filters.officeId)
  if (filters.dateFrom) params.set('createdFrom', filters.dateFrom)
  if (filters.dateTo) params.set('createdTo', filters.dateTo)
  if ((filters.dateFrom || filters.dateTo) && Number.isFinite(timezoneOffset)) {
    params.set('timezoneOffset', String(timezoneOffset))
  }
  return params
}
