import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'
import { z } from 'zod'
import { createAuditLog } from '@/lib/audit'

const bulkTrackSchema = z.object({
  employeeIds: z.array(z.string()).min(1, 'At least one employee ID is required'),
})

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('employees.track')
    const body = await req.json()
    const { employeeIds } = bulkTrackSchema.parse(body)

    // Verify all employees exist
    const employees = await prisma.employee.findMany({
      where: { id: { in: employeeIds } },
      select: { id: true, name: true, officeId: true },
    })

    const existingIds = new Set(employees.map(e => e.id))
    const invalidIds = employeeIds.filter(id => !existingIds.has(id))

    if (invalidIds.length > 0) {
      return NextResponse.json(
        { error: `Invalid employee IDs: ${invalidIds.join(', ')}` },
        { status: 400 }
      )
    }

    employees.forEach((employee) => requireOfficeAccess(permissions, employee.officeId))

    // Create tracking records (ignore duplicates)
    const results = await Promise.allSettled(
      employeeIds.map(employeeId =>
        prisma.employeeTracking.create({
          data: {
            userId: permissions.userId,
            employeeId,
          },
        }).catch(error => {
          // Ignore unique constraint violations (already tracking)
          if (error.code === 'P2002') {
            return null
          }
          throw error
        })
      )
    )

    const successful = results.filter(r => r.status === 'fulfilled' && r.value !== null).length
    const alreadyTracking = results.filter(r => r.status === 'fulfilled' && r.value === null).length
    const failed = results.filter(r => r.status === 'rejected').length
    await createAuditLog({
      userId: permissions.userId,
      action: 'TRACK',
      entity: 'Employee',
      details: { summary: `Bulk tracking updated ${successful} employee${successful === 1 ? '' : 's'}`, requested: employeeIds.length, tracked: successful, alreadyTracking, failed, employees: employees.map((employee) => ({ id: employee.id, name: employee.name })) },
    })

    return NextResponse.json({
      success: true,
      tracked: successful,
      alreadyTracking,
      failed,
      total: employeeIds.length,
    })
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return createErrorResponse({ error: 'Validation error', errors: error.errors }, 400)
    }
    console.error('Error bulk tracking employees:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 500
    return createErrorResponse(error, status)
  }
}
