import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAuditLog } from '@/lib/audit'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { getRequestedAssetTagSequence } from '@/lib/asset-tag-format'
import { retireAssetTag, updateAssetTagSequence } from '@/lib/asset-tags'

const updateAccessorySchema = z.object({
  action: z.literal('update'),
  name: z.string().min(1),
  category: z.string().optional().nullable(),
  categoryId: z.string().optional().nullable(),
  officeId: z.string().min(1),
  assetTag: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
})

const recoverAccessorySchema = z.object({
  action: z.literal('recover'),
  requestTicket: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
})

const transferAccessorySchema = z.object({
  action: z.literal('transfer'),
  employeeId: z.string().min(1),
  notes: z.string().optional().nullable(),
})

const accessoryActionSchema = z.discriminatedUnion('action', [
  updateAccessorySchema,
  recoverAccessorySchema,
  transferAccessorySchema,
])

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('accessories.manage')

    const accessory = await prisma.inventoryAccessory.findUnique({
      where: { id: params.id },
      include: {
        accessoryCategory: true,
        office: true,
        assignments: {
          include: {
            employee: {
              select: {
                id: true,
                name: true,
                jobTitle: true,
                office: { select: { name: true } },
              },
            },
          },
          orderBy: { assignedAt: 'desc' },
        },
      },
    })

    if (!accessory) {
      return NextResponse.json({ error: 'Accessory not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, accessory.officeId)

    const rawAuditLogs = await prisma.auditLog.findMany({
      where: { entity: 'InventoryAccessory', entityId: accessory.id },
      select: {
        id: true,
        action: true,
        details: true,
        createdAt: true,
        user: { select: { name: true, username: true } },
      },
      orderBy: { createdAt: 'desc' },
    })
    const auditLogs = rawAuditLogs.map((entry) => {
      let details: Record<string, unknown> | null = null
      if (entry.details) {
        try {
          const parsed = JSON.parse(entry.details)
          details = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
        } catch {
          details = null
        }
      }
      return { ...entry, details }
    })

    return NextResponse.json({ accessory, auditLogs })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load accessory' },
      { status: 500 }
    )
  }
}

export async function PATCH(
  req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('accessories.manage')
    const payload = accessoryActionSchema.parse(await req.json())

    const accessory = await prisma.inventoryAccessory.findUnique({
      where: { id: params.id },
      include: {
        office: true,
        accessoryCategory: true,
        assignments: {
          where: { returnedAt: null },
          include: { employee: true },
          orderBy: { assignedAt: 'desc' },
          take: 1,
        },
      },
    })

    if (!accessory) {
      return NextResponse.json({ error: 'Accessory not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, accessory.officeId)

    if (payload.action === 'update') {
      requireOfficeAccess(permissions, payload.officeId)
      const category = payload.categoryId
        ? await prisma.accessoryCategory.findUnique({ where: { id: payload.categoryId }, select: { id: true, name: true } })
        : null
      const categoryName = category?.name || payload.category || null
      const assetTagSequence = getRequestedAssetTagSequence(accessory.assetTag || '', payload.assetTag)
      const updateAccessory = (client: any, assetTag?: string) => client.inventoryAccessory.update({
          where: { id: params.id },
          data: {
            name: payload.name,
            category: categoryName,
            categoryId: category?.id || null,
            officeId: payload.officeId,
            ...(assetTag ? { assetTag } : {}),
            serialNumber: payload.serialNumber || null,
          },
          include: {
            office: true,
            accessoryCategory: true,
            assignments: {
              where: { returnedAt: null },
              include: { employee: true },
            },
          },
        })
      const updatedAccessory = assetTagSequence === null
        ? await updateAccessory(prisma)
        : await updateAssetTagSequence({
            entity: 'ACCESSORY',
            entityId: accessory.id,
            currentTag: accessory.assetTag || '',
            sequence: assetTagSequence,
            updateRecord: (client, assetTag) => updateAccessory(client, assetTag),
          })

      await createAuditLog({
        userId: permissions.userId,
        action: 'UPDATE',
        entity: 'InventoryAccessory',
        entityId: params.id,
        details: {
          name: updatedAccessory.name,
          officeId: updatedAccessory.officeId,
          officeName: updatedAccessory.office.name,
          categoryName: updatedAccessory.accessoryCategory?.name || updatedAccessory.category,
          assetTag: updatedAccessory.assetTag,
          oldAssetTag: accessory.assetTag,
          serialNumber: updatedAccessory.serialNumber,
        },
      })

      return NextResponse.json({ accessory: updatedAccessory })
    }

    if (payload.action === 'recover') {
      const currentAssignment = accessory.assignments[0]
      if (!currentAssignment) {
        return NextResponse.json({ error: 'Accessory is not assigned' }, { status: 400 })
      }

      requireOfficeAccess(permissions, currentAssignment.employee.officeId)

      const recoveredAccessory = await prisma.$transaction(async (tx) => {
        await tx.accessoryAssignment.update({
          where: { id: currentAssignment.id },
          data: {
            returnedAt: new Date(),
            requestTicket: payload.requestTicket || currentAssignment.requestTicket,
            notes: payload.notes || currentAssignment.notes,
          },
        })

        return tx.inventoryAccessory.update({
          where: { id: params.id },
          data: { status: 'IN_STOCK' },
          include: {
            office: true,
            assignments: {
              where: { returnedAt: null },
              include: { employee: true },
            },
          },
        })
      })

      await createAuditLog({
        userId: permissions.userId,
        action: 'RECOVER',
        entity: 'InventoryAccessory',
        entityId: params.id,
        details: {
          accessoryName: accessory.name,
          name: accessory.name,
          categoryName: accessory.accessoryCategory?.name || accessory.category,
          assetTag: accessory.assetTag,
          serialNumber: accessory.serialNumber,
          employeeId: currentAssignment.employeeId,
          employeeName: currentAssignment.employee.name,
          officeId: recoveredAccessory.officeId,
          officeName: recoveredAccessory.office?.name || accessory.office.name,
          toOfficeName: recoveredAccessory.office?.name || null,
          requestTicket: payload.requestTicket || currentAssignment.requestTicket || null,
          notes: payload.notes || null,
        },
      })

      return NextResponse.json({ accessory: recoveredAccessory })
    }

    const destinationEmployee = await prisma.employee.findUnique({
      where: { id: payload.employeeId },
      select: {
        id: true,
        name: true,
        endDate: true,
        officeId: true,
        office: { select: { id: true, name: true } },
      },
    })

    if (!destinationEmployee) {
      return NextResponse.json({ error: 'Destination employee not found' }, { status: 404 })
    }

    if (destinationEmployee.endDate) {
      return NextResponse.json({ error: 'Destination employee is offboarded' }, { status: 400 })
    }

    const currentAssignment = accessory.assignments[0]
    if (currentAssignment) {
      requireOfficeAccess(permissions, currentAssignment.employee.officeId)
    }
    requireOfficeAccess(permissions, destinationEmployee.officeId)

    const transferredAccessory = await prisma.$transaction(async (tx) => {
      const currentAssignment = accessory.assignments[0]
      if (currentAssignment) {
        await tx.accessoryAssignment.update({
          where: { id: currentAssignment.id },
          data: {
            returnedAt: new Date(),
            notes: payload.notes || currentAssignment.notes,
          },
        })
      }

      await tx.accessoryAssignment.create({
        data: {
          accessoryId: params.id,
          employeeId: payload.employeeId,
          notes: payload.notes || null,
        },
      })

      return tx.inventoryAccessory.update({
        where: { id: params.id },
        data: { status: 'ASSIGNED' },
        include: {
          office: true,
          assignments: {
            where: { returnedAt: null },
            include: { employee: true },
          },
        },
      })
    })

    await createAuditLog({
      userId: permissions.userId,
      action: currentAssignment ? 'TRANSFER' : 'ASSIGN',
      entity: 'InventoryAccessory',
      entityId: params.id,
      details: {
        accessoryName: accessory.name,
        name: accessory.name,
        categoryName: accessory.accessoryCategory?.name || accessory.category,
        assetTag: accessory.assetTag,
        serialNumber: accessory.serialNumber,
        fromEmployeeId: accessory.assignments[0]?.employeeId || null,
        fromEmployeeName: accessory.assignments[0]?.employee?.name || null,
        toEmployeeId: destinationEmployee.id,
        toEmployeeName: destinationEmployee.name,
        employeeId: destinationEmployee.id,
        employeeName: destinationEmployee.name,
        officeId: accessory.officeId,
        officeName: accessory.office.name,
        employeeOfficeId: destinationEmployee.officeId,
        employeeOfficeName: destinationEmployee.office.name,
        notes: payload.notes || null,
      },
    })

    return NextResponse.json({ accessory: transferredAccessory })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update accessory' },
      { status: 500 }
    )
  }
}

export async function DELETE(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('accessories.manage')
    const accessory = await prisma.inventoryAccessory.findUnique({
      where: { id: params.id },
      include: {
        office: { select: { id: true, name: true } },
        accessoryCategory: { select: { name: true } },
        assignments: { where: { returnedAt: null }, select: { id: true } },
      },
    })

    if (!accessory) return NextResponse.json({ error: 'Accessory not found' }, { status: 404 })
    requireOfficeAccess(permissions, accessory.officeId)
    if (accessory.assignments.length > 0) {
      return NextResponse.json({ error: 'Recover this accessory from the employee before deleting it.' }, { status: 409 })
    }

    await prisma.$transaction(async (tx) => {
      await tx.inventoryAccessory.delete({ where: { id: params.id } })
      await retireAssetTag('ACCESSORY', params.id, tx)
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'InventoryAccessory',
      entityId: params.id,
      details: {
        accessoryName: accessory.name,
        categoryName: accessory.accessoryCategory?.name || accessory.category,
        officeId: accessory.officeId,
        officeName: accessory.office.name,
        assetTag: accessory.assetTag,
        serialNumber: accessory.serialNumber,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to delete accessory' }, { status: 500 })
  }
}
