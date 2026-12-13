import { NextRequest, NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/error-handler'
import { requireUserActivityAccess } from '@/lib/user-activity-access'
import { normalizeUserActivityRange } from '@/lib/user-activity-range'
import { getUserActivitySummary } from '@/lib/user-activity-summary-server'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  try {
    await requireUserActivityAccess(id)
    const range = normalizeUserActivityRange(req.nextUrl.searchParams.get('range'))
    const timezoneOffset = Number(req.nextUrl.searchParams.get('timezoneOffset') || 0)
    return NextResponse.json(await getUserActivitySummary({ userId: id, range, timezoneOffset }))
  } catch (error) {
    return createErrorResponse(error, 400)
  }
}
