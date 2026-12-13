export interface OnboardsFilters {
  search: string
  officeIds: string[]
  jobTitle: string
  startDateFrom: string
  startDateTo: string
  equipmentCountMin: string
  equipmentCountMax: string
  licenseCountMin: string
  licenseCountMax: string
  onboardedBy: string
}

export function onboardsReportQueryKey(filters: OnboardsFilters, page: number) {
  return ['reports', 'onboards', filters, page] as const
}

export function buildOnboardsReportSearchParams(filters: OnboardsFilters, page: number, limit: number) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (filters.search) params.set('search', filters.search)
  if (filters.officeIds.length > 0) params.set('officeIds', filters.officeIds.join(','))
  if (filters.jobTitle) params.set('jobTitle', filters.jobTitle)
  if (filters.startDateFrom) params.set('startDateFrom', filters.startDateFrom)
  if (filters.startDateTo) params.set('startDateTo', filters.startDateTo)
  if (filters.equipmentCountMin) params.set('equipmentCountMin', filters.equipmentCountMin)
  if (filters.equipmentCountMax) params.set('equipmentCountMax', filters.equipmentCountMax)
  if (filters.licenseCountMin) params.set('licenseCountMin', filters.licenseCountMin)
  if (filters.licenseCountMax) params.set('licenseCountMax', filters.licenseCountMax)
  if (filters.onboardedBy) params.set('onboardedBy', filters.onboardedBy)
  return params
}
