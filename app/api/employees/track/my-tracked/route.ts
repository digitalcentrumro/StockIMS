import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'

export const dynamic = 'force-dynamic'


export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('employees.track')
    const officeScope = officeScopeWhere(permissions)

    // Get all employees the current user is tracking
    const trackingRecords = await prisma.employeeTracking.findMany({
      where: {
        userId: permissions.userId,
        ...(officeScope ? { employee: { officeId: officeScope } } : {}),
      },
      select: {
        employeeId: true,
        employee: { select: { officeId: true } },
      },
    })

    trackingRecords.forEach((tracking) => {
      requireOfficeAccess(permissions, tracking.employee.officeId)
    })

    const employeeIds = trackingRecords.map(t => t.employeeId)

    return NextResponse.json({ employeeIds })
  } catch (error: any) {
    console.error('Error fetching tracked employees:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 500
    return createErrorResponse(error, status)
  }
}
