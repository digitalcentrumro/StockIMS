import { NextRequest, NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/error-handler'
import { requireUserActivityAccess } from '@/lib/user-activity-access'
import { getUserActivitySummary } from '@/lib/user-activity-summary-server'

// Compatibility endpoint for older clients. It now uses database aggregation
// instead of loading every audit record into application memory.
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  try {
    await requireUserActivityAccess(id)
    const summary = await getUserActivitySummary({ userId: id, range: '30d' })
    const groupedActionBreakdown = Object.fromEntries(
      summary.categories.flatMap((category) => category.metrics.map((metric) => [metric.label, metric.count])),
    )
    return NextResponse.json({
      totalActions: summary.overview.operationalActions + summary.security.total,
      thisWeek: summary.trend.slice(-7).reduce((total, point) => total + point.total, 0),
      thisMonth: summary.overview.operationalActions,
      previousWeek: summary.overview.previousPeriodActions,
      trend: summary.overview.trendPercent === null || summary.overview.trendPercent === 0 ? 'stable' : summary.overview.trendPercent > 0 ? 'up' : 'down',
      groupedActionBreakdown,
      actionBreakdown: groupedActionBreakdown,
      entityBreakdown: {},
      firstActivity: summary.period.from,
      lastActivity: summary.overview.lastActivity,
      avgPerDay: (summary.overview.operationalActions / 30).toFixed(1),
      mostActiveDay: '-',
      equipmentManaged: summary.categories.find((category) => category.key === 'inventory')?.total || 0,
      employeesManaged: summary.categories.find((category) => category.key === 'people')?.total || 0,
      transfersHandled: summary.categories.find((category) => category.key === 'asset-lifecycle')?.metrics.find((metric) => metric.label === 'Assets transferred')?.count || 0,
      recoveriesPerformed: summary.categories.find((category) => category.key === 'asset-lifecycle')?.metrics.find((metric) => metric.label === 'Assets recovered')?.count || 0,
      accountCreated: summary.period.from,
    })
  } catch (error) {
    return createErrorResponse(error, 400)
  }
}
