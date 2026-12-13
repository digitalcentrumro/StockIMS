export const STOCKIMS_DASHBOARD_CACHE_TAG = 'stockims-dashboard'

const globalForCacheInvalidation = globalThis as typeof globalThis & {
  stockimsDashboardCacheWarningShown?: boolean
}

export async function invalidateStockimsDashboardCache() {
  // This module is also reachable from seed/maintenance scripts through the
  // audit helper. Avoid loading the Next runtime outside a compiled Next
  // server process.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return

  try {
    const { revalidateTag } = await import('next/cache')
    revalidateTag(STOCKIMS_DASHBOARD_CACHE_TAG)
  } catch (error) {
    if (globalForCacheInvalidation.stockimsDashboardCacheWarningShown) return
    globalForCacheInvalidation.stockimsDashboardCacheWarningShown = true
    console.warn('[CACHE] Failed to invalidate the dashboard data tag:', error)
  }
}
