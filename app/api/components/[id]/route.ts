import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import { getRequestedAssetTagSequence } from '@/lib/asset-tag-format'
import { retireAssetTag, updateAssetTagSequence } from '@/lib/asset-tags'
import { COMPONENT_ROLES, inferComponentRole } from '@/lib/component-roles'

const schema = z.object({ name: z.string().min(1), categoryId: z.string().nullable().optional(), componentType: z.string().nullable().optional(), role: z.enum(COMPONENT_ROLES).nullable().optional(), officeId: z.string().min(1), assetTag: z.string().nullable().optional(), serialNumber: z.string().nullable().optional(), specs: z.string().nullable().optional(), unitCost: z.number().min(0).nullable().optional() })

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const permissions = await requirePermissionKey('components.manage')
  const { id } = await params
  const data = schema.parse(await request.json())
  const existing = await prisma.inventoryComponent.findUniqueOrThrow({ where: { id } })
  requireOfficeAccess(permissions, existing.officeId)
  requireOfficeAccess(permissions, data.officeId)
  const [category, costs] = await Promise.all([data.categoryId ? prisma.componentCategory.findUnique({ where: { id: data.categoryId } }) : null, getCostSettings()])
  const assetTagSequence = getRequestedAssetTagSequence(existing.assetTag || '', data.assetTag)
  const { assetTag: _requestedAssetTag, ...updateData } = data
  const resolvedType = category?.name || data.componentType || 'Component'
  const updateComponent = (client: any, assetTag?: string) => client.inventoryComponent.update({ where: { id }, data: { ...updateData, role: data.role || inferComponentRole(resolvedType, data.name, data.specs), ...(assetTag ? { assetTag } : {}), componentType: resolvedType, currency: data.unitCost == null ? null : costs.currency }, include: { office: true, componentCategory: true, installedEquipment: { include: { equipmentType: true } } } })
  const item = assetTagSequence === null
    ? await updateComponent(prisma)
    : await updateAssetTagSequence({ entity: 'COMPONENT', entityId: id, currentTag: existing.assetTag || '', sequence: assetTagSequence, updateRecord: (client, assetTag) => updateComponent(client, assetTag) })
  await createAuditLog({ userId: permissions.userId, action: 'UPDATE', entity: 'InventoryComponent', entityId: id, details: { name: item.name, officeName: item.office.name, categoryName: category?.name || item.componentType, oldRole: existing.role, componentRole: item.role, oldAssetTag: existing.assetTag, assetTag: item.assetTag } })
  return NextResponse.json(item)
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const permissions = await requirePermissionKey('components.manage')
  const { id } = await params
  const item = await prisma.inventoryComponent.findUniqueOrThrow({ where: { id }, include: { office: true } })
  requireOfficeAccess(permissions, item.officeId)
  if (item.installedEquipmentId) return NextResponse.json({ error: 'Uninstall the component before deleting it.' }, { status: 400 })
  await prisma.$transaction(async (tx) => { await tx.inventoryComponent.delete({ where: { id } }); await retireAssetTag('COMPONENT', id, tx) })
  await createAuditLog({ userId: permissions.userId, action: 'DELETE', entity: 'InventoryComponent', entityId: id, details: { name: item.name, officeName: item.office.name, assetTag: item.assetTag } })
  return NextResponse.json({ success: true })
}
