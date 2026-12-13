import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { createErrorResponse, createRouteErrorResponse } from '@/lib/error-handler'
import { createNetworkingAlertNotifications } from '@/lib/notifications'
import { retireAssetTag, updateAssetTagSequence } from '@/lib/asset-tags'
import { z } from 'zod'

const updateEquipmentSchema = z.object({
  name: z.string().min(1).optional(),
  typeId: z.string().optional(),
  officeId: z.string().optional(),
  ipAddress: z.string().optional().nullable(),
  macAddress: z.string().optional().nullable(),
  model: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  room: z.string().optional().nullable(),
  rack: z.string().optional().nullable(),
  port: z.string().optional().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  notes: z.string().optional().nullable(),
  assetTagSequence: z.number().int().min(1).max(999999).optional(),
})

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('networking.view')
    const equipment = await prisma.networkingEquipment.findUnique({
      where: { id: params.id },
      include: {
        type: true,
        office: true,
        connectionsFrom: {
          include: {
            toEquipment: {
              include: {
                type: true,
              },
            },
          },
        },
        connectionsTo: {
          include: {
            fromEquipment: {
              include: {
                type: true,
              },
            },
          },
        },
      },
    })

    if (!equipment) {
      return createErrorResponse('Equipment not found', 404)
    }
    requireOfficeAccess(permissions, equipment.officeId)

    return NextResponse.json(equipment)
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to load networking equipment')
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('networking.manage')
    const body = await req.json()
    const data = updateEquipmentSchema.parse(body)

    const existing = await prisma.networkingEquipment.findUnique({
      where: { id: params.id },
    })

    if (!existing) {
      return createErrorResponse('Equipment not found', 404)
    }
    requireOfficeAccess(permissions, existing.officeId)

    const updateData: any = {}
    if (data.name !== undefined) updateData.name = data.name
    if (data.ipAddress !== undefined) updateData.ipAddress = data.ipAddress || null
    if (data.macAddress !== undefined) updateData.macAddress = data.macAddress || null
    if (data.model !== undefined) updateData.model = data.model || null
    if (data.serialNumber !== undefined) updateData.serialNumber = data.serialNumber || null
    if (data.room !== undefined) updateData.room = data.room || null
    if (data.rack !== undefined) updateData.rack = data.rack || null
    if (data.port !== undefined) updateData.port = data.port || null
    if (data.status !== undefined) updateData.status = data.status
    if (data.notes !== undefined) updateData.notes = data.notes || null

    // Handle typeId and officeId separately with validation
    if (data.typeId !== undefined) {
      const type = await prisma.networkingEquipmentType.findUnique({
        where: { id: data.typeId },
      })
      if (!type) {
        return createErrorResponse('Equipment type not found', 404)
      }
      updateData.typeId = data.typeId
    }

    if (data.officeId !== undefined) {
      const office = await prisma.office.findUnique({
        where: { id: data.officeId },
      })
      if (!office) {
        return createErrorResponse('Office not found', 404)
      }
      
      requireOfficeAccess(permissions, data.officeId)
      updateData.officeId = data.officeId
    }

    const updateNetworkingEquipment = (client: any, assetTag?: string) => client.networkingEquipment.update({
        where: { id: params.id },
        data: assetTag ? { ...updateData, assetTag } : updateData,
        include: {
          type: true,
          office: true,
        },
      })
    const equipment = data.assetTagSequence !== undefined
      ? await updateAssetTagSequence({
          entity: 'NETWORKING',
          entityId: existing.id,
          currentTag: existing.assetTag || '',
          sequence: data.assetTagSequence,
          updateRecord: (client, assetTag) => updateNetworkingEquipment(client, assetTag),
        })
      : await updateNetworkingEquipment(prisma)

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'NetworkingEquipment',
      entityId: equipment.id,
      details: {
        name: equipment.name,
        assetTag: equipment.assetTag,
        oldAssetTag: existing.assetTag,
        typeId: equipment.typeId,
        officeId: equipment.officeId,
      },
    })

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'
    const notificationJobs: Array<Promise<unknown>> = []

    if (data.status !== undefined && data.status !== existing.status) {
      notificationJobs.push(createNetworkingAlertNotifications({
        event: 'statusChanges',
        networkingEquipmentId: equipment.id,
        officeId: equipment.officeId,
        title: `Network status changed: ${equipment.name}`,
        message: `${equipment.name} status changed from ${existing.status} to ${equipment.status} by ${userName}`,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: { fromStatus: existing.status, toStatus: equipment.status },
      }))
    }

    if (data.ipAddress !== undefined && (data.ipAddress || null) !== existing.ipAddress) {
      notificationJobs.push(createNetworkingAlertNotifications({
        event: 'ipChanges',
        networkingEquipmentId: equipment.id,
        officeId: equipment.officeId,
        title: `Network IP changed: ${equipment.name}`,
        message: `${equipment.name} IP changed from ${existing.ipAddress || '-'} to ${equipment.ipAddress || '-'} by ${userName}`,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: { fromIp: existing.ipAddress, toIp: equipment.ipAddress },
      }))
    }

    if (data.macAddress !== undefined && (data.macAddress || null) !== existing.macAddress) {
      notificationJobs.push(createNetworkingAlertNotifications({
        event: 'macChanges',
        networkingEquipmentId: equipment.id,
        officeId: equipment.officeId,
        title: `Network MAC changed: ${equipment.name}`,
        message: `${equipment.name} MAC changed from ${existing.macAddress || '-'} to ${equipment.macAddress || '-'} by ${userName}`,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: { fromMac: existing.macAddress, toMac: equipment.macAddress },
      }))
    }

    if (data.officeId !== undefined && data.officeId !== existing.officeId) {
      notificationJobs.push(createNetworkingAlertNotifications({
        event: 'officeChanges',
        networkingEquipmentId: equipment.id,
        officeId: equipment.officeId,
        title: `Network office changed: ${equipment.name}`,
        message: `${equipment.name} moved to ${equipment.office.name} by ${userName}`,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: { fromOfficeId: existing.officeId, toOfficeId: equipment.officeId },
      }))
    }

    if (notificationJobs.length > 0) {
      await Promise.all(notificationJobs)
    }

    return NextResponse.json(equipment)
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: 'Validation error', errors: error.errors },
        { status: 400 }
      )
    }
    return createRouteErrorResponse(error, 'Failed to update networking equipment')
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('networking.manage')

    const equipment = await prisma.networkingEquipment.findUnique({
      where: { id: params.id },
      include: {
        office: true,
      },
    })

    if (!equipment) {
      return createErrorResponse('Equipment not found', 404)
    }

    requireOfficeAccess(permissions, equipment.officeId)

    await prisma.$transaction(async (tx) => {
      await tx.networkingEquipment.delete({ where: { id: params.id } })
      await retireAssetTag('NETWORKING', params.id, tx)
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'NetworkingEquipment',
      entityId: params.id,
      details: { name: equipment.name, assetTag: equipment.assetTag },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to delete networking equipment')
  }
}
