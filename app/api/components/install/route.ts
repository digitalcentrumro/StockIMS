import { NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createAssetAlertNotifications, getActorName } from '@/lib/notifications'
import { z } from 'zod'
import { MULTI_COMPONENT_ROLES, componentRoleLabel, inferComponentRole, isComponentRole } from '@/lib/component-roles'
import { syncEquipmentComponentSpecs } from '@/lib/inventory-component-installation'
import { isEligibleComponentInstallEquipment } from '@/lib/component-install-eligibility'

const installSchema = z.object({
  componentId: z.string(),
  equipmentId: z.string().optional(),
  equipmentQuery: z.string().optional(),
  notes: z.string().optional().nullable(),
  replacementDestination: z.enum(['RETURN_TO_STOCK', 'RETIRE']).optional(),
})

async function findEquipment(id?: string, query?: string) {
  const include = { equipmentType: { include: { equipmentCategory: true } } } as const
  if (id) return prisma.equipment.findUnique({ where: { id }, include })
  if (!query) return null
  return prisma.equipment.findFirst({
    where: {
      OR: [
        { assetTag: { equals: query, mode: 'insensitive' } },
        { serialNumber: { equals: query, mode: 'insensitive' } },
        { imei: { equals: query, mode: 'insensitive' } },
      ],
    },
    include,
  })
}

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('components.manage')
    const data = installSchema.parse(await req.json())
    const [component, equipment] = await Promise.all([
      prisma.inventoryComponent.findUnique({ where: { id: data.componentId } }),
      findEquipment(data.equipmentId, data.equipmentQuery),
    ])

    if (!component) return NextResponse.json({ error: 'Component not found' }, { status: 404 })
    if (!equipment) return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    requireOfficeAccess(permissions, component.officeId)
    requireOfficeAccess(permissions, equipment.officeId)
    if (component.status !== 'IN_STOCK') return NextResponse.json({ error: 'Only in-stock components can be installed' }, { status: 400 })
    if (component.officeId !== equipment.officeId) return NextResponse.json({ error: 'The component and equipment must be in the same office. Transfer the component stock first.' }, { status: 400 })
    if (!isEligibleComponentInstallEquipment(equipment)) {
      return NextResponse.json({ error: 'Components can only be installed on eligible computer equipment. Mobile, accessory, consumable, retired, and disposed equipment are not supported.' }, { status: 400 })
    }
    const role = isComponentRole(component.role) ? component.role : inferComponentRole(component.componentType, component.name, component.specs)
    if (!role) return NextResponse.json({ error: 'Select a hardware role for this component before installing it.' }, { status: 400 })

    const conflictingComponent = MULTI_COMPONENT_ROLES.has(role)
      ? null
      : await prisma.inventoryComponent.findFirst({
          where: { installedEquipmentId: equipment.id, status: 'INSTALLED', role },
          select: { id: true, name: true, assetTag: true, serialNumber: true, role: true },
        })
    if (conflictingComponent && !data.replacementDestination) {
      return NextResponse.json({
        error: `${componentRoleLabel(role)} is already installed on this equipment.`,
        code: 'COMPONENT_REPLACEMENT_REQUIRED',
        conflict: conflictingComponent,
      }, { status: 409 })
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (conflictingComponent && data.replacementDestination) {
        await tx.inventoryComponent.update({
          where: { id: conflictingComponent.id },
          data: {
            status: data.replacementDestination === 'RETURN_TO_STOCK' ? 'IN_STOCK' : 'RETIRED',
            installedEquipmentId: null,
            installedAt: null,
          },
        })
      }
      const allocated = await tx.inventoryComponent.updateMany({
        where: { id: component.id, status: 'IN_STOCK' },
        data: {
          role,
          status: 'INSTALLED',
          installedEquipmentId: equipment.id,
          installedAt: new Date(),
          notes: data.notes || component.notes,
        },
      })
      if (allocated.count !== 1) throw new Error('This component is no longer available.')
      await syncEquipmentComponentSpecs(tx, equipment.id)
      return tx.inventoryComponent.findUniqueOrThrow({
        where: { id: component.id },
        include: { office: true, installedEquipment: { include: { equipmentType: true } } },
      })
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'INSTALL',
      entity: 'InventoryComponent',
      entityId: component.id,
      details: {
        componentName: component.name,
        componentRole: role,
        equipmentId: equipment.id,
        equipmentTypeName: equipment.equipmentType.name,
        assetTag: equipment.assetTag,
        serialNumber: equipment.serialNumber,
        replacedComponentId: conflictingComponent?.id || null,
        replacedComponentName: conflictingComponent?.name || null,
        replacementDestination: data.replacementDestination || null,
      },
    })

    const actorName = await getActorName(permissions.userId) || 'Unknown User'
    await createAssetAlertNotifications({
      entity: 'InventoryComponent',
      entityId: component.id,
      label: component.name,
      officeId: component.officeId,
      event: 'installs',
      type: 'ASSET_INSTALLED',
      title: conflictingComponent ? 'Component replaced' : 'Component installed',
      message: conflictingComponent
        ? `${conflictingComponent.name} was replaced with ${component.name} on ${equipment.equipmentType.name}${equipment.assetTag ? ` (${equipment.assetTag})` : ''} by ${actorName}.`
        : `${component.name} was installed on ${equipment.equipmentType.name}${equipment.assetTag ? ` (${equipment.assetTag})` : ''} by ${actorName}.`,
      actorUserId: permissions.userId,
      actorName,
      metadata: {
        action: 'install',
        componentName: component.name,
        componentRole: role,
        equipmentId: equipment.id,
        equipmentTypeName: equipment.equipmentType.name,
        equipmentAssetTag: equipment.assetTag,
        equipmentSerialNumber: equipment.serialNumber,
        replacedComponentId: conflictingComponent?.id || null,
        replacedComponentName: conflictingComponent?.name || null,
        replacementDestination: data.replacementDestination || null,
      },
    })

    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.errors }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to install component' }, { status: 500 })
  }
}

