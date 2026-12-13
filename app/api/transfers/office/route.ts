import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createAssetAlertNotifications, createNotificationsForAllUsers } from '@/lib/notifications'
import { z } from 'zod'

const createOfficeTransferSchema = z.object({
  equipmentId: z.string(),
  fromOfficeId: z.string(),
  toOfficeId: z.string(),
  notes: z.string().optional().nullable(),
  relatedJiraTicket: z.string().optional().nullable(),
})

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.transfer')
    const body = await req.json()
    const data = createOfficeTransferSchema.parse(body)

    requireOfficeAccess(permissions, data.fromOfficeId)
    requireOfficeAccess(permissions, data.toOfficeId)

    if (data.fromOfficeId === data.toOfficeId) {
      return NextResponse.json(
        { error: 'Source and destination offices must be different' },
        { status: 400 }
      )
    }

    // Get equipment to verify it exists in the source office inventory
    const equipment = await prisma.equipment.findUnique({
      where: { id: data.equipmentId },
      include: {
        equipmentType: {
          include: {
            equipmentCategory: true,
          },
        },
        officeAssignment: true,
        office: true,
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    // Office inventory transfer is allowed for equipment physically held by the source office,
    // even if older records do not yet have an OfficeEquipmentAssignment row.
    if (equipment.officeId !== data.fromOfficeId) {
      return NextResponse.json(
        { error: 'Equipment is not in the source office inventory' },
        { status: 400 }
      )
    }

    if (equipment.status !== 'IN_STOCK' && equipment.status !== 'RETIRED') {
      return NextResponse.json(
        { error: 'Only in-stock or retired equipment can be transferred between offices' },
        { status: 400 }
      )
    }

    // Get office names for audit log
    const [fromOffice, toOffice] = await Promise.all([
      prisma.office.findUnique({ where: { id: data.fromOfficeId }, select: { name: true } }),
      prisma.office.findUnique({ where: { id: data.toOfficeId }, select: { name: true } }),
    ])

    if (!fromOffice || !toOffice) {
      return NextResponse.json({ error: 'Office not found' }, { status: 404 })
    }

    const transferDate = new Date()
    const previousAssignmentNotes = equipment.officeAssignment?.notes || null
    const previousAssignmentTicket = equipment.officeAssignment?.requestTicket || null

    const updatedAssignment = await prisma.$transaction(async (tx) => {
      const assignment = await tx.officeEquipmentAssignment.upsert({
        where: { equipmentId: data.equipmentId },
        update: {
          officeId: data.toOfficeId,
          assignedDate: transferDate,
          assignedBy: permissions.userId,
          notes: data.notes || previousAssignmentNotes,
          requestTicket: data.relatedJiraTicket || previousAssignmentTicket,
        },
        create: {
          equipmentId: data.equipmentId,
          officeId: data.toOfficeId,
          assignedDate: transferDate,
          assignedBy: permissions.userId,
          notes: data.notes || null,
          requestTicket: data.relatedJiraTicket || null,
        },
        include: {
          equipment: {
            include: {
              equipmentType: true,
            },
          },
          office: true,
        },
      })

      await tx.equipment.update({
        where: { id: data.equipmentId },
        data: {
          officeId: data.toOfficeId,
        },
      })

      return assignment
    })

    // Create audit log
    await createAuditLog({
      userId: permissions.userId,
      action: 'TRANSFER',
      entity: 'OfficeEquipmentAssignment',
      entityId: updatedAssignment.id,
      details: {
        equipmentId: data.equipmentId,
        equipmentTypeName: updatedAssignment.equipment.equipmentType.name,
        serialNumber: updatedAssignment.equipment.serialNumber || null,
        fromOfficeId: data.fromOfficeId,
        fromOfficeName: fromOffice.name,
        toOfficeId: data.toOfficeId,
        toOfficeName: toOffice.name,
        relatedJiraTicket: data.relatedJiraTicket,
      },
    })

    // Create notification for all users about office-to-office transfer
    // Get user name for notification
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'
    
    await Promise.all([
      createNotificationsForAllUsers({
        type: 'OFFICE_EQUIPMENT_TRANSFERRED',
        title: `Equipment Transferred from ${fromOffice.name} Office to ${toOffice.name} Office by ${userName}`,
        message: `${updatedAssignment.equipment.equipmentType.name} transferred from ${fromOffice.name} Office to ${toOffice.name} Office by ${userName}`,
        entity: 'OfficeEquipmentAssignment',
        entityId: updatedAssignment.id,
        officeId: data.toOfficeId,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          equipmentId: data.equipmentId,
          fromOfficeId: data.fromOfficeId,
          toOfficeId: data.toOfficeId,
        },
      }),
      createAssetAlertNotifications({
        entity: 'Equipment',
        entityId: data.equipmentId,
        label: updatedAssignment.equipment.equipmentType.name,
        officeId: data.toOfficeId,
        event: 'transfers',
        type: 'ASSET_TRANSFERRED',
        title: `Asset transferred: ${updatedAssignment.equipment.equipmentType.name}`,
        message: `${updatedAssignment.equipment.equipmentType.name} transferred from ${fromOffice.name} Office to ${toOffice.name} Office by ${userName}`,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          officeAssignmentId: updatedAssignment.id,
          fromOfficeId: data.fromOfficeId,
          toOfficeId: data.toOfficeId,
        },
      }),
    ])

    return NextResponse.json(updatedAssignment, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to create office transfer' },
      { status: 400 }
    )
  }
}
