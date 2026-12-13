import { NextRequest, NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/error-handler'
import { requirePermissionKey } from '@/lib/permissions'
import { getInventoryChangesReport } from '@/lib/server/inventory-changes-report'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    await requirePermissionKey('audit.view')
    const report = await getInventoryChangesReport(request.nextUrl.searchParams)
    return NextResponse.json(report)
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}
