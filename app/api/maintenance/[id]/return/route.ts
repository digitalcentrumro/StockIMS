import { NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'

const returnSchema = z.object({
  resolution: z.string().optional().nullable(),
  cost: z.number().optional().nullable(),
  currency: z.string().optional().nullable(),
  nextLifecycleStage: z.string().default('READY'),
})

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params

  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const data = returnSchema.parse(await req.json())
    const record = await prisma.maintenanceRecord.findUnique({
      where: { id: params.id },
      include: { equipment: { include: { equipmentType: true } } },
    })
    if (!record) return NextResponse.json({ error: 'Maintenance record not found' }, { status: 404 })
    requireOfficeAccess(permissions, record.equipment.officeId)
    if (record.status === 'DELETED') {
      return NextResponse.json({ error: 'Deleted maintenance reports cannot be returned' }, { status: 409 })
    }

    const matchingRepairHistory = await prisma.equipmentStatusHistory.findFirst({
      where: {
        equipmentId: record.equipmentId,
        toStatus: 'IN_REPAIR',
        reason: { contains: record.id },
      },
      orderBy: { changedAt: 'desc' },
    })
    const latestRepairHistory = matchingRepairHistory || await prisma.equipmentStatusHistory.findFirst({
      where: {
        equipmentId: record.equipmentId,
        toStatus: 'IN_REPAIR',
      },
      orderBy: { changedAt: 'desc' },
    })
    const nextStatus =
      latestRepairHistory?.fromStatus && latestRepairHistory.fromStatus !== 'IN_REPAIR'
        ? latestRepairHistory.fromStatus
        : 'IN_STOCK'

    const updated = await prisma.$transaction(async (tx) => {
      const maintenance = await tx.maintenanceRecord.update({
        where: { id: params.id },
        data: {
          status: 'RETURNED',
          returnedAt: new Date(),
          resolution: data.resolution || null,
          cost: data.cost ?? null,
          currency: data.currency || record.currency,
        },
      })

      await tx.equipment.update({
        where: { id: record.equipmentId },
        data: { status: nextStatus, lifecycleStage: data.nextLifecycleStage },
      })

      if (record.equipment.status !== nextStatus) {
        await tx.equipmentStatusHistory.create({
          data: {
            equipmentId: record.equipmentId,
            fromStatus: record.equipment.status,
            toStatus: nextStatus,
            reason: data.resolution
              ? `Returned from repair: ${data.resolution}`
              : 'Returned from repair',
            changedBy: permissions.userId,
          },
        })
      }

      return maintenance
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Equipment',
      entityId: record.equipmentId,
      details: {
        equipmentId: record.equipmentId,
        equipmentTypeName: record.equipment.equipmentType.name,
        serialNumber: record.equipment.serialNumber,
        oldStatus: record.equipment.status,
        newStatus: nextStatus,
        statusReason: data.resolution ? `Returned from repair: ${data.resolution}` : 'Returned from repair',
        maintenanceAction: 'RETURN_FROM_REPAIR',
        maintenanceRecordId: record.id,
        resolution: data.resolution || null,
        nextLifecycleStage: data.nextLifecycleStage,
      },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'MaintenanceRecord',
      entityId: record.id,
      details: {
        maintenanceRecordId: record.id,
        equipmentId: record.equipmentId,
        maintenanceAction: 'RETURN_FROM_REPAIR',
        resolution: data.resolution || null,
        cost: data.cost ?? null,
        currency: data.currency || record.currency,
        nextStatus,
      },
    })

    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to return equipment' }, { status: 500 })
  }
}

