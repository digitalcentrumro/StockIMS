import { NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { getUserLicenseCategoryPermissions, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export async function POST() {
  try {
    const permissions = await requirePermissionKey('licenses.manage')
    const categoryIds = await getUserLicenseCategoryPermissions(permissions.userId)

    const assignments = await prisma.licenseAssignment.findMany({
      where: {
        employee: {
          endDate: {
            not: null,
          },
        },
        license: {
          categoryId: { in: categoryIds },
        },
      },
      include: {
        employee: true,
        license: {
          include: {
            product: true,
          },
        },
      },
    })

    if (assignments.length === 0) {
      return NextResponse.json({ reclaimed: 0 })
    }

    await prisma.licenseAssignment.deleteMany({
      where: {
        id: {
          in: assignments.map((assignment) => assignment.id),
        },
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'BULK_RECLAIM',
      entity: 'License',
      entityId: 'former-employees',
      details: {
        reclaimed: assignments.length,
        licenses: assignments.slice(0, 50).map((assignment) => ({
          licenseId: assignment.licenseId,
          productName: assignment.license.product?.name || assignment.license.name,
          employeeId: assignment.employeeId,
          employeeName: assignment.employee.name,
        })),
      },
    })

    return NextResponse.json({ reclaimed: assignments.length })
  } catch (error) {
    return createErrorResponse(error instanceof Error ? error.message : 'Failed to reclaim licenses', 500)
  }
}
