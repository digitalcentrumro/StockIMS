import { NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { getDashboardInsight, type DashboardInsightId } from '@/lib/dashboard-insights'

export async function GET(_req: Request, props: { params: Promise<{ insightId: string }> }) {
  const params = await props.params

  try {
    await requirePermissionKey('dashboard.view')
    const insight = await getDashboardInsight(params.insightId as DashboardInsightId)
    return NextResponse.json(insight)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load dashboard insight'
    const status = message === 'Unknown dashboard insight' ? 404 : 500
    return NextResponse.json({ error: message }, { status })
  }
}

