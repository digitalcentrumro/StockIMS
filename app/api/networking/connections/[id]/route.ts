import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { z } from 'zod'

const updateConnectionSchema = z.object({
  connectionType: z.string().min(1).optional(),
  fromPort: z.string().optional().nullable(),
  toPort: z.string().optional().nullable(),
})

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('networking.view')
    const connection = await prisma.networkingConnection.findUnique({
      where: { id: params.id },
      include: {
        fromEquipment: {
          include: {
            type: true,
            office: true,
          },
        },
        toEquipment: {
          include: {
            type: true,
            office: true,
          },
        },
      },
    })

    if (!connection) {
      return createErrorResponse('Connection not found', 404)
    }
    requireOfficeAccess(permissions, connection.fromEquipment.officeId)
    requireOfficeAccess(permissions, connection.toEquipment.officeId)

    return NextResponse.json(connection)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('networking.manage')
    const body = await req.json()
    const data = updateConnectionSchema.parse(body)

    const existing = await prisma.networkingConnection.findUnique({
      where: { id: params.id },
      include: {
        fromEquipment: {
          include: {
            office: true,
          },
        },
        toEquipment: {
          include: {
            office: true,
          },
        },
      },
    })

    if (!existing) {
      return createErrorResponse('Connection not found', 404)
    }

    requireOfficeAccess(permissions, existing.fromEquipment.officeId)
    requireOfficeAccess(permissions, existing.toEquipment.officeId)

    const updateData: any = {}
    if (data.connectionType !== undefined) updateData.connectionType = data.connectionType
    if (data.fromPort !== undefined) updateData.fromPort = data.fromPort || null
    if (data.toPort !== undefined) updateData.toPort = data.toPort || null

    const connection = await prisma.networkingConnection.update({
      where: { id: params.id },
      data: updateData,
      include: {
        fromEquipment: {
          include: {
            type: true,
          },
        },
        toEquipment: {
          include: {
            type: true,
          },
        },
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'NetworkingConnection',
      entityId: connection.id,
      details: {
        connectionType: connection.connectionType,
        fromEquipmentId: connection.fromEquipmentId,
        toEquipmentId: connection.toEquipmentId,
        fromEquipmentName: connection.fromEquipment.name,
        toEquipmentName: connection.toEquipment.name,
        fromEquipmentType: connection.fromEquipment.type.name,
        toEquipmentType: connection.toEquipment.type.name,
        fromAssetTag: connection.fromEquipment.assetTag,
        toAssetTag: connection.toEquipment.assetTag,
        officeId: existing.fromEquipment.officeId,
        officeName: existing.fromEquipment.office.name,
        fromPort: connection.fromPort,
        toPort: connection.toPort,
      },
    })

    return NextResponse.json(connection)
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: 'Validation error', errors: error.errors },
        { status: 400 }
      )
    }
    return createErrorResponse(error, 500)
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('networking.manage')

    const connection = await prisma.networkingConnection.findUnique({
      where: { id: params.id },
      include: {
        fromEquipment: {
          include: {
            office: true,
            type: true,
          },
        },
        toEquipment: {
          include: {
            office: true,
            type: true,
          },
        },
      },
    })

    if (!connection) {
      return createErrorResponse('Connection not found', 404)
    }

    requireOfficeAccess(permissions, connection.fromEquipment.officeId)
    requireOfficeAccess(permissions, connection.toEquipment.officeId)

    await prisma.networkingConnection.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DISCONNECT',
      entity: 'NetworkingConnection',
      entityId: params.id,
      details: {
        fromEquipmentId: connection.fromEquipmentId,
        toEquipmentId: connection.toEquipmentId,
        fromEquipmentName: connection.fromEquipment.name,
        toEquipmentName: connection.toEquipment.name,
        fromEquipmentType: connection.fromEquipment.type.name,
        toEquipmentType: connection.toEquipment.type.name,
        fromAssetTag: connection.fromEquipment.assetTag,
        toAssetTag: connection.toEquipment.assetTag,
        officeId: connection.fromEquipment.officeId,
        officeName: connection.fromEquipment.office.name,
        connectionType: connection.connectionType,
        fromPort: connection.fromPort,
        toPort: connection.toPort,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}
