import { NextRequest, NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/error-handler'
import { requirePermissionKey } from '@/lib/permissions'
import { getOnboardsReport } from '@/lib/server/onboards-report'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('reports.view')
    const report = await getOnboardsReport(req.nextUrl.searchParams, permissions)
    return NextResponse.json(report)
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}
