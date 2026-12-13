export const dynamic = 'force-dynamic'

import { unstable_cache } from 'next/cache'
import { isDemoSessionOverlayEnabled } from '@/lib/demo-mode'
import { getCurrentSession } from '@/lib/server/auth-session'
import { getDashboardData } from '@/lib/dashboard-data-server'
import { STOCKIMS_DASHBOARD_CACHE_TAG } from '@/lib/server/next-cache-invalidation'
import DashboardWorkspace from './dashboard-workspace'
import { ServiceUnavailable } from '@/components/errors/service-unavailable'

const getCachedDashboardData = unstable_cache(
  () => getDashboardData(),
  ['stockims-dashboard-data-v3'],
  { revalidate: 15, tags: [STOCKIMS_DASHBOARD_CACHE_TAG] },
)

export default async function DashboardPage() {
  const session = await getCurrentSession()
  if (!session) return null

  // Session-overlay demo data is private to one visitor. Never place those
  // results in Next's process-wide cache. Normal client deployments use a
  // short fallback TTL plus event-driven tag invalidation after mutations.
  let dashboardData
  try {
    dashboardData = isDemoSessionOverlayEnabled()
      ? await getDashboardData()
      : await getCachedDashboardData()
  } catch (error) {
    console.warn('Dashboard data temporarily unavailable:', error)
    return (
      <ServiceUnavailable
        title="Dashboard temporarily unavailable"
        description="The dashboard could not load the latest data. Your data was not changed. Try again in a moment."
      />
    )
  }
  return (
    <DashboardWorkspace
      userName={(session.user as { name?: string }).name || session.user.username || 'there'}
      stats={dashboardData.stats}
      operations={dashboardData.operations}
      equipmentAnalytics={dashboardData.equipmentAnalytics}
      timeAnalytics={dashboardData.timeAnalytics}
    />
  )
}
