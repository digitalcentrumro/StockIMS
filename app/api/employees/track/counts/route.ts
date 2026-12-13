import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'

export const dynamic = 'force-dynamic'


export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('employees.track')

    const employeeIdsParam = req.nextUrl.searchParams.get('ids')
    if (!employeeIdsParam) {
      return NextResponse.json({ counts: {} })
    }

    const employeeIds = employeeIdsParam.split(',').filter(Boolean)

    if (employeeIds.length === 0) {
      return NextResponse.json({ counts: {} })
    }

    const employees = await prisma.employee.findMany({
      where: { id: { in: employeeIds } },
      select: { officeId: true },
    })
    employees.forEach((employee) => requireOfficeAccess(permissions, employee.officeId))

    const trackingRecords = await prisma.employeeTracking.findMany({
      where: {
        employeeId: { in: employeeIds },
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            username: true,
          },
        },
      },
      orderBy: [
        { employeeId: 'asc' },
        { createdAt: 'asc' },
      ],
    })

    const counts: Record<string, number> = {}
    const trackers: Record<string, Array<{ id: string; name: string | null; username: string }>> = {}
    trackingRecords.forEach((record) => {
      counts[record.employeeId] = (counts[record.employeeId] || 0) + 1
      if (!trackers[record.employeeId]) {
        trackers[record.employeeId] = []
      }
      trackers[record.employeeId].push(record.user)
    })

    employeeIds.forEach(id => {
      if (!(id in counts)) {
        counts[id] = 0
      }
      if (!(id in trackers)) {
        trackers[id] = []
      }
    })

    return NextResponse.json({ counts, trackers })
  } catch (error: any) {
    console.error('Error fetching tracking counts:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 500
    return createErrorResponse(error, status)
  }
}
