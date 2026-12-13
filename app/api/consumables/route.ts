import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import { createOfficeInventoryChangeNotifications, getActorName } from '@/lib/notifications'
import { z } from 'zod'
import { withInventoryAssetTagRetry } from '@/lib/inventory-asset-tags'
import { retireAssetTag } from '@/lib/asset-tags'
import { formatConsumableQuantity } from '@/lib/consumable-units'
import { pageResult, parsePageParams } from '@/lib/server-pagination'

const consumableSchema = z.object({
  name: z.string().min(1),
  category: z.string().optional().nullable(),
  categoryId: z.string().optional().nullable(),
  assetTag: z.string().optional().nullable(),
  officeId: z.string().min(1),
  quantity: z.number().int().min(0).default(0),
  minimumStock: z.number().int().min(0).default(0),
  unit: z.string().trim().min(1).max(40).optional().nullable(),
  notes: z.string().optional().nullable(),
  unitCost: z.number().min(0).optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
})

export async function GET(req: NextRequest) {
  const permissions = await requirePermissionKey('consumables.manage')
  const params = req.nextUrl.searchParams
  if (params.get('paged') === 'true') {
    const { page, pageSize, skip } = parsePageParams(params, { defaultPageSize: 15, maxPageSize: 100 })
    const where: any = { officeId: officeScopeWhere(permissions) }
    const officeId = params.get('officeId')
    if (officeId) { requireOfficeAccess(permissions, officeId); where.officeId = officeId }
    if (params.get('category')) where.OR = [{ category: params.get('category') }, { consumableCategory: { name: params.get('category') } }]
    if (params.get('stock') === 'LOW') where.isLowStock = true
    if (params.get('stock') === 'OK') where.isLowStock = false
    const search = params.get('search')?.trim()
    if (search) where.AND = [...(where.AND || []), { OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { category: { contains: search, mode: 'insensitive' } },
      { assetTag: { contains: search, mode: 'insensitive' } },
      { unit: { contains: search, mode: 'insensitive' } },
      { office: { name: { contains: search, mode: 'insensitive' } } },
    ] }]
    const scopeWhere = { officeId: officeScopeWhere(permissions) }
    const [items, totalItems, total, stocked, lowStock] = await Promise.all([
      prisma.inventoryConsumable.findMany({ where, include: { office: true, consumableCategory: true }, orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }, { id: 'asc' }], skip, take: pageSize }),
      prisma.inventoryConsumable.count({ where }),
      prisma.inventoryConsumable.count({ where: scopeWhere }),
      prisma.inventoryConsumable.count({ where: { ...scopeWhere, quantity: { gt: 0 } } }),
      prisma.inventoryConsumable.count({ where: { ...scopeWhere, isLowStock: true } }),
    ])
    return NextResponse.json(pageResult(items, page, pageSize, totalItems, { summary: { total, stocked, lowStock } }))
  }
  const consumables = await prisma.inventoryConsumable.findMany({
    where: { officeId: officeScopeWhere(permissions) },
    include: { office: true, consumableCategory: true },
    orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
  })
  return NextResponse.json({ consumables })
}

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('consumables.manage')
    const data = consumableSchema.parse(await req.json())
    const costSettings = await getCostSettings()
    requireOfficeAccess(permissions, data.officeId)
    const category = data.categoryId
      ? await prisma.consumableCategory.findUnique({ where: { id: data.categoryId }, select: { id: true, name: true } })
      : null
    const categoryName = category?.name || data.category || null
    const existing = await prisma.inventoryConsumable.findUnique({
      where: { name_officeId: { name: data.name, officeId: data.officeId } },
    })

    const consumable = existing
      ? await prisma.inventoryConsumable.update({
          where: { id: existing.id },
          data: {
            category: categoryName,
            categoryId: category?.id || null,
            quantity: data.quantity,
            minimumStock: data.minimumStock,
            unit: data.unit || null,
            notes: data.notes || null,
            unitCost: data.unitCost ?? null,
            currency: data.unitCost == null ? null : costSettings.currency,
          },
          include: { office: true, consumableCategory: true },
        })
      : await withInventoryAssetTagRetry(
          {
            entity: 'consumable',
            officeId: data.officeId,
            categoryId: category?.id || null,
            categoryName,
            name: data.name,
            assetTag: data.assetTag || null,
          },
          (identity, client) => client.inventoryConsumable.create({
            data: {
              name: data.name,
              category: categoryName,
              categoryId: category?.id || null,
              assetTag: identity.assetTag,
              officeId: data.officeId,
              quantity: data.quantity,
              minimumStock: data.minimumStock,
              unit: data.unit || null,
              notes: data.notes || null,
              unitCost: data.unitCost ?? null,
              currency: data.unitCost == null ? null : costSettings.currency,
            },
            include: { office: true, consumableCategory: true },
          }),
        )

    await createAuditLog({
      userId: permissions.userId,
      action: existing ? 'UPDATE' : 'CREATE',
      entity: 'InventoryConsumable',
      entityId: consumable.id,
      details: { name: consumable.name, officeId: consumable.officeId, officeName: consumable.office.name, categoryName, quantity: consumable.quantity, assetTag: consumable.assetTag, operation: existing ? 'updated' : 'added' },
    })

    const actorName = await getActorName(permissions.userId) || 'Unknown User'
    await createOfficeInventoryChangeNotifications({
      officeId: consumable.officeId,
      entity: 'InventoryConsumable',
      entityId: consumable.id,
      title: 'Consumable stock updated',
      message: `${consumable.name} stock in ${consumable.office.name} was set to ${formatConsumableQuantity(consumable.quantity, consumable.unit)} by ${actorName}.`,
      actorUserId: permissions.userId,
      actorName,
      metadata: {
        name: consumable.name,
        assetTag: consumable.assetTag,
        quantity: consumable.quantity,
        minimumStock: consumable.minimumStock,
        unit: consumable.unit,
      },
    })

    return NextResponse.json(consumable, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to save consumable' }, { status: 500 })
  }
}

export async function DELETE(req: Request) {
  try {
    const permissions = await requirePermissionKey('consumables.manage')
    const id = new URL(req.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'Consumable ID is required' }, { status: 400 })

    const consumable = await prisma.inventoryConsumable.findUnique({
      where: { id },
      include: {
        office: { select: { id: true, name: true } },
        consumableCategory: { select: { name: true } },
      },
    })
    if (!consumable) return NextResponse.json({ error: 'Consumable not found' }, { status: 404 })
    requireOfficeAccess(permissions, consumable.officeId)

    await prisma.$transaction(async (tx) => {
      await tx.inventoryConsumable.delete({ where: { id } })
      await retireAssetTag('CONSUMABLE', id, tx)
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'InventoryConsumable',
      entityId: id,
      details: {
        name: consumable.name,
        categoryName: consumable.consumableCategory?.name || consumable.category,
        officeId: consumable.officeId,
        officeName: consumable.office.name,
        assetTag: consumable.assetTag,
        quantity: consumable.quantity,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to delete consumable' }, { status: 500 })
  }
}

