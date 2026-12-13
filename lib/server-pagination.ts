export interface PageInfo {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

export interface PageResult<T, TSummary = undefined, TFacets = undefined> {
  items: T[]
  pageInfo: PageInfo
  summary?: TSummary
  facets?: TFacets
}

export function parsePageParams(
  searchParams: URLSearchParams,
  options: { defaultPageSize?: number; maxPageSize?: number } = {},
) {
  const defaultPageSize = options.defaultPageSize ?? 15
  const maxPageSize = options.maxPageSize ?? 100
  const parsedPage = Number(searchParams.get('page') || 1)
  const parsedPageSize = Number(searchParams.get('pageSize') || searchParams.get('limit') || defaultPageSize)
  const page = Number.isFinite(parsedPage) ? Math.max(1, Math.trunc(parsedPage)) : 1
  const pageSize = Number.isFinite(parsedPageSize)
    ? Math.min(maxPageSize, Math.max(1, Math.trunc(parsedPageSize)))
    : defaultPageSize

  return { page, pageSize, skip: (page - 1) * pageSize }
}

export function pageInfo(page: number, pageSize: number, totalItems: number): PageInfo {
  return {
    page,
    pageSize,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
  }
}

export function pageResult<T, TSummary = undefined, TFacets = undefined>(
  items: T[],
  page: number,
  pageSize: number,
  totalItems: number,
  extras: { summary?: TSummary; facets?: TFacets } = {},
): PageResult<T, TSummary, TFacets> {
  return { items, pageInfo: pageInfo(page, pageSize, totalItems), ...extras }
}
