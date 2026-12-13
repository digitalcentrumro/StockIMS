'use client'

import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

interface DashboardInsightColumn {
  key: string
  label: string
}

interface DashboardInsightRow {
  id: string
  values: Record<string, string | number | null>
  links?: Record<string, string>
  actions: Array<{ label: string; href: string }>
}

interface DashboardInsightResponse {
  id: string
  title: string
  description: string
  count: number
  columns: DashboardInsightColumn[]
  rows: DashboardInsightRow[]
}

async function fetchInsight(id: string) {
  const response = await fetch(`/api/dashboard/insights/${id}`, { cache: 'no-store' })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new Error(payload?.error || 'Failed to load insight')
  }
  return response.json() as Promise<DashboardInsightResponse>
}

export function DashboardInsightPanel({
  insightId,
  onClose,
}: {
  insightId: string | null
  onClose: () => void
}) {
  const open = Boolean(insightId)
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-insight', insightId],
    queryFn: () => fetchInsight(insightId || ''),
    enabled: Boolean(insightId),
  })

  return (
    <DetailSidePanel
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose()
      }}
      title={data?.title || 'Dashboard Insight'}
      description={data?.description || 'Detailed records behind the selected dashboard metric.'}
      contentClassName="p-3 sm:p-4"
    >
      <div className="grid gap-4">
        {isLoading ? (
          <div className="rounded-lg border border-border/80 bg-card p-4 text-sm text-muted-foreground">
            Loading insight...
          </div>
        ) : null}

        {error ? (
          <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive">
            {error instanceof Error ? error.message : 'Failed to load insight'}
          </div>
        ) : null}

        {data ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-card px-4 py-3">
              <span className="text-sm font-medium text-muted-foreground">Records</span>
              <span className="metric-number text-2xl font-semibold text-foreground">{data.count}</span>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  {data.columns.map((column) => (
                    <TableHead key={column.key}>{column.label}</TableHead>
                  ))}
                  <TableHead className="w-[10rem]">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={data.columns.length + 1} className="text-center text-muted-foreground">
                      No records found.
                    </TableCell>
                  </TableRow>
                ) : null}
                {data.rows.map((row) => (
                  <TableRow key={row.id}>
                    {data.columns.map((column) => (
                      <TableCell key={column.key}>
                        {row.links?.[column.key] ? (
                          <Link href={row.links[column.key]} className="text-primary hover:underline">
                            {row.values[column.key] ?? '-'}
                          </Link>
                        ) : (
                          row.values[column.key] ?? '-'
                        )}
                      </TableCell>
                    ))}
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {row.actions.map((action) => (
                          <Link key={`${row.id}-${action.href}-${action.label}`} href={action.href}>
                            <Button size="sm" variant="outline">{action.label}</Button>
                          </Link>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </div>
    </DetailSidePanel>
  )
}
