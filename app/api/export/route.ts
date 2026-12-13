import { NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { generateEntireExport } from '@/lib/excel'
import { format } from 'date-fns'
import { createRouteErrorResponse } from '@/lib/error-handler'

export async function GET() {
  try {
    const permissions = await requirePermissionKey('export.run')
    if (!permissions.hasFullAccess) {
      return NextResponse.json(
        { error: 'Forbidden: full office access is required for an entire export' },
        { status: 403 },
      )
    }
    const userId = permissions.userId
    
    const workbook = await generateEntireExport(userId)
    const dateStr = format(new Date(), 'yyyy-MM-dd')
    const filename = `stockims-entire-export-${dateStr}.xlsx`
    
    const buffer = await workbook.xlsx.writeBuffer()
    
    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to export data')
  }
}
