import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'

const bulkOperationSchema = z.object({
  equipmentIds: z.array(z.string()).min(1),
  operation: z.enum(['transfer', 'assign', 'status_change']),
  // For transfer
  toEmployeeId: z.string().optional(),
  // For assign
  employeeId: z.string().optional(),
  // For status change
  status: z.enum(['IN_STOCK', 'ASSIGNED', 'TRANSFERRED', 'RETIRED']).optional(),
  statusReason: z.string().optional().nullable(),
  // Common
  notes: z.string().optional().nullable(),
})

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const data = bulkOperationSchema.parse(body)
    const requiredPermission = data.operation === 'transfer'
      ? 'equipment.transfer'
      : data.operation === 'assign'
        ? 'equipment.assign'
        : 'equipment.manage'
    const permissions = await requirePermissionKey(requiredPermission)

    if (data.equipmentIds.length === 0) {
      return NextResponse.json({ error: 'No equipment selected' }, { status: 400 })
    }

    // Fetch all equipment to check permissions
    const equipment = await prisma.equipment.findMany({
      where: { id: { in: data.equipmentIds } },
      include: {
        office: true,
        assignments: {
          include: {
            employee: true,
          },
        },
      },
    })

    if (equipment.length === 0) {
      return NextResponse.json({ error: 'No equipment found' }, { status: 404 })
    }

    // Check permissions for all equipment
    for (const eq of equipment) {
      try {
        requireOfficeAccess(permissions, eq.officeId)
      } catch {
        return NextResponse.json(
          { error: `Forbidden: No permission for equipment in ${eq.office.name}` },
          { status: 403 }
        )
      }
    }

    const results: Array<{ equipmentId: string; success: boolean; error?: string }> = []

    // Perform bulk operation in transaction
    await prisma.$transaction(async (tx) => {
      for (const eq of equipment) {
        try {
          if (data.operation === 'transfer') {
            if (!data.toEmployeeId) {
              results.push({ equipmentId: eq.id, success: false, error: 'toEmployeeId required for transfer' })
              continue
            }

            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Bulk operation items are processed sequentially inside one transaction so result order and DB mutations stay deterministic.
            const toEmployee = await tx.employee.findUnique({
              where: { id: data.toEmployeeId },
            })

            if (!toEmployee) {
              results.push({ equipmentId: eq.id, success: false, error: 'Destination employee not found' })
              continue
            }

            requireOfficeAccess(permissions, toEmployee.officeId)

            // Get current assignment
            let currentAssignment = null
            for (const assignment of eq.assignments) {
              if (assignment.employeeId) {
                currentAssignment = assignment
                break
              }
            }
            if (!currentAssignment) {
              results.push({ equipmentId: eq.id, success: false, error: 'Equipment not assigned' })
              continue
            }

            requireOfficeAccess(permissions, currentAssignment.employee.officeId)

            // Create transfer
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Transfer creation must precede assignment and status updates for this item.
            await tx.equipmentTransfer.create({
              data: {
                equipmentId: eq.id,
                fromEmployeeId: currentAssignment.employeeId,
                toEmployeeId: data.toEmployeeId,
                notes: data.notes || null,
              },
            })

            // Update assignment
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Assignment update depends on the transfer row created above.
            await tx.equipmentAssignment.update({
              where: { id: currentAssignment.id },
              data: {
                employeeId: data.toEmployeeId,
                assignedDate: new Date(),
                assignedBy: permissions.userId,
              },
            })

            // Update status and create status history
            const oldStatus = eq.status
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Status update is part of the ordered transfer mutation for this item.
            await tx.equipment.update({
              where: { id: eq.id },
              data: { status: 'TRANSFERRED' },
            })

            if (oldStatus !== 'TRANSFERRED') {
              // react-doctor-disable-next-line react-doctor/async-await-in-loop -- History must reflect the status update for this item.
              await tx.equipmentStatusHistory.create({
                data: {
                  equipmentId: eq.id,
                  fromStatus: oldStatus,
                  toStatus: 'TRANSFERRED',
                  reason: `Bulk transfer to ${toEmployee.name}`,
                  changedBy: permissions.userId,
                },
              })
            }

            results.push({ equipmentId: eq.id, success: true })

          } else if (data.operation === 'assign') {
            if (!data.employeeId) {
              results.push({ equipmentId: eq.id, success: false, error: 'employeeId required for assignment' })
              continue
            }

            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Bulk operation items are processed sequentially inside one transaction so result order and DB mutations stay deterministic.
            const employee = await tx.employee.findUnique({
              where: { id: data.employeeId },
            })

            if (!employee) {
              results.push({ equipmentId: eq.id, success: false, error: 'Employee not found' })
              continue
            }

            requireOfficeAccess(permissions, employee.officeId)

            // Delete existing assignments
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Existing assignments must be removed before the replacement assignment is created.
            await tx.equipmentAssignment.deleteMany({
              where: { equipmentId: eq.id },
            })

            // Create new assignment
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Replacement assignment depends on deleting prior assignments for this equipment.
            await tx.equipmentAssignment.create({
              data: {
                equipmentId: eq.id,
                employeeId: data.employeeId,
                notes: data.notes || null,
                assignedBy: permissions.userId,
              },
            })

            // Update status and create status history
            const oldStatus = eq.status
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Status update is part of the ordered assignment mutation for this item.
            await tx.equipment.update({
              where: { id: eq.id },
              data: { status: 'ASSIGNED' },
            })

            if (oldStatus !== 'ASSIGNED') {
              // react-doctor-disable-next-line react-doctor/async-await-in-loop -- History must reflect the status update for this item.
              await tx.equipmentStatusHistory.create({
                data: {
                  equipmentId: eq.id,
                  fromStatus: oldStatus,
                  toStatus: 'ASSIGNED',
                  reason: `Bulk assignment to ${employee.name}`,
                  changedBy: permissions.userId,
                },
              })
            }

            results.push({ equipmentId: eq.id, success: true })

          } else if (data.operation === 'status_change') {
            if (!data.status) {
              results.push({ equipmentId: eq.id, success: false, error: 'status required for status change' })
              continue
            }

            const oldStatus = eq.status
            if (oldStatus === data.status) {
              results.push({ equipmentId: eq.id, success: true })
              continue
            }

            // react-doctor-disable-next-line react-doctor/async-parallel -- Bulk status changes must update status, then history, then audit in order.
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Status change, history, and audit are intentionally ordered per item.
            await tx.equipment.update({
              where: { id: eq.id },
              data: { status: data.status },
            })

            // Create status history
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- History must be created after the status update succeeds.
            await tx.equipmentStatusHistory.create({
              data: {
                equipmentId: eq.id,
                fromStatus: oldStatus,
                toStatus: data.status,
                reason: data.statusReason || `Bulk status change`,
                changedBy: permissions.userId,
              },
            })

            results.push({ equipmentId: eq.id, success: true })
          }
        } catch (error: any) {
          console.error(`Error processing equipment ${eq.id}:`, error)
          results.push({ equipmentId: eq.id, success: false, error: error.message || 'Unknown error' })
        }
      }
    })

    const resultSummary = results.reduce<{ successCount: number; failureCount: number; successfulEquipmentIds: string[] }>((summary, result) => {
      if (result.success) {
        summary.successCount += 1
        summary.successfulEquipmentIds.push(result.equipmentId)
      } else {
        summary.failureCount += 1
      }
      return summary
    }, { successCount: 0, failureCount: 0, successfulEquipmentIds: [] })
    const { successCount, failureCount, successfulEquipmentIds } = resultSummary
    if (successfulEquipmentIds.length > 0) {
      const auditAction = data.operation === 'transfer' ? 'TRANSFER' : data.operation === 'assign' ? 'ASSIGN' : 'UPDATE'
      const summary = data.operation === 'transfer'
        ? `Transferred ${successfulEquipmentIds.length} equipment units in one bulk operation`
        : data.operation === 'assign'
          ? `Assigned ${successfulEquipmentIds.length} equipment units in one bulk operation`
          : `Updated the status of ${successfulEquipmentIds.length} equipment units to ${data.status}`
      await createAuditLog({
        userId: permissions.userId,
        action: auditAction,
        entity: 'Equipment',
        entityId: successfulEquipmentIds[0],
        details: {
          summary,
          equipmentIds: successfulEquipmentIds,
          quantity: successfulEquipmentIds.length,
          operation: data.operation,
          toEmployeeId: data.toEmployeeId || null,
          employeeId: data.employeeId || null,
          status: data.status || null,
          statusReason: data.statusReason || null,
          bulkOperation: true,
        },
      })
    }

    return NextResponse.json({
      success: true,
      results,
      summary: {
        total: results.length,
        success: successCount,
        failed: failureCount,
      },
    })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    console.error('Error performing bulk operation:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to perform bulk operation' },
      { status: 500 }
    )
  }
}
