import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'

export const dynamic = 'force-dynamic'


export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('employees.track')
    const officeScope = officeScopeWhere(permissions)

    // Get all employees the current user is tracking with details
    const trackingRecords = await prisma.employeeTracking.findMany({
      where: {
        userId: permissions.userId,
        ...(officeScope ? { employee: { officeId: officeScope } } : {}),
      },
      include: {
        employee: {
          include: {
            office: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    trackingRecords.forEach((tracking) => {
      requireOfficeAccess(permissions, tracking.employee.officeId)
    })

    // Get recent activity for tracked employees
    const employeeIds = trackingRecords.map(t => t.employeeId)
    
    // Fetch recent notifications related to these employees
    const recentNotifications = await prisma.notification.findMany({
      where: {
        userId: permissions.userId,
        entity: 'Employee',
        entityId: { in: employeeIds },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })

    // Group notifications by employee
    const employeeIdSet = new Set(employeeIds)
    const activityByEmployee = new Map<string, Array<{
      type: string
      description: string
      date: string
    }>>()

    recentNotifications.forEach(notif => {
      if (notif.entityId && employeeIdSet.has(notif.entityId)) {
        if (!activityByEmployee.has(notif.entityId)) {
          activityByEmployee.set(notif.entityId, [])
        }
        activityByEmployee.get(notif.entityId)!.push({
          type: notif.type,
          description: notif.message,
          date: notif.createdAt.toISOString(),
        })
      }
    })

    // Format response
    const employees = trackingRecords.map(tracking => ({
      id: tracking.employee.id,
      name: tracking.employee.name,
      jobTitle: tracking.employee.jobTitle,
      office: {
        id: tracking.employee.office.id,
        name: tracking.employee.office.name,
      },
      startDate: tracking.employee.startDate.toISOString(),
      endDate: tracking.employee.endDate?.toISOString() || null,
      trackedAt: tracking.createdAt.toISOString(),
      recentActivity: activityByEmployee.get(tracking.employeeId) || [],
    }))

    return NextResponse.json({ employees })
  } catch (error: any) {
    console.error('Error fetching tracked employees details:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 500
    return createErrorResponse(error, status)
  }
}
