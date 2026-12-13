import { NextResponse } from 'next/server'
import { createErrorResponse } from '@/lib/error-handler'
import { isLicenseExpired } from '@/lib/license-availability'
import { getUserLicenseCategoryPermissions, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export async function GET() {
  try {
    const permissions = await requirePermissionKey('licenses.view')
    const categoryIds = await getUserLicenseCategoryPermissions(permissions.userId)

    const licenses = await prisma.license.findMany({
      where: {
        categoryId: { in: categoryIds },
      },
      include: {
        category: true,
        product: true,
        assignedEmployees: {
          include: {
            employee: {
              include: {
                office: true,
              },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    })

    const assigned = licenses.reduce((total, license) => total + license.assignedEmployees.length, 0)
    const unassigned = licenses.filter((license) => license.assignedEmployees.length === 0 && !isLicenseExpired(license)).length
    const expiredAssigned = licenses.filter((license) => isLicenseExpired(license) && license.assignedEmployees.length > 0)
    const renewalNeeded = licenses.filter((license) => license.status === 'RENEWAL_NEEDED')
    const formerEmployeeAssignments = licenses.flatMap((license) =>
      license.assignedEmployees.flatMap((assignment) => {
        if (!assignment.employee.endDate) {
          return []
        }

        return [{
          licenseId: license.id,
          assignmentId: assignment.id,
          product: license.product?.name || license.name,
          category: license.category.name,
          status: license.status,
          expires: license.expirationDate?.toISOString() || null,
          employeeId: assignment.employee.id,
          employeeName: assignment.employee.name,
          employeeOffice: assignment.employee.office.name,
          employeeEndDate: assignment.employee.endDate.toISOString(),
        }]
      }),
    )

    return NextResponse.json({
      totalLicenses: licenses.length,
      totalSeats: licenses.length,
      assigned,
      unassigned,
      expiredAssigned: expiredAssigned.length,
      assignedToFormerEmployees: formerEmployeeAssignments.length,
      renewalNeeded: renewalNeeded.length,
      reclaimSuggestions: formerEmployeeAssignments.slice(0, 100),
    })
  } catch (error) {
    return createErrorResponse(error instanceof Error ? error.message : 'Failed to fetch license utilization', 500)
  }
}
