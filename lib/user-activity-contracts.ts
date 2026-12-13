import type { UserActivityCategory } from './user-activity-taxonomy'

export type UserActivityRange = '7d' | '30d' | 'quarter' | 'year' | 'all'

export interface UserActivityMetric {
  key: string
  label: string
  count: number
}

export interface UserActivityCategorySummary {
  key: UserActivityCategory
  label: string
  total: number
  metrics: UserActivityMetric[]
}

export interface UserActivityTrendPoint {
  bucket: string
  total: number
  categories: Partial<Record<UserActivityCategory, number>>
}

export interface UserActivitySummaryResponse {
  period: {
    range: UserActivityRange
    from: string
    to: string
    bucket: 'day' | 'week' | 'month'
  }
  overview: {
    operationalActions: number
    previousPeriodActions: number
    trendPercent: number | null
    activeDays: number
    affectedRecords: number
    lastActivity: string | null
  }
  categories: UserActivityCategorySummary[]
  security: UserActivityCategorySummary
  trend: UserActivityTrendPoint[]
}

export interface UserActivityItem {
  id: string
  action: string
  entity: string
  entityId: string | null
  createdAt: string
  details: string | null
  category: UserActivityCategory
  categoryLabel: string
}

export interface UserActivityPageResponse {
  items: UserActivityItem[]
  pageInfo: {
    page: number
    pageSize: number
    totalItems: number
    totalPages: number
  }
}
