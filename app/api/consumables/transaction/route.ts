import { NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createOfficeInventoryChangeNotifications, getActorName } from '@/lib/notifications'
import { z } from 'zod'
import { formatConsumableQuantity } from '@/lib/consumable-units'

const transactionSchema = z.object({
  consumableId: z.string(),
  action: z.enum(['ADD', 'CONSUME', 'ADJUST']),
  quantity: z.number().int(),
  notes: z.string().optional().nullable(),
}).superRefine((data, context) => {
  if (data.action === 'ADJUST' ? data.quantity < 0 : data.quantity <= 0) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['quantity'],
      message: data.action === 'ADJUST' ? 'Adjusted stock cannot be negative.' : 'Quantity must be greater than zero.',
    })
  }
})

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('consumables.manage')
    const data = transactionSchema.parse(await req.json())
    const consumable = await prisma.inventoryConsumable.findUnique({ where: { id: data.consumableId } })
    if (!consumable) {
      return NextResponse.json({ error: 'Consumable not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, consumable.officeId)

    const { updated, oldQuantity } = await prisma.$transaction(async (tx) => {
      let next
      let previousQuantity
      if (data.action === 'ADD') {
        next = await tx.inventoryConsumable.update({
          where: { id: data.consumableId },
          data: { quantity: { increment: data.quantity } },
          include: { office: true },
        })
        previousQuantity = next.quantity - data.quantity
      } else if (data.action === 'CONSUME') {
        const changed = await tx.inventoryConsumable.updateMany({
          where: { id: data.consumableId, quantity: { gte: data.quantity } },
          data: { quantity: { decrement: data.quantity } },
        })
        if (changed.count !== 1) throw new Error('Stock cannot go below zero.')
        next = await tx.inventoryConsumable.findUniqueOrThrow({
          where: { id: data.consumableId },
          include: { office: true },
        })
        previousQuantity = next.quantity + data.quantity
      } else {
        const previous = await tx.inventoryConsumable.findUniqueOrThrow({ where: { id: data.consumableId } })
        next = await tx.inventoryConsumable.update({
          where: { id: data.consumableId },
          data: { quantity: data.quantity },
          include: { office: true },
        })
        previousQuantity = previous.quantity
      }

      await tx.consumableTransaction.create({
        data: {
          consumableId: data.consumableId,
          action: data.action,
          quantity: data.quantity,
          notes: data.notes || null,
          createdBy: permissions.userId,
        },
      })
      return { updated: next, oldQuantity: previousQuantity }
    })
    const nextQuantity = updated.quantity

    const actorNamePromise = getActorName(permissions.userId).then((name) => name || 'Unknown User')
    await Promise.all([
      createAuditLog({
        userId: permissions.userId,
        action: data.action,
        entity: 'InventoryConsumable',
        entityId: updated.id,
        details: {
          name: updated.name,
          officeId: updated.officeId,
          officeName: updated.office.name,
          assetTag: updated.assetTag,
          unit: updated.unit,
          oldQuantity,
          quantity: data.quantity,
          nextQuantity,
        },
      }),
      actorNamePromise.then((actorName) => createOfficeInventoryChangeNotifications({
        officeId: updated.officeId,
        entity: 'InventoryConsumable',
        entityId: updated.id,
        title: 'Consumable stock changed',
        message: `${data.action === 'ADD' ? 'Added' : data.action === 'CONSUME' ? 'Used' : 'Set'} ${formatConsumableQuantity(data.quantity, updated.unit)} for ${updated.name} in ${updated.office.name}. Current stock: ${formatConsumableQuantity(updated.quantity, updated.unit)}. Changed by ${actorName}.`,
        actorUserId: permissions.userId,
        actorName,
        metadata: {
          name: updated.name,
          action: data.action,
          quantity: data.quantity,
          nextQuantity,
          unit: updated.unit,
        },
      })),
    ])

    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to update stock' }, { status: 500 })
  }
}

