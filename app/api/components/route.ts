import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import { createOfficeInventoryChangeNotifications, getActorName } from '@/lib/notifications'
import { z } from 'zod'
import { withInventoryAssetTagInTransaction } from '@/lib/inventory-asset-tags'
import { COMPONENT_ROLES, inferComponentRole } from '@/lib/component-roles'
import { pageResult, parsePageParams } from '@/lib/server-pagination'

const componentSchema = z.object({
  name: z.string().min(1),
  componentType: z.string().min(1),
  role: z.enum(COMPONENT_ROLES).optional().nullable(),
  categoryId: z.string().optional().nullable(),
  officeId: z.string().min(1),
  assetTag: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  quantity: z.number().int().min(1).max(100).optional().default(1),
  units: z.array(z.object({
    assetTag: z.string().min(1),
    serialNumber: z.string().optional().nullable(),
  })).min(1).max(100).optional(),
  specs: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  unitCost: z.number().min(0).optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
})

const PAGED_COMPONENT_SELECT = {
  id: true, name: true, componentType: true, role: true, categoryId: true,
  assetTag: true, serialNumber: true, specs: true, status: true, officeId: true,
  installedEquipmentId: true, installedAt: true, unitCost: true, currency: true,
  createdAt: true, updatedAt: true,
  office: { select: { id: true, name: true } },
  componentCategory: { select: { id: true, name: true, iconType: true, iconKey: true, iconSvg: true } },
  installedEquipment: { select: { id: true, assetTag: true, serialNumber: true, equipmentType: { select: { name: true } } } },
} as const

export async function GET(req: NextRequest) {
  const permissions = await requirePermissionKey('components.manage')
  const params = req.nextUrl.searchParams
  if (params.get('paged') === 'true') {
    const { page, pageSize, skip } = parsePageParams(params, { defaultPageSize: 15, maxPageSize: 100 })
    const where: any = { officeId: officeScopeWhere(permissions) }
    const officeId = params.get('officeId')
    if (officeId) { requireOfficeAccess(permissions, officeId); where.officeId = officeId }
    if (params.get('type')) where.componentType = params.get('type')
    if (params.get('status')) where.status = params.get('status')
    if (params.get('view') === 'installed') where.status = 'INSTALLED'
    const search = params.get('search')?.trim()
    if (search) where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { componentType: { contains: search, mode: 'insensitive' } },
      { assetTag: { contains: search, mode: 'insensitive' } },
      { serialNumber: { contains: search, mode: 'insensitive' } },
      { specs: { contains: search, mode: 'insensitive' } },
      { office: { name: { contains: search, mode: 'insensitive' } } },
      { installedEquipment: { is: { OR: [
        { assetTag: { contains: search, mode: 'insensitive' } },
        { serialNumber: { contains: search, mode: 'insensitive' } },
        { equipmentType: { name: { contains: search, mode: 'insensitive' } } },
      ] } } },
    ]
    const summaryWhere = { officeId: officeScopeWhere(permissions) }
    const [summaryTotal, summaryInStock, summaryInstalled] = await Promise.all([
      prisma.inventoryComponent.count({ where: summaryWhere }),
      prisma.inventoryComponent.count({ where: { ...summaryWhere, status: 'IN_STOCK' } }),
      prisma.inventoryComponent.count({ where: { ...summaryWhere, status: 'INSTALLED' } }),
    ])
    const summary = { total: summaryTotal, inStock: summaryInStock, installed: summaryInstalled }
    if (params.get('view') === 'products') {
      const [groups, allGroupKeys] = await Promise.all([
        prisma.inventoryComponent.groupBy({
          by: ['name', 'componentType', 'specs', 'categoryId'], where,
          orderBy: [{ name: 'asc' }, { componentType: 'asc' }], skip, take: pageSize,
          _count: { _all: true },
        }),
        prisma.inventoryComponent.groupBy({ by: ['name', 'componentType', 'specs', 'categoryId'], where }),
      ])
      const groupFilters = groups.map((group) => ({
        name: group.name, componentType: group.componentType, specs: group.specs,
        categoryId: group.categoryId,
      }))
      const items = groupFilters.length
        ? await prisma.inventoryComponent.findMany({ where: { AND: [where, { OR: groupFilters }] }, select: PAGED_COMPONENT_SELECT, orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }] })
        : []
      const products = groups.map((group) => ({
        key: `${group.name.toLowerCase()}::${group.componentType.toLowerCase()}::${group.specs || ''}`,
        name: group.name,
        category: group.componentType,
        specs: group.specs || '-',
        items: items.filter((item) => item.name === group.name && item.componentType === group.componentType && item.specs === group.specs && item.categoryId === group.categoryId),
      }))
      return NextResponse.json(pageResult(products, page, pageSize, allGroupKeys.length, { summary }))
    }
    const [items, totalItems] = await Promise.all([
      prisma.inventoryComponent.findMany({ where, select: PAGED_COMPONENT_SELECT, orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
      prisma.inventoryComponent.count({ where }),
    ])
    return NextResponse.json(pageResult(items, page, pageSize, totalItems, { summary }))
  }
  const components = await prisma.inventoryComponent.findMany({
    where: { officeId: officeScopeWhere(permissions) },
    select: {
      id: true,
      name: true,
      componentType: true,
      role: true,
      categoryId: true,
      assetTag: true,
      serialNumber: true,
      specs: true,
      status: true,
      officeId: true,
      installedEquipmentId: true,
      installedAt: true,
      unitCost: true,
      currency: true,
      createdAt: true,
      updatedAt: true,
      office: { select: { id: true, name: true } },
      componentCategory: { select: { id: true, name: true, iconType: true, iconKey: true, iconSvg: true } },
      installedEquipment: {
        select: {
          id: true,
          assetTag: true,
          serialNumber: true,
          equipmentType: { select: { name: true } },
        },
      },
    },
    orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
  })
  return NextResponse.json({ components })
}

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('components.manage')
    const data = componentSchema.parse(await req.json())
    const costSettings = await getCostSettings()
    requireOfficeAccess(permissions, data.officeId)
    if (data.units && data.units.length !== data.quantity) {
      return NextResponse.json({ error: 'Prepared unit count must match quantity.' }, { status: 400 })
    }
    const category = data.categoryId
      ? await prisma.componentCategory.findUnique({ where: { id: data.categoryId }, select: { id: true, name: true } })
      : null
    const categoryName = category?.name || data.componentType
    const role = data.role || inferComponentRole(categoryName, data.name, data.specs)
    const createdComponents = await prisma.$transaction(async (transaction) => {
      const created = []
      for (let index = 0; index < data.quantity; index += 1) {
        const unit = data.units?.[index]
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The batch must claim and create units in order inside one atomic transaction.
        const component = await withInventoryAssetTagInTransaction(
          transaction,
          {
            entity: 'component',
            officeId: data.officeId,
            categoryId: category?.id || null,
            categoryName,
            name: data.name,
            assetTag: unit?.assetTag || data.assetTag || null,
          },
          (identity, client) => client.inventoryComponent.create({
            data: {
              name: data.name,
              componentType: categoryName,
              role,
              categoryId: category?.id || null,
              officeId: data.officeId,
              assetTag: identity.assetTag,
              serialNumber: unit?.serialNumber || (data.quantity === 1 ? data.serialNumber || null : null),
              specs: data.specs || null,
              notes: data.notes || null,
              unitCost: data.unitCost ?? null,
              currency: data.unitCost == null ? null : costSettings.currency,
            },
            include: { office: true, componentCategory: true },
          }),
        )
        created.push(component)
      }
      return created
    })

    const component = createdComponents[0]

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'InventoryComponent',
      entityId: component.id,
      details: { name: component.name, componentType: component.componentType, componentRole: component.role, categoryName, officeId: component.officeId, officeName: component.office.name, quantity: createdComponents.length },
    })

    const actorName = await getActorName(permissions.userId) || 'Unknown User'
    await createOfficeInventoryChangeNotifications({
      officeId: component.officeId,
      entity: 'InventoryComponent',
      entityId: component.id,
      title: 'Component added',
      message: `${createdComponents.length} ${component.name}${createdComponents.length === 1 ? '' : ' items'} were added to ${component.office.name} by ${actorName}.`,
      actorUserId: permissions.userId,
      actorName,
      metadata: {
        name: component.name,
        componentType: component.componentType,
        assetTag: component.assetTag,
        serialNumber: component.serialNumber,
      },
    })

    return NextResponse.json({ component, components: createdComponents }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to create component' }, { status: 500 })
  }
}

