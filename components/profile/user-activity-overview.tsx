'use client'

import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, Database, Pulse, ShieldCheck, TrendDown, TrendUp } from '@phosphor-icons/react'
import { format } from 'date-fns'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import type { UserActivityRange, UserActivitySummaryResponse } from '@/lib/user-activity-contracts'

const RANGE_OPTIONS: Array<{ value: UserActivityRange; label: string }> = [
  { value: '7d', label: '7d' }, { value: '30d', label: '30d' }, { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' }, { value: 'all', label: 'All' },
]

async function fetchSummary(userId: string, range: UserActivityRange) {
  const timezoneOffset = new Date().getTimezoneOffset()
  const response = await fetch(`/api/users/${encodeURIComponent(userId)}/activity-summary?range=${range}&timezoneOffset=${timezoneOffset}`, { cache: 'no-store' })
  if (!response.ok) throw new Error('Failed to load user activity analytics')
  return response.json() as Promise<UserActivitySummaryResponse>
}

export function UserActivityOverview({ userId, range, onRangeChange }: { userId: string; range: UserActivityRange; onRangeChange: (range: UserActivityRange) => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['user-activity-summary', userId, range], queryFn: () => fetchSummary(userId, range), enabled: Boolean(userId) })
  const maximumTrend = Math.max(1, ...(data?.trend.map((point) => point.total) || [1]))
  return <Card>
    <CardContent className="space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><Pulse className="h-4 w-4" /><span className="text-sm font-semibold">Work activity</span><span className="hidden text-xs text-muted-foreground md:inline">Operational work only</span></div>
        <div className="flex gap-0.5 rounded-md border bg-muted/20 p-0.5" aria-label="Activity period">
          {RANGE_OPTIONS.map((option) => <Button key={option.value} type="button" size="sm" variant={range === option.value ? 'secondary' : 'ghost'} className="h-6 px-2 text-[11px]" onClick={() => onRangeChange(option.value)}>{option.label}</Button>)}
        </div>
      </div>
      {isLoading || !data ? <div className="h-36 animate-pulse rounded-md bg-muted/40" /> : <>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          <Metric label="Actions" value={data.overview.operationalActions} icon={Pulse} />
          <Metric label="Active days" value={data.overview.activeDays} icon={CalendarCheck} />
          <Metric label="Records" value={data.overview.affectedRecords} icon={Database} />
          <Metric label="Change" value={data.overview.trendPercent === null ? 'New' : `${data.overview.trendPercent > 0 ? '+' : ''}${data.overview.trendPercent}%`} icon={data.overview.trendPercent !== null && data.overview.trendPercent < 0 ? TrendDown : TrendUp} />
          <Metric label="Last activity" value={data.overview.lastActivity ? format(new Date(data.overview.lastActivity), 'MMM d, HH:mm') : 'None'} icon={Pulse} />
        </div>
        <div className="grid gap-2 xl:grid-cols-[minmax(220px,0.7fr)_minmax(0,1.3fr)]">
          <section className="flex h-20 items-end gap-1 rounded-md border px-3 pb-2 pt-3" aria-label="Operational activity trend, oldest to newest">
            {data.trend.length ? data.trend.map((point) => <div key={point.bucket} className="group flex h-full min-w-0 flex-1 items-end" title={`${format(new Date(point.bucket), 'PP')}: ${point.total} actions`}><div className="w-full rounded-t-sm bg-primary/70 group-hover:bg-primary" style={{ height: `${Math.max(8, (point.total / maximumTrend) * 100)}%` }} /></div>) : <span className="m-auto text-xs text-muted-foreground">No activity</span>}
          </section>
          <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {data.categories.slice(0, 3).map((category) => <div key={category.key} className="min-w-0 rounded-md border px-3 py-2"><div className="flex justify-between gap-2 text-xs font-medium"><span className="truncate">{category.label}</span><span>{category.total}</span></div><div className="mt-1 truncate text-[10px] text-muted-foreground">{category.metrics.slice(0, 2).map((metric) => `${metric.label} ${metric.count}`).join(' · ')}</div></div>)}
            <div className="min-w-0 rounded-md border px-3 py-2"><div className="flex justify-between gap-2 text-xs font-medium"><span className="flex items-center gap-1 truncate"><ShieldCheck className="h-3.5 w-3.5" />Security</span><span>{data.security.total}</span></div><div className="mt-1 truncate text-[10px] text-muted-foreground">{data.security.metrics.slice(0, 2).map((metric) => `${metric.label} ${metric.count}`).join(' · ') || 'No events'}</div></div>
          </section>
        </div>
      </>}
    </CardContent>
  </Card>
}

function Metric({ label, value, icon: Icon }: { label: string; value: string | number; icon: typeof Pulse }) {
  return <div className="min-w-0 rounded-md border bg-muted/10 px-3 py-2"><div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground"><Icon className="h-3.5 w-3.5" />{label}</div><div className="mt-1 truncate text-base font-semibold tabular-nums">{value}</div></div>
}
