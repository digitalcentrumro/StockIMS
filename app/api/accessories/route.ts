import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import { createOfficeInventoryChangeNotifications, getActorName } from '@/lib/notifications'
import { z } from 'zod'
import { withInventoryAssetTagInTransaction } from '@/lib/inventory-asset-tags'
import { pageResult, parsePageParams } from '@/lib/server-pagination'

const accessorySchema = z.object({
  name: z.string().min(1),
  category: z.string().optional().nullable(),
  categoryId: z.string().optional().nullable(),
  officeId: z.string().min(1),
  assetTag: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  quantity: z.number().int().min(1).max(100).optional().default(1),
  units: z.array(z.object({
    assetTag: z.string().min(1),
    serialNumber: z.string().optional().nullable(),
  })).min(1).max(100).optional(),
  notes: z.string().optional().nullable(),
  unitCost: z.number().min(0).optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
})

const PAGED_ACCESSORY_SELECT = {
  id: true, name: true, category: true, categoryId: true, assetTag: true,
  serialNumber: true, status: true, officeId: true, imagePath: true,
  imageFileName: true, imageMimeType: true, unitCost: true, currency: true,
  createdAt: true, updatedAt: true,
  office: { select: { id: true, name: true } },
  accessoryCategory: { select: { id: true, name: true, iconType: true, iconKey: true, iconSvg: true } },
  assignments: { where: { returnedAt: null }, select: { employee: { select: { id: true, name: true } } } },
} as const

const ACCESSORY_PRODUCT_REPRESENTATIVE_SELECT = {
  id: true,
  name: true,
  category: true,
  categoryId: true,
  assetTag: true,
  serialNumber: true,
  status: true,
  imagePath: true,
  imageFileName: true,
  imageMimeType: true,
  unitCost: true,
  currency: true,
  office: { select: { id: true, name: true } },
  accessoryCategory: { select: { id: true, name: true, iconType: true, iconKey: true, iconSvg: true } },
  assignments: { where: { returnedAt: null }, select: { employee: { select: { id: true, name: true } } } },
} as const

function accessoryProductKey(name: string, category: string | null, categoryId: string | null) {
  return JSON.stringify([name, category, categoryId])
}

export async function GET(req: NextRequest) {
  const permissions = await requirePermissionKey('accessories.manage')
  const params = req.nextUrl.searchParams
  if (params.get('paged') === 'true') {
    const { page, pageSize, skip } = parsePageParams(params, { defaultPageSize: 15, maxPageSize: 100 })
    const where: any = { officeId: officeScopeWhere(permissions) }
    const officeId = params.get('officeId')
    if (officeId) { requireOfficeAccess(permissions, officeId); where.officeId = officeId }
    if (params.get('category')) where.OR = [
      { category: params.get('category') },
      { accessoryCategory: { name: params.get('category') } },
    ]
    if (params.get('status')) where.status = params.get('status')
    if (params.get('assignedTo')) where.assignments = { some: { employeeId: params.get('assignedTo'), returnedAt: null } }
    const search = params.get('search')?.trim()
    if (search) {
      const searchOr = [
        { name: { contains: search, mode: 'insensitive' } },
        { category: { contains: search, mode: 'insensitive' } },
        { assetTag: { contains: search, mode: 'insensitive' } },
        { serialNumber: { contains: search, mode: 'insensitive' } },
        { office: { name: { contains: search, mode: 'insensitive' } } },
        { assignments: { some: { returnedAt: null, employee: { name: { contains: search, mode: 'insensitive' } } } } },
      ]
      where.AND = [...(where.AND || []), { OR: searchOr }]
    }

    if (params.get('view') === 'product-units') {
      const productName = params.get('productName')?.trim()
      if (!productName) {
        return NextResponse.json({ error: 'productName is required for product unit pagination.' }, { status: 400 })
      }
      where.name = productName
      const productCategoryId = params.get('productCategoryId')?.trim()
      if (productCategoryId) {
        where.categoryId = productCategoryId
      } else {
        where.categoryId = null
        where.category = params.get('productCategory') === 'Uncategorized'
          ? null
          : params.get('productCategory')
      }
      const assetTag = params.get('assetTag')?.trim()
      const serial = params.get('serial')?.trim()
      if (assetTag) where.assetTag = { contains: assetTag, mode: 'insensitive' }
      if (serial) where.serialNumber = { contains: serial, mode: 'insensitive' }

      const [items, totalItems] = await Promise.all([
        prisma.inventoryAccessory.findMany({
          where,
          select: PAGED_ACCESSORY_SELECT,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip,
          take: pageSize,
        }),
        prisma.inventoryAccessory.count({ where }),
      ])
      return NextResponse.json(pageResult(items, page, pageSize, totalItems))
    }

    const scopeWhere = { officeId: officeScopeWhere(permissions) }
    const [summaryTotal, summaryInStock, summaryAssigned] = await Promise.all([
      prisma.inventoryAccessory.count({ where: scopeWhere }),
      prisma.inventoryAccessory.count({ where: { ...scopeWhere, status: 'IN_STOCK' } }),
      prisma.inventoryAccessory.count({ where: { ...scopeWhere, assignments: { some: { returnedAt: null } } } }),
    ])
    const summary = { total: summaryTotal, inStock: summaryInStock, assigned: summaryAssigned }
    if (params.get('view') === 'products') {
      const [groups, allGroupKeys] = await Promise.all([
        prisma.inventoryAccessory.groupBy({
          by: ['name', 'category', 'categoryId'],
          where,
          orderBy: [{ name: 'asc' }, { category: 'asc' }, { categoryId: 'asc' }],
          _count: { _all: true },
          _max: { updatedAt: true },
          skip,
          take: pageSize,
        }),
        prisma.inventoryAccessory.groupBy({ by: ['name', 'category', 'categoryId'], where }),
      ])
      const groupFilters = groups.map((group) => ({ name: group.name, category: group.category, categoryId: group.categoryId }))
      const groupedWhere = groupFilters.length ? { AND: [where, { OR: groupFilters }] } : null
      const latestRepresentativeFilters = groups.flatMap((group) => group._max.updatedAt
        ? [{
            name: group.name,
            category: group.category,
            categoryId: group.categoryId,
            updatedAt: group._max.updatedAt,
          }]
        : [])
      const [latestRepresentativeGroups, availableStatusGroups, assignedGroups, activeValueGroups, officeGroups] = groupedWhere
        ? await Promise.all([
            prisma.inventoryAccessory.groupBy({
              by: ['name', 'category', 'categoryId'],
              where: { AND: [groupedWhere, { OR: latestRepresentativeFilters }] },
              _max: { id: true },
            }),
            prisma.inventoryAccessory.groupBy({
              by: ['name', 'category', 'categoryId', 'status'],
              where: { AND: [groupedWhere, { assignments: { none: { returnedAt: null } } }] },
              _count: { _all: true },
            }),
            prisma.inventoryAccessory.groupBy({
              by: ['name', 'category', 'categoryId'],
              where: { AND: [groupedWhere, { assignments: { some: { returnedAt: null } } }] },
              _count: { _all: true },
            }),
            prisma.inventoryAccessory.groupBy({
              by: ['name', 'category', 'categoryId'],
              where: { AND: [groupedWhere, { status: { in: ['IN_STOCK', 'ASSIGNED'] } }] },
              _sum: { unitCost: true },
            }),
            prisma.inventoryAccessory.groupBy({
              by: ['name', 'category', 'categoryId', 'officeId'],
              where: groupedWhere,
            }),
          ])
        : [[], [], [], [], []]
      const representativeIds = latestRepresentativeGroups.flatMap((group) => group._max.id ? [group._max.id] : [])
      const representatives = representativeIds.length
        ? await prisma.inventoryAccessory.findMany({
            where: { id: { in: representativeIds } },
            select: ACCESSORY_PRODUCT_REPRESENTATIVE_SELECT,
          })
        : []
      const representativeByProduct = new Map(representatives.map((item) => [
        accessoryProductKey(item.name, item.category, item.categoryId),
        item,
      ]))
      const statusCounts = new Map<string, Record<string, number>>()
      for (const group of availableStatusGroups) {
        const key = accessoryProductKey(group.name, group.category, group.categoryId)
        const counts = statusCounts.get(key) || {}
        counts[group.status] = group._count._all
        statusCounts.set(key, counts)
      }
      const assignedCountByProduct = new Map(assignedGroups.map((group) => [
        accessoryProductKey(group.name, group.category, group.categoryId),
        group._count._all,
      ]))
      const activeValueByProduct = new Map(activeValueGroups.map((group) => [
        accessoryProductKey(group.name, group.category, group.categoryId),
        Number(group._sum.unitCost || 0),
      ]))
      const officeCountByProduct = new Map<string, number>()
      for (const group of officeGroups) {
        const key = accessoryProductKey(group.name, group.category, group.categoryId)
        officeCountByProduct.set(key, (officeCountByProduct.get(key) || 0) + 1)
      }
      const products = groups.map((group) => ({
        key: `${group.name.toLowerCase()}::${group.categoryId || (group.category || 'Uncategorized').toLowerCase()}`,
        name: group.name,
        category: group.category || 'Uncategorized',
        categoryId: group.categoryId,
        representative: representativeByProduct.get(accessoryProductKey(group.name, group.category, group.categoryId)) || null,
        counts: {
          total: group._count._all,
          assigned: assignedCountByProduct.get(accessoryProductKey(group.name, group.category, group.categoryId)) || 0,
          inStock: statusCounts.get(accessoryProductKey(group.name, group.category, group.categoryId))?.IN_STOCK || 0,
          needsRetrieval: statusCounts.get(accessoryProductKey(group.name, group.category, group.categoryId))?.NEEDS_RETRIEVAL || 0,
          recovered: statusCounts.get(accessoryProductKey(group.name, group.category, group.categoryId))?.RECOVERED || 0,
          retired: statusCounts.get(accessoryProductKey(group.name, group.category, group.categoryId))?.RETIRED || 0,
        },
        activeValue: activeValueByProduct.get(accessoryProductKey(group.name, group.category, group.categoryId)) || 0,
        officeCount: officeCountByProduct.get(accessoryProductKey(group.name, group.category, group.categoryId)) || 0,
      }))
      return NextResponse.json(pageResult(products, page, pageSize, allGroupKeys.length, { summary }))
    }
    const [items, totalItems] = await Promise.all([
      prisma.inventoryAccessory.findMany({ where, select: PAGED_ACCESSORY_SELECT, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
      prisma.inventoryAccessory.count({ where }),
    ])
    return NextResponse.json(pageResult(items, page, pageSize, totalItems, { summary }))
  }
  const accessories = await prisma.inventoryAccessory.findMany({
    where: { officeId: officeScopeWhere(permissions) },
    select: {
      id: true,
      name: true,
      category: true,
      categoryId: true,
      assetTag: true,
      serialNumber: true,
      status: true,
      officeId: true,
      imagePath: true,
      imageFileName: true,
      imageMimeType: true,
      unitCost: true,
      currency: true,
      createdAt: true,
      updatedAt: true,
      office: { select: { id: true, name: true } },
      accessoryCategory: { select: { id: true, name: true, iconType: true, iconKey: true, iconSvg: true } },
      assignments: {
        where: { returnedAt: null },
        select: { employee: { select: { id: true, name: true } } },
      },
    },
    orderBy: { updatedAt: 'desc' },
  })
  return NextResponse.json({ accessories })
}

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('accessories.manage')
    const data = accessorySchema.parse(await req.json())
    const costSettings = await getCostSettings()
    requireOfficeAccess(permissions, data.officeId)
    if (!data.units && data.quantity > 1 && data.assetTag?.trim()) {
      return NextResponse.json({ error: 'Manual asset tag is only available when quantity is 1.' }, { status: 400 })
    }
    if (data.units && data.units.length !== data.quantity) {
      return NextResponse.json({ error: 'Prepared unit count must match quantity.' }, { status: 400 })
    }

    const category = data.categoryId
      ? await prisma.accessoryCategory.findUnique({ where: { id: data.categoryId }, select: { id: true, name: true } })
      : null
    const categoryName = category?.name || data.category || null
    const createdAccessories = await prisma.$transaction(async (transaction) => {
      const created = []
      for (let index = 0; index < data.quantity; index += 1) {
        const unit = data.units?.[index]
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The batch must claim and create units in order inside one atomic transaction.
        const accessory = await withInventoryAssetTagInTransaction(
          transaction,
          {
            entity: 'accessory',
            officeId: data.officeId,
            categoryId: category?.id || null,
            categoryName,
            name: data.name,
            assetTag: unit?.assetTag || data.assetTag || null,
          },
          (identity, client) => client.inventoryAccessory.create({
            data: {
              name: data.name,
              category: categoryName,
              categoryId: category?.id || null,
              officeId: data.officeId,
              assetTag: identity.assetTag,
              serialNumber: unit?.serialNumber || (data.quantity === 1 ? data.serialNumber || null : null),
              notes: data.notes || null,
              unitCost: data.unitCost ?? null,
              currency: data.unitCost == null ? null : costSettings.currency,
            },
            include: { office: true, accessoryCategory: true },
          }),
        )
        created.push(accessory)
      }
      return created
    })

    const accessory = createdAccessories[0]

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'InventoryAccessory',
      entityId: accessory.id,
      details: {
        name: accessory.name,
        officeId: accessory.officeId,
        assetTag: accessory.assetTag,
        quantity: createdAccessories.length,
        category: categoryName,
        categoryName,
        officeName: accessory.office.name,
      },
    })

    const actorName = await getActorName(permissions.userId) || 'Unknown User'
    await createOfficeInventoryChangeNotifications({
      officeId: accessory.officeId,
      entity: 'InventoryAccessory',
      entityId: accessory.id,
      title: 'Accessory added',
      message: `${createdAccessories.length} ${accessory.name}${createdAccessories.length === 1 ? '' : ' items'} were added to ${accessory.office.name} by ${actorName}.`,
      actorUserId: permissions.userId,
      actorName,
      metadata: {
        name: accessory.name,
        assetTag: accessory.assetTag,
        serialNumber: accessory.serialNumber,
        quantity: createdAccessories.length,
      },
    })

    return NextResponse.json({ accessory, accessories: createdAccessories }, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to create accessory' }, { status: 500 })
  }
}

