import { NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createAssetAlertNotifications, getActorName } from '@/lib/notifications'
import { z } from 'zod'
import { syncEquipmentComponentSpecs } from '@/lib/inventory-component-installation'

const uninstallSchema = z.object({
  componentId: z.string(),
  destination: z.enum(['RETURN_TO_STOCK', 'RETIRE']),
  notes: z.string().optional().nullable(),
})

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('components.manage')
    const data = uninstallSchema.parse(await req.json())
    const component = await prisma.inventoryComponent.findUnique({
      where: { id: data.componentId },
      include: { installedEquipment: { include: { equipmentType: true } } },
    })

    if (!component) return NextResponse.json({ error: 'Component not found' }, { status: 404 })
    requireOfficeAccess(permissions, component.officeId)
    if (component.installedEquipment) {
      requireOfficeAccess(permissions, component.installedEquipment.officeId)
    }
    if (component.status !== 'INSTALLED') return NextResponse.json({ error: 'Only installed components can be removed' }, { status: 400 })

    const updated = await prisma.$transaction(async (tx) => {
      const removed = await tx.inventoryComponent.update({
        where: { id: component.id },
        data: {
          status: data.destination === 'RETURN_TO_STOCK' ? 'IN_STOCK' : 'RETIRED',
          installedEquipmentId: null,
          installedAt: null,
          notes: data.notes || component.notes,
        },
        include: { office: true, installedEquipment: { include: { equipmentType: true } } },
      })
      if (component.installedEquipmentId) await syncEquipmentComponentSpecs(tx, component.installedEquipmentId)
      return removed
    })

    await createAuditLog({
      userId: permissions.userId,
      action: data.destination === 'RETURN_TO_STOCK' ? 'RETURN' : 'RETIRE',
      entity: 'InventoryComponent',
      entityId: component.id,
      details: {
        componentName: component.name,
        componentRole: component.role,
        officeId: component.officeId,
        previousEquipmentId: component.installedEquipmentId,
        previousEquipmentName: component.installedEquipment?.equipmentType.name || null,
        destination: data.destination,
      },
    })

    const actorName = await getActorName(permissions.userId) || 'Unknown User'
    const previousEquipment = component.installedEquipment
    await createAssetAlertNotifications({
      entity: 'InventoryComponent',
      entityId: component.id,
      label: component.name,
      officeId: component.officeId,
      event: 'installs',
      type: 'ASSET_INSTALLED',
      title: 'Component removed',
      message: `${component.name} was removed${previousEquipment ? ` from ${previousEquipment.equipmentType.name}` : ''} and set to ${data.destination === 'RETURN_TO_STOCK' ? 'In Stock' : 'Retired'} by ${actorName}.`,
      actorUserId: permissions.userId,
      actorName,
      metadata: {
        action: 'uninstall',
        componentName: component.name,
        previousEquipmentId: component.installedEquipmentId,
        previousEquipmentTypeName: previousEquipment?.equipmentType.name || null,
        destination: data.destination,
      },
    })

    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to remove component' }, { status: 500 })
  }
}

