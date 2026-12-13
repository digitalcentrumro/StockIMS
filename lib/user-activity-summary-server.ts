import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import type { UserActivityCategory } from './user-activity-taxonomy'
import { USER_ACTIVITY_CATEGORY_LABELS, classifyUserActivity } from './user-activity-taxonomy'
import type { UserActivityRange, UserActivitySummaryResponse } from './user-activity-contracts'
import { resolveUserActivityPeriod } from './user-activity-range'

const SECURITY_ACTIONS = ['LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'SECURITY_UPDATE']

type CountGroup = { action: string; entity: string; _count: { _all: number } }
type TrendRow = { bucket: Date; action: string; entity: string; count: bigint | number }
type DistinctRow = { active_days: bigint | number; affected_records: bigint | number }

function totalGroups(groups: CountGroup[]) {
  return groups.reduce((total, group) => total + group._count._all, 0)
}

function summarizeGroups(groups: CountGroup[]) {
  const categories = new Map<UserActivityCategory, Map<string, { label: string; count: number }>>()
  for (const group of groups) {
    const classification = classifyUserActivity(group.action, group.entity)
    const metrics = categories.get(classification.category) || new Map()
    const current = metrics.get(classification.metricKey)
    metrics.set(classification.metricKey, {
      label: classification.metricLabel,
      count: (current?.count || 0) + group._count._all,
    })
    categories.set(classification.category, metrics)
  }
  return categories
}

export async function getUserActivitySummary(input: {
  userId: string
  range: UserActivityRange
  timezoneOffset?: number
}): Promise<UserActivitySummaryResponse> {
  const timezoneOffset = Number.isFinite(input.timezoneOffset) ? Math.max(-840, Math.min(840, input.timezoneOffset || 0)) : 0
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { createdAt: true } })
  const period = resolveUserActivityPeriod(input.range, new Date(), user?.createdAt)
  const baseWhere = { userId: input.userId }

  const [currentGroupResult, previousGroupResult, lastOperationalActivity, distinctRows, trendRows] = await Promise.all([
    prisma.auditLog.groupBy({
      by: ['action', 'entity'],
      where: { ...baseWhere, createdAt: { gte: period.from, lte: period.to } },
      _count: { _all: true },
    }),
    prisma.auditLog.groupBy({
      by: ['action', 'entity'],
      where: { ...baseWhere, createdAt: { gte: period.previousFrom, lt: period.previousTo } },
      _count: { _all: true },
    }),
    prisma.auditLog.findFirst({
      where: { ...baseWhere, action: { notIn: SECURITY_ACTIONS }, createdAt: { gte: period.from, lte: period.to } },
      select: { createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.$queryRaw<DistinctRow[]>(Prisma.sql`
      SELECT
        COUNT(DISTINCT DATE("createdAt" - (${timezoneOffset} * INTERVAL '1 minute'))) AS active_days,
        COUNT(DISTINCT ("entity" || ':' || COALESCE("entityId", "id"))) AS affected_records
      FROM "audit_logs"
      WHERE "userId" = ${input.userId}
        AND "createdAt" >= ${period.from}
        AND "createdAt" <= ${period.to}
        AND "action" NOT IN (${Prisma.join(SECURITY_ACTIONS)})
    `),
    prisma.$queryRaw<TrendRow[]>(Prisma.sql`
      SELECT
        date_trunc(${period.bucket}, "createdAt" - (${timezoneOffset} * INTERVAL '1 minute')) AS bucket,
        "action",
        "entity",
        COUNT(*) AS count
      FROM "audit_logs"
      WHERE "userId" = ${input.userId}
        AND "createdAt" >= ${period.from}
        AND "createdAt" <= ${period.to}
      GROUP BY bucket, "action", "entity"
      ORDER BY bucket ASC
    `),
  ])
  const currentGroups = currentGroupResult as unknown as CountGroup[]
  const previousGroups = previousGroupResult as unknown as CountGroup[]

  const currentOperational = currentGroups.filter((group) => classifyUserActivity(group.action, group.entity).operational)
  const previousOperational = previousGroups.filter((group) => classifyUserActivity(group.action, group.entity).operational)
  const currentTotal = totalGroups(currentOperational)
  const previousTotal = totalGroups(previousOperational)
  const categoryMetrics = summarizeGroups(currentGroups)
  const categoryKeys = Array.from(categoryMetrics.keys()).filter((key) => key !== 'security')
  const categories = categoryKeys.map((key) => {
    const metrics = Array.from(categoryMetrics.get(key)?.entries() || [])
      .map(([metricKey, metric]) => ({ key: metricKey, label: metric.label, count: metric.count }))
      .sort((left, right) => right.count - left.count)
    return { key, label: USER_ACTIVITY_CATEGORY_LABELS[key], total: metrics.reduce((sum, metric) => sum + metric.count, 0), metrics }
  }).sort((left, right) => right.total - left.total)
  const securityMetrics = Array.from(categoryMetrics.get('security')?.entries() || [])
    .map(([key, metric]) => ({ key, label: metric.label, count: metric.count }))
    .sort((left, right) => right.count - left.count)

  const trendMap = new Map<string, { bucket: string; total: number; categories: Partial<Record<UserActivityCategory, number>> }>()
  for (const row of trendRows) {
    const classification = classifyUserActivity(row.action, row.entity)
    if (!classification.operational) continue
    const bucket = new Date(row.bucket).toISOString()
    const point = trendMap.get(bucket) || { bucket, total: 0, categories: {} }
    const count = Number(row.count)
    point.total += count
    point.categories[classification.category] = (point.categories[classification.category] || 0) + count
    trendMap.set(bucket, point)
  }

  return {
    period: { range: input.range, from: period.from.toISOString(), to: period.to.toISOString(), bucket: period.bucket },
    overview: {
      operationalActions: currentTotal,
      previousPeriodActions: previousTotal,
      trendPercent: previousTotal === 0 ? (currentTotal === 0 ? 0 : null) : Math.round(((currentTotal - previousTotal) / previousTotal) * 100),
      activeDays: Number(distinctRows[0]?.active_days || 0),
      affectedRecords: Number(distinctRows[0]?.affected_records || 0),
      lastActivity: lastOperationalActivity?.createdAt.toISOString() || null,
    },
    categories,
    security: {
      key: 'security',
      label: USER_ACTIVITY_CATEGORY_LABELS.security,
      total: securityMetrics.reduce((sum, metric) => sum + metric.count, 0),
      metrics: securityMetrics,
    },
    trend: Array.from(trendMap.values()),
  }
}
