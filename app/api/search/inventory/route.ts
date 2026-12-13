import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requireAuth } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const permissions = await requireAuth()
    const query = (request.nextUrl.searchParams.get('q') || '').trim().slice(0, 100)
    if (query.length < 2) return NextResponse.json({ results: [] })
    const officeId = officeScopeWhere(permissions)
    const canAccessories = permissions.hasFullAccess || permissions.permissions['accessories.manage'] === true
    const canConsumables = permissions.hasFullAccess || permissions.permissions['consumables.manage'] === true
    const canComponents = permissions.hasFullAccess || permissions.permissions['components.manage'] === true
    const canNetworking = permissions.hasFullAccess || permissions.permissions['networking.view'] === true
    const contains = { contains: query, mode: 'insensitive' as const }
    const [accessories, consumables, components, networking] = await Promise.all([
      canAccessories ? prisma.inventoryAccessory.findMany({ where: { officeId, OR: [{ name: contains }, { assetTag: contains }, { serialNumber: contains }] }, include: { office: { select: { name: true } } }, take: 8 }) : [],
      canConsumables ? prisma.inventoryConsumable.findMany({ where: { officeId, OR: [{ name: contains }, { assetTag: contains }] }, include: { office: { select: { name: true } } }, take: 8 }) : [],
      canComponents ? prisma.inventoryComponent.findMany({ where: { officeId, OR: [{ name: contains }, { assetTag: contains }, { serialNumber: contains }, { specs: contains }] }, include: { office: { select: { name: true } } }, take: 8 }) : [],
      canNetworking ? prisma.networkingEquipment.findMany({ where: { officeId, OR: [{ name: contains }, { assetTag: contains }, { serialNumber: contains }, { ipAddress: contains }, { macAddress: contains }] }, include: { office: { select: { name: true } } }, take: 8 }) : [],
    ])
    return NextResponse.json({ results: [
      ...accessories.map((item) => ({ id: item.id, type: 'accessory', name: item.name, assetTag: item.assetTag, serialNumber: item.serialNumber, office: item.office.name })),
      ...consumables.map((item) => ({ id: item.id, type: 'consumable', name: item.name, assetTag: item.assetTag, serialNumber: null, office: item.office.name })),
      ...components.map((item) => ({ id: item.id, type: 'component', name: item.name, assetTag: item.assetTag, serialNumber: item.serialNumber, office: item.office.name })),
      ...networking.map((item) => ({ id: item.id, type: 'networking', name: item.name, assetTag: item.assetTag, serialNumber: item.serialNumber, office: item.office.name })),
    ] })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to search inventory' }, { status: 500 })
  }
}
