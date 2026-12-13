import { NextResponse } from 'next/server'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'

const REPAIR_STATUS = 'IN_REPAIR'

const maintenanceSchema = z.object({
  equipmentId: z.string(),
  issue: z.string().min(1),
  provider: z.string().optional().nullable(),
  rmaTicket: z.string().optional().nullable(),
  dateSent: z.string().optional().nullable(),
  expectedReturn: z.string().optional().nullable(),
  currency: z.string().optional().nullable(),
})

export async function GET(req: Request) {
  const permissions = await requirePermissionKey('equipment.manage')
  const url = new URL(req.url)
  const equipmentId = url.searchParams.get('equipmentId')
  const officeScope = officeScopeWhere(permissions)
  const records = await prisma.maintenanceRecord.findMany({
    where: {
      ...(equipmentId ? { equipmentId } : {}),
      ...(officeScope ? { equipment: { officeId: officeScope } } : {}),
    },
    include: {
      attachments: { orderBy: { createdAt: 'desc' } },
      equipment: { include: { equipmentType: true, office: true } },
    },
    orderBy: { createdAt: 'desc' },
  })
  return NextResponse.json({ records })
}

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const data = maintenanceSchema.parse(await req.json())
    const equipment = await prisma.equipment.findUnique({ where: { id: data.equipmentId }, include: { equipmentType: true } })
    if (!equipment) return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    requireOfficeAccess(permissions, equipment.officeId)

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.maintenanceRecord.create({
        data: {
          equipmentId: data.equipmentId,
          issue: data.issue,
          provider: data.provider || null,
          rmaTicket: data.rmaTicket || null,
          dateSent: data.dateSent ? new Date(data.dateSent) : new Date(),
          expectedReturn: data.expectedReturn ? new Date(data.expectedReturn) : null,
          currency: data.currency || null,
          createdBy: permissions.userId,
        },
      })

      await tx.equipment.update({
        where: { id: data.equipmentId },
        data: { status: REPAIR_STATUS, lifecycleStage: 'IN_REPAIR' },
      })

      if (equipment.status !== REPAIR_STATUS) {
        await tx.equipmentStatusHistory.create({
          data: {
            equipmentId: data.equipmentId,
            fromStatus: equipment.status,
            toStatus: REPAIR_STATUS,
            reason: `Maintenance ${created.id}: ${data.issue}`,
            changedBy: permissions.userId,
          },
        })
      }

      return created
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Equipment',
      entityId: data.equipmentId,
      details: {
        equipmentId: data.equipmentId,
        equipmentTypeName: equipment.equipmentType.name,
        serialNumber: equipment.serialNumber,
        oldStatus: equipment.status,
        newStatus: REPAIR_STATUS,
        statusReason: `Sent to repair: ${data.issue}`,
        maintenanceAction: 'SEND_TO_REPAIR',
        maintenanceRecordId: record.id,
        issue: data.issue,
        provider: data.provider || null,
        rmaTicket: data.rmaTicket || null,
      },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'MaintenanceRecord',
      entityId: record.id,
      details: {
        maintenanceRecordId: record.id,
        equipmentId: data.equipmentId,
        maintenanceAction: 'SEND_TO_REPAIR',
        issue: record.issue,
        provider: record.provider,
        rmaTicket: record.rmaTicket,
        dateSent: record.dateSent,
        expectedReturn: record.expectedReturn,
      },
    })

    return NextResponse.json(record, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to create maintenance record' }, { status: 500 })
  }
}

