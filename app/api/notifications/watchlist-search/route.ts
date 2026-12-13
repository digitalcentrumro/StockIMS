import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

function contains(query: string) {
  return { contains: query, mode: 'insensitive' as const }
}

export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.view')
    const officeScope = officeScopeWhere(permissions)
    const query = req.nextUrl.searchParams.get('q')?.trim() || ''
    if (query.length < 2) {
      return NextResponse.json({ results: [] })
    }

    const [equipment, accessories, components] = await Promise.all([
      prisma.equipment.findMany({
        where: {
          ...(officeScope ? { officeId: officeScope } : {}),
          OR: [
            { assetTag: contains(query) },
            { serialNumber: contains(query) },
            { imei: contains(query) },
            { equipmentType: { name: contains(query) } },
          ],
        },
        include: { equipmentType: true, office: true },
        take: 10,
      }),
      prisma.inventoryAccessory.findMany({
        where: {
          ...(officeScope ? { officeId: officeScope } : {}),
          OR: [
            { assetTag: contains(query) },
            { serialNumber: contains(query) },
            { name: contains(query) },
            { category: contains(query) },
          ],
        },
        include: { office: true },
        take: 10,
      }),
      prisma.inventoryComponent.findMany({
        where: {
          ...(officeScope ? { officeId: officeScope } : {}),
          OR: [
            { assetTag: contains(query) },
            { serialNumber: contains(query) },
            { name: contains(query) },
            { componentType: contains(query) },
            { specs: contains(query) },
          ],
        },
        include: { office: true },
        take: 10,
      }),
    ])

    const results = [
      ...equipment.map((item) => ({
        entity: 'Equipment',
        entityId: item.id,
        label: item.equipmentType.name,
        identifier: item.assetTag || item.serialNumber || item.imei || null,
        officeId: item.officeId,
        officeName: item.office.name,
        subtitle: [item.assetTag, item.serialNumber, item.imei, item.status].filter(Boolean).join(' | '),
      })),
      ...accessories.map((item) => ({
        entity: 'InventoryAccessory',
        entityId: item.id,
        label: item.name,
        identifier: item.assetTag || item.serialNumber || null,
        officeId: item.officeId,
        officeName: item.office.name,
        subtitle: [item.category, item.assetTag, item.serialNumber, item.status].filter(Boolean).join(' | '),
      })),
      ...components.map((item) => ({
        entity: 'InventoryComponent',
        entityId: item.id,
        label: item.name,
        identifier: item.assetTag || item.serialNumber || null,
        officeId: item.officeId,
        officeName: item.office.name,
        subtitle: [item.componentType, item.assetTag, item.serialNumber, item.status].filter(Boolean).join(' | '),
      })),
    ].slice(0, 20)

    return NextResponse.json({ results })
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to search assets' }, { status: 500 })
  }
}
