import { NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { withEquipmentIdentityInTransaction } from '@/lib/equipment-identity'
import { createAssetAlertNotifications, createOfficeInventoryChangeNotifications, getActorName } from '@/lib/notifications'
import { z } from 'zod'
import { COMPONENT_ROLES, MULTI_COMPONENT_ROLES, REQUIRED_PC_BUILD_ROLES, componentRoleLabel, inferComponentRole } from '@/lib/component-roles'
import { syncEquipmentComponentSpecs } from '@/lib/inventory-component-installation'

const pcBuildSchema = z.object({
  officeId: z.string(),
  name: z.string().optional().nullable(),
  components: z.array(z.object({ id: z.string(), role: z.enum(COMPONENT_ROLES) })).min(1),
  notes: z.string().optional().nullable(),
})

async function getOrCreatePcBuildType() {
  const existing = await prisma.equipmentType.findFirst({
    where: { name: 'CUSTOM PC BUILD' },
  })
  if (existing) return existing

  return prisma.equipmentType.create({
    data: {
      name: 'CUSTOM PC BUILD',
      category: 'Workstation',
      isCustom: true,
    },
  })
}

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('components.manage')
    const data = pcBuildSchema.parse(await req.json())
    requireOfficeAccess(permissions, data.officeId)
    const componentIds = data.components.map((selection) => selection.id)
    if (new Set(componentIds).size !== componentIds.length) {
      return NextResponse.json({ error: 'A physical component can only be selected once.' }, { status: 400 })
    }
    const components = await prisma.inventoryComponent.findMany({
      where: { id: { in: componentIds } },
    })

    if (components.length !== componentIds.length) {
      return NextResponse.json({ error: 'One or more components were not found' }, { status: 404 })
    }

    for (const component of components) {
      requireOfficeAccess(permissions, component.officeId)
    }

    const unavailable = components.filter((component) => component.status !== 'IN_STOCK' || component.officeId !== data.officeId)
    if (unavailable.length > 0) {
      return NextResponse.json({ error: 'All selected components must be in stock in the selected office' }, { status: 400 })
    }
    const componentById = new Map(components.map((component) => [component.id, component]))
    const selections = data.components.map((selection) => {
      const component = componentById.get(selection.id)!
      const actualRole = component.role || inferComponentRole(component.componentType, component.name, component.specs)
      return { component, role: selection.role, actualRole }
    })
    const roleMismatch = selections.find((selection) => selection.actualRole && selection.actualRole !== selection.role)
    if (roleMismatch) {
      return NextResponse.json({ error: `${roleMismatch.component.name} is classified as ${componentRoleLabel(roleMismatch.actualRole)}, not ${componentRoleLabel(roleMismatch.role)}.` }, { status: 400 })
    }
    for (const role of REQUIRED_PC_BUILD_ROLES) {
      if (!selections.some((selection) => selection.role === role)) {
        return NextResponse.json({ error: `${componentRoleLabel(role)} is required for a PC build.` }, { status: 400 })
      }
    }
    for (const role of COMPONENT_ROLES) {
      if (!MULTI_COMPONENT_ROLES.has(role) && selections.filter((selection) => selection.role === role).length > 1) {
        return NextResponse.json({ error: `Select only one ${componentRoleLabel(role)}.` }, { status: 400 })
      }
    }

    const equipmentType = await getOrCreatePcBuildType()

    const equipment = await prisma.$transaction(async (tx) => {
      const created = await withEquipmentIdentityInTransaction(
        tx,
        { officeId: data.officeId, equipmentTypeId: equipmentType.id },
        (identity, client) => client.equipment.create({
          data: {
            equipmentTypeId: equipmentType.id,
            officeId: data.officeId,
            assetTag: identity.assetTag,
            publicQrToken: identity.publicQrToken,
            status: 'IN_STOCK',
            lifecycleStage: 'READY',
          },
          include: { equipmentType: true, office: true },
        }),
      )

      for (const selection of selections) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Components are conditionally allocated inside one transaction so a concurrent build cannot claim the same physical unit.
        const allocated = await tx.inventoryComponent.updateMany({
          where: { id: selection.component.id, status: 'IN_STOCK', officeId: data.officeId },
          data: { role: selection.role, status: 'INSTALLED', installedEquipmentId: created.id, installedAt: new Date() },
        })
        if (allocated.count !== 1) throw new Error(`${selection.component.name} is no longer available.`)
      }
      await syncEquipmentComponentSpecs(tx, created.id)

      return created
    })

    const installedComponents = selections.map((selection) => ({
      id: selection.component.id,
      name: selection.component.name,
      role: selection.role,
    }))
    await Promise.all([
      createAuditLog({
        userId: permissions.userId,
        action: 'CREATE',
        entity: 'Equipment',
        entityId: equipment.id,
        details: {
          pcBuild: true,
          equipmentTypeName: 'CUSTOM PC BUILD',
          assetTag: equipment.assetTag,
          officeId: equipment.officeId,
          officeName: equipment.office.name,
          components: installedComponents,
          notes: data.notes || null,
        },
      }),
      createAuditLog({
        userId: permissions.userId,
        action: 'INSTALL',
        entity: 'InventoryComponent',
        details: {
          componentName: `${installedComponents.length} PC build components`,
          componentCount: installedComponents.length,
          components: installedComponents,
          equipmentId: equipment.id,
          equipmentTypeName: equipment.equipmentType.name,
          assetTag: equipment.assetTag,
          serialNumber: equipment.serialNumber,
          pcBuild: true,
        },
      }),
    ])

    const actorName = await getActorName(permissions.userId) || 'Unknown User'
    await Promise.all([
      createOfficeInventoryChangeNotifications({
        officeId: equipment.officeId,
        entity: 'Equipment',
        entityId: equipment.id,
        title: 'Custom PC build created',
        message: `${equipment.equipmentType.name} ${equipment.assetTag ? `(${equipment.assetTag}) ` : ''}was created in ${equipment.office.name} by ${actorName}.`,
        actorUserId: permissions.userId,
        actorName,
        metadata: {
          pcBuild: true,
          assetTag: equipment.assetTag,
          components: selections.map((selection) => ({ id: selection.component.id, name: selection.component.name, role: selection.role })),
        },
      }),
      ...components.map((component) => createAssetAlertNotifications({
        entity: 'InventoryComponent',
        entityId: component.id,
        label: component.name,
        officeId: component.officeId,
        event: 'installs',
        type: 'ASSET_INSTALLED',
        title: 'Component installed in PC build',
        message: `${component.name} was installed in ${equipment.equipmentType.name}${equipment.assetTag ? ` (${equipment.assetTag})` : ''} by ${actorName}.`,
        actorUserId: permissions.userId,
        actorName,
        metadata: {
          action: 'pc-build',
          componentName: component.name,
          componentRole: selections.find((selection) => selection.component.id === component.id)?.role,
          equipmentId: equipment.id,
          equipmentAssetTag: equipment.assetTag,
        },
      })),
    ])

    return NextResponse.json(equipment, { status: 201 })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to create PC build' }, { status: 500 })
  }
}

