import type { UserActivityRange } from './user-activity-contracts'

const DAY_MS = 24 * 60 * 60 * 1000

export function normalizeUserActivityRange(value: string | null | undefined): UserActivityRange {
  return value === '7d' || value === 'quarter' || value === 'year' || value === 'all' ? value : '30d'
}

export function resolveUserActivityPeriod(range: UserActivityRange, now = new Date(), accountCreatedAt?: Date | null) {
  const durationDays = range === '7d' ? 7 : range === '30d' ? 30 : range === 'quarter' ? 90 : range === 'year' ? 365 : null
  const from = durationDays === null
    ? accountCreatedAt || new Date(0)
    : new Date(now.getTime() - durationDays * DAY_MS)
  const durationMs = Math.max(DAY_MS, now.getTime() - from.getTime())
  return {
    from,
    to: now,
    previousFrom: new Date(from.getTime() - durationMs),
    previousTo: from,
    bucket: (range === '7d' || range === '30d' ? 'day' : range === 'quarter' ? 'week' : 'month') as 'day' | 'week' | 'month',
  }
}
