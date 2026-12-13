import { NextRequest, NextResponse } from 'next/server'
import { canManageLicenseCategory, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { createNotificationsForTrackingUsers } from '@/lib/notifications'
import { z } from 'zod'

const transferLicenseSchema = z.object({
  licenseId: z.string(),
  fromEmployeeId: z.string(),
  toEmployeeId: z.string(),
  notes: z.string().optional().nullable(),
})

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('licenses.manage')
    const body = await req.json()
    const data = transferLicenseSchema.parse(body)

    // Get license
    const license = await prisma.license.findUnique({
      where: { id: data.licenseId },
      include: {
        category: true,
        product: true,
      },
    })

    if (!license) {
      return NextResponse.json({ error: 'License not found' }, { status: 404 })
    }

    const canManage = await canManageLicenseCategory(permissions, license.categoryId)
    if (!canManage) {
      return createErrorResponse('Forbidden: No permission for this category', 403)
    }

    // Get employees
    const [fromEmployee, toEmployee] = await Promise.all([
      prisma.employee.findUnique({ where: { id: data.fromEmployeeId } }),
      prisma.employee.findUnique({ where: { id: data.toEmployeeId } }),
    ])

    if (!fromEmployee || !toEmployee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    // Get current assignment
    const currentAssignment = await prisma.licenseAssignment.findUnique({
      where: {
        licenseId_employeeId: {
          licenseId: data.licenseId,
          employeeId: data.fromEmployeeId,
        },
      },
    })

    if (!currentAssignment) {
      return NextResponse.json(
        { error: 'License not assigned to source employee' },
        { status: 400 }
      )
    }

    // Check if license is already assigned to destination employee
    const existingAssignment = await prisma.licenseAssignment.findUnique({
      where: {
        licenseId_employeeId: {
          licenseId: data.licenseId,
          employeeId: data.toEmployeeId,
        },
      },
    })

    if (existingAssignment) {
      return NextResponse.json(
        { error: 'License already assigned to destination employee' },
        { status: 400 }
      )
    }

    // Transfer assignment in a transaction
    await prisma.$transaction([
      // Delete old assignment
      prisma.licenseAssignment.delete({
        where: {
          licenseId_employeeId: {
            licenseId: data.licenseId,
            employeeId: data.fromEmployeeId,
          },
        },
      }),
      // Create new assignment
      prisma.licenseAssignment.create({
        data: {
          licenseId: data.licenseId,
          employeeId: data.toEmployeeId,
          assignedById: permissions.userId,
          notes: data.notes || null,
        },
      }),
    ])

    // Create audit log
    await createAuditLog({
      userId: permissions.userId,
      action: 'TRANSFER',
      entity: 'License',
      entityId: license.id,
      details: {
        licenseId: data.licenseId,
        licenseName: license.name,
        productId: license.productId,
        productName: license.product?.name || license.name,
        licenseKey: license.licenseKey,
        fromEmployeeId: data.fromEmployeeId,
        fromEmployeeName: fromEmployee.name,
        toEmployeeId: data.toEmployeeId,
        toEmployeeName: toEmployee.name,
      },
    })

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'
    const licenseLabel = license.product?.name || license.name
    await Promise.all([
      createNotificationsForTrackingUsers(fromEmployee.id, {
        type: 'LICENSE_ASSIGNED',
        title: `License Transferred from ${fromEmployee.name}`,
        message: `${licenseLabel} transferred from ${fromEmployee.name} to ${toEmployee.name} by ${userName}`,
        entity: 'License',
        entityId: license.id,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          fromEmployeeId: fromEmployee.id,
          toEmployeeId: toEmployee.id,
          fromOfficeId: fromEmployee.officeId,
          toOfficeId: toEmployee.officeId,
        },
      }),
      createNotificationsForTrackingUsers(toEmployee.id, {
        type: 'LICENSE_ASSIGNED',
        title: `License Transferred to ${toEmployee.name}`,
        message: `${licenseLabel} transferred from ${fromEmployee.name} to ${toEmployee.name} by ${userName}`,
        entity: 'License',
        entityId: license.id,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          fromEmployeeId: fromEmployee.id,
          toEmployeeId: toEmployee.id,
          fromOfficeId: fromEmployee.officeId,
          toOfficeId: toEmployee.officeId,
        },
      }),
    ])

    // Get updated license with assignments
    const updatedLicense = await prisma.license.findUnique({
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
    })

    return NextResponse.json(updatedLicense, { status: 200 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return createErrorResponse(error, 500)
  }
}
