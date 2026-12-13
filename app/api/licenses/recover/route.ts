import { NextRequest, NextResponse } from 'next/server'
import { canManageLicenseCategory, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { createNotificationsForTrackingUsers } from '@/lib/notifications'
import { z } from 'zod'

const recoverLicenseSchema = z.object({
  licenseId: z.string(),
  employeeId: z.string(),
  notes: z.string().optional().nullable(),
})

export async function POST(req: NextRequest) {
  try {
    const [permissions, body] = await Promise.all([
      requirePermissionKey('licenses.manage'),
      req.json(),
    ])
    const data = recoverLicenseSchema.parse(body)

    const [employee, license, currentAssignment] = await Promise.all([
      prisma.employee.findUnique({
        where: { id: data.employeeId },
      }),
      prisma.license.findUnique({
        where: { id: data.licenseId },
        include: {
          category: true,
          product: true,
        },
      }),
      prisma.licenseAssignment.findUnique({
        where: {
          licenseId_employeeId: {
            licenseId: data.licenseId,
            employeeId: data.employeeId,
          },
        },
      }),
    ])

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    if (!license) {
      return NextResponse.json({ error: 'License not found' }, { status: 404 })
    }

    if (!(await canManageLicenseCategory(permissions, license.categoryId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    if (!currentAssignment) {
      return NextResponse.json(
        { error: 'License not assigned to this employee' },
        { status: 400 }
      )
    }

    // Delete assignment
    await prisma.licenseAssignment.delete({
      where: {
        licenseId_employeeId: {
          licenseId: data.licenseId,
          employeeId: data.employeeId,
        },
      },
    })

    const [updatedLicense] = await Promise.all([
      prisma.license.findUnique({
        where: { id: data.licenseId },
        include: {
          category: true,
          product: true,
          assignedEmployees: {
            include: {
              employee: true,
            },
          },
        },
      }),
      createAuditLog({
        userId: permissions.userId,
        action: 'RECOVER',
        entity: 'License',
        entityId: license.id,
        details: {
          licenseId: data.licenseId,
          licenseName: license.name,
          productId: license.productId,
          productName: license.product?.name || license.name,
          licenseKey: license.licenseKey,
          employeeId: data.employeeId,
          employeeName: employee.name,
        },
      }),
    ])

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'
    const licenseLabel = license.product?.name || license.name
    await createNotificationsForTrackingUsers(employee.id, {
      type: 'LICENSE_ASSIGNED',
      title: `License Retrieved from ${employee.name}`,
      message: `${licenseLabel} retrieved from ${employee.name} by ${userName}`,
      entity: 'License',
      entityId: license.id,
      actorUserId: permissions.userId,
      actorName: userName,
      metadata: {
        employeeId: employee.id,
        officeId: employee.officeId,
        action: 'recover',
      },
    })

    return NextResponse.json(updatedLicense, { status: 200 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return createErrorResponse(error, 500)
  }
}
