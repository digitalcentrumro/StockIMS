import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'

const maintenanceUpdateSchema = z.object({
  issue: z.string().trim().min(1).optional(),
  provider: z.string().trim().nullable().optional(),
  rmaTicket: z.string().trim().nullable().optional(),
  dateSent: z.string().nullable().optional(),
  expectedReturn: z.string().nullable().optional(),
  resolution: z.string().trim().nullable().optional(),
  cost: z.number().nonnegative().nullable().optional(),
  currency: z.string().trim().nullable().optional(),
})

function parseDate(value: string | null | undefined, label: string) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error(`${label} is invalid`)
  return date
}

async function getAccessibleRecord(id: string) {
  const permissions = await requirePermissionKey('equipment.manage')
  const record = await prisma.maintenanceRecord.findUnique({
    where: { id },
    include: { equipment: { include: { equipmentType: true } } },
  })
  if (!record) return { permissions, record: null }
  requireOfficeAccess(permissions, record.equipment.officeId)
  return { permissions, record }
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const { permissions, record } = await getAccessibleRecord(params.id)
    if (!record) return NextResponse.json({ error: 'Maintenance record not found' }, { status: 404 })
    if (record.status === 'DELETED') return NextResponse.json({ error: 'Deleted maintenance reports cannot be edited' }, { status: 409 })

    const data = maintenanceUpdateSchema.parse(await req.json())
    const nextValues = {
      ...(data.issue !== undefined ? { issue: data.issue } : {}),
      ...(data.provider !== undefined ? { provider: data.provider || null } : {}),
      ...(data.rmaTicket !== undefined ? { rmaTicket: data.rmaTicket || null } : {}),
      ...(data.dateSent !== undefined ? { dateSent: parseDate(data.dateSent, 'Date sent') || record.dateSent } : {}),
      ...(data.expectedReturn !== undefined ? { expectedReturn: parseDate(data.expectedReturn, 'Expected return') } : {}),
      ...(data.resolution !== undefined ? { resolution: data.resolution || null } : {}),
      ...(data.cost !== undefined ? { cost: data.cost } : {}),
      ...(data.currency !== undefined ? { currency: data.currency || null } : {}),
    }
    const updated = await prisma.maintenanceRecord.update({ where: { id: record.id }, data: nextValues })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'MaintenanceRecord',
      entityId: record.id,
      details: {
        maintenanceRecordId: record.id,
        equipmentId: record.equipmentId,
        maintenanceAction: 'EDIT',
        changedFields: Object.keys(nextValues),
        previous: {
          issue: record.issue,
          provider: record.provider,
          rmaTicket: record.rmaTicket,
          dateSent: record.dateSent,
          expectedReturn: record.expectedReturn,
          resolution: record.resolution,
          cost: record.cost,
          currency: record.currency,
        },
        current: {
          issue: updated.issue,
          provider: updated.provider,
          rmaTicket: updated.rmaTicket,
          dateSent: updated.dateSent,
          expectedReturn: updated.expectedReturn,
          resolution: updated.resolution,
          cost: updated.cost,
          currency: updated.currency,
        },
      },
    })

    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to update maintenance record' }, { status: 500 })
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const { permissions, record } = await getAccessibleRecord(params.id)
    if (!record) return NextResponse.json({ error: 'Maintenance record not found' }, { status: 404 })
    if (record.status === 'DELETED') return NextResponse.json({ error: 'Maintenance report is already deleted' }, { status: 409 })

    const matchingRepairHistory = await prisma.equipmentStatusHistory.findFirst({
      where: { equipmentId: record.equipmentId, toStatus: 'IN_REPAIR', reason: { contains: record.id } },
      orderBy: { changedAt: 'desc' },
    })
    const previousStatus = matchingRepairHistory?.fromStatus && matchingRepairHistory.fromStatus !== 'IN_REPAIR'
      ? matchingRepairHistory.fromStatus
      : 'IN_STOCK'

    const deleted = await prisma.$transaction(async (tx) => {
      const deletedRecord = await tx.maintenanceRecord.update({
        where: { id: record.id },
        data: { status: 'DELETED', deletedAt: new Date(), deletedBy: permissions.userId },
      })

      if (record.status === 'OPEN' && record.equipment.status === 'IN_REPAIR') {
        await tx.equipment.update({
          where: { id: record.equipmentId },
          data: { status: previousStatus, lifecycleStage: 'READY' },
        })
        await tx.equipmentStatusHistory.create({
          data: {
            equipmentId: record.equipmentId,
            fromStatus: 'IN_REPAIR',
            toStatus: previousStatus,
            reason: `Maintenance report deleted: ${record.id}`,
            changedBy: permissions.userId,
          },
        })
      }

      return deletedRecord
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'MaintenanceRecord',
      entityId: record.id,
      details: {
        maintenanceRecordId: record.id,
        equipmentId: record.equipmentId,
        maintenanceAction: 'DELETE',
        issue: record.issue,
        provider: record.provider,
        rmaTicket: record.rmaTicket,
        statusBeforeDelete: record.status,
        restoredEquipmentStatus: record.status === 'OPEN' ? previousStatus : null,
      },
    })

    return NextResponse.json(deleted)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to delete maintenance record' }, { status: 500 })
  }
}
