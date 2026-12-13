type QueryWithKey = {
  queryKey: readonly unknown[]
}

function queryKeyPartMatches(left: unknown, right: unknown) {
  if (Object.is(left, right)) return true

  try {
    return JSON.stringify(left) === JSON.stringify(right)
  } catch {
    return false
  }
}

/**
 * Retain the previous response only when a paginated query changed its page.
 * Entity, view, search, and filter changes deliberately receive a clean load.
 */
export function keepPreviousPageDataForSameContext<T>(
  previousData: T | undefined,
  previousQuery: QueryWithKey | undefined,
  currentQueryKey: readonly unknown[],
  pageKeyIndex: number,
) {
  if (previousData === undefined || !previousQuery) return undefined

  const previousQueryKey = previousQuery.queryKey
  const normalizedPageIndex = pageKeyIndex < 0
    ? currentQueryKey.length + pageKeyIndex
    : pageKeyIndex

  if (
    normalizedPageIndex < 0
    || normalizedPageIndex >= currentQueryKey.length
    || previousQueryKey.length !== currentQueryKey.length
  ) {
    return undefined
  }

  const sameContext = currentQueryKey.every((part, index) => (
    index === normalizedPageIndex
    || queryKeyPartMatches(part, previousQueryKey[index])
  ))

  return sameContext ? previousData : undefined
}
