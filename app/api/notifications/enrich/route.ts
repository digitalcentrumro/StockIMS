import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'


export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const searchParams = req.nextUrl.searchParams
    const notificationIds = searchParams.get('ids')?.split(',') || []

    if (notificationIds.length === 0) {
      return NextResponse.json({ enriched: [] })
    }

    const notifications = await prisma.notification.findMany({
      where: {
        id: { in: notificationIds },
        userId: session.user.id,
      },
    })

    // Enrich notifications with employee IDs
    const enriched = await Promise.all(
      notifications.map(async (notification) => {
        let employeeId: string | null = null

        // If entity is Employee, entityId is the employee ID
        if (notification.entity === 'Employee' && notification.entityId) {
          const employee = await prisma.employee.findUnique({
            where: { id: notification.entityId },
            select: { id: true },
          })
          if (employee) {
            employeeId = employee.id
          } else {
            const note = await prisma.employeeNote.findUnique({
              where: { id: notification.entityId },
              select: { employeeId: true },
            })
            employeeId = note?.employeeId || null
          }
        }
        // If entity is EmployeeNote, fetch the employee from the note
        else if (notification.entity === 'EmployeeNote' && notification.entityId) {
          const note = await prisma.employeeNote.findUnique({
            where: { id: notification.entityId },
            select: { employeeId: true },
          })
          employeeId = note?.employeeId || null
        }
        // If entity is Assignment, fetch the employee from the assignment
        else if (notification.entity === 'Assignment' && notification.entityId) {
          const assignment = await prisma.equipmentAssignment.findUnique({
            where: { id: notification.entityId },
            select: { employeeId: true },
          })
          employeeId = assignment?.employeeId || null
        }
        // If entity is Transfer, fetch employee from transfer
        else if (notification.entity === 'Transfer' && notification.entityId) {
          const transfer = await prisma.equipmentTransfer.findUnique({
            where: { id: notification.entityId },
            select: { fromEmployeeId: true, toEmployeeId: true },
          })
          // Use fromEmployeeId as primary, but we could return both
          employeeId = transfer?.fromEmployeeId || transfer?.toEmployeeId || null
        }

        return {
          notificationId: notification.id,
          employeeId,
        }
      })
    )

    return NextResponse.json({ enriched })
  } catch (error: any) {
    console.error('Failed to enrich notifications:', error)
    return NextResponse.json({ error: error.message || 'Failed to enrich notifications' }, { status: 500 })
  }
}

