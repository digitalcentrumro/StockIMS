import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import { getRequestedAssetTagSequence } from '@/lib/asset-tag-format'
import { retireAssetTag, updateAssetTagSequence } from '@/lib/asset-tags'

const schema = z.object({ name: z.string().min(1), categoryId: z.string().nullable().optional(), officeId: z.string().min(1), assetTag: z.string().nullable().optional(), quantity: z.number().int().min(0), minimumStock: z.number().int().min(0), unit: z.string().trim().min(1).max(40).nullable().optional(), unitCost: z.number().min(0).nullable().optional() })

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const permissions = await requirePermissionKey('consumables.manage')
  const { id } = await params
  const data = schema.parse(await request.json())
  const existing = await prisma.inventoryConsumable.findUniqueOrThrow({ where: { id } })
  requireOfficeAccess(permissions, existing.officeId)
  requireOfficeAccess(permissions, data.officeId)
  const [category, costs] = await Promise.all([data.categoryId ? prisma.consumableCategory.findUnique({ where: { id: data.categoryId } }) : null, getCostSettings()])
  const assetTagSequence = getRequestedAssetTagSequence(existing.assetTag || '', data.assetTag)
  const { assetTag: _requestedAssetTag, ...updateData } = data
  const updateConsumable = (client: any, assetTag?: string) => client.inventoryConsumable.update({ where: { id }, data: { ...updateData, ...(assetTag ? { assetTag } : {}), category: category?.name || null, currency: data.unitCost == null ? null : costs.currency }, include: { office: true, consumableCategory: true } })
  const item = assetTagSequence === null
    ? await updateConsumable(prisma)
    : await updateAssetTagSequence({ entity: 'CONSUMABLE', entityId: id, currentTag: existing.assetTag || '', sequence: assetTagSequence, updateRecord: (client, assetTag) => updateConsumable(client, assetTag) })
  await createAuditLog({ userId: permissions.userId, action: 'UPDATE', entity: 'InventoryConsumable', entityId: id, details: { name: item.name, officeName: item.office.name, categoryName: category?.name || 'Uncategorized', oldAssetTag: existing.assetTag, assetTag: item.assetTag } })
  return NextResponse.json(item)
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const permissions = await requirePermissionKey('consumables.manage')
  const { id } = await params
  const item = await prisma.inventoryConsumable.findUniqueOrThrow({
    where: { id },
    include: { office: true, consumableCategory: true },
  })
  requireOfficeAccess(permissions, item.officeId)
  await prisma.$transaction(async (tx) => { await tx.inventoryConsumable.delete({ where: { id } }); await retireAssetTag('CONSUMABLE', id, tx) })
  await createAuditLog({
    userId: permissions.userId,
    action: 'DELETE',
    entity: 'InventoryConsumable',
    entityId: id,
    details: {
      name: item.name,
      categoryName: item.consumableCategory?.name || item.category || 'Uncategorized',
      officeId: item.officeId,
      officeName: item.office.name,
      assetTag: item.assetTag,
      quantity: item.quantity,
      unit: item.unit,
    },
  })
  return NextResponse.json({ success: true })
}
