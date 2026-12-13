import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const [permissions, assignment] = await Promise.all([
      requirePermissionKey('equipment.recover'),
      prisma.equipmentAssignment.findUnique({
        where: { id: params.id },
        include: {
          employee: {
            include: {
              office: true,
            },
          },
          equipment: {
            include: {
              equipmentType: true,
            },
          },
        },
      }),
    ])

    if (!assignment) {
      return NextResponse.json({ error: 'Assignment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, assignment.employee.officeId)
    requireOfficeAccess(permissions, assignment.equipment.officeId)

    await prisma.$transaction([
      prisma.equipment.update({
        where: { id: assignment.equipmentId },
        data: { status: 'IN_STOCK' },
      }),
      prisma.equipmentAssignment.delete({
        where: { id: params.id },
      }),
    ])

    await createAuditLog({
      userId: permissions.userId,
      action: 'UNASSIGN',
      entity: 'Assignment',
      entityId: params.id,
      details: {
        equipmentId: assignment.equipmentId,
        equipmentTypeName: assignment.equipment.equipmentType.name,
        serialNumber: assignment.equipment.serialNumber || null,
        employeeId: assignment.employeeId,
        employeeName: assignment.employee.name,
        officeId: assignment.employee.officeId,
        officeName: assignment.employee.office.name,
        purchaseTicket: assignment.purchaseTicket,
        requestTicket: assignment.requestTicket,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to delete assignment' },
      { status: 400 }
    )
  }
}
