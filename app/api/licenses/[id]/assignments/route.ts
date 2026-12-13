import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'
import { canManageLicenseCategory, requirePermissionKey } from '@/lib/permissions'

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('licenses.view')
    const licenseId = params.id

    const license = await prisma.license.findUnique({
      where: { id: licenseId },
      select: { categoryId: true },
    })

    if (!license) {
      return NextResponse.json([])
    }

    const canView = await canManageLicenseCategory(permissions, license.categoryId)
    if (!canView) {
      return createErrorResponse('Forbidden: No permission for this category', 403)
    }

    // Get all assignments for this license
    const assignments = await prisma.licenseAssignment.findMany({
      where: {
        licenseId,
      },
      include: {
        license: {
          select: {
            status: true,
            licenseKey: true,
            product: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        employee: {
          include: {
            office: true,
          },
        },
      },
      orderBy: { assignedAt: 'desc' },
    })

    // Get audit logs to find who assigned each license
    const auditLogs = await prisma.auditLog.findMany({
      where: {
        entity: 'License',
        action: 'ASSIGN',
        entityId: licenseId,
      },
      include: {
        user: {
          select: {
            name: true,
            username: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    // Create a map of assignment ID to assigned by user
    const assignedByMap = new Map<string, string>()
    auditLogs.forEach(log => {
      try {
        const details = log.details ? JSON.parse(log.details) : {}
        const employeeId = details.employeeId
        if (employeeId && !assignedByMap.has(employeeId)) {
          assignedByMap.set(employeeId, log.user?.name || log.user?.username || 'Unknown')
        }
      } catch {
        // Ignore parse errors
      }
    })

    // Combine assignment data with assigned by information
    const assignmentsWithDetails = assignments.map(assignment => ({
      id: assignment.id,
      employee: {
        id: assignment.employee.id,
        name: assignment.employee.name,
        office: {
          name: assignment.employee.office.name,
        },
      },
      assignedAt: assignment.assignedAt,
      notes: assignment.notes,
      assignedBy: assignedByMap.get(assignment.employee.id) || 'Unknown',
      licenseStatus: assignment.license.status,
      licenseKey: assignment.license.licenseKey,
      product: assignment.license.product,
    }))

    return NextResponse.json(assignmentsWithDetails)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}
