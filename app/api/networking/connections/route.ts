import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { createNetworkingAlertNotifications } from '@/lib/notifications'
import { z } from 'zod'

const createConnectionSchema = z.object({
  fromEquipmentId: z.string(),
  toEquipmentId: z.string(),
  connectionType: z.string().min(1),
  fromPort: z.string().optional().nullable(),
  toPort: z.string().optional().nullable(),
  sourceHandle: z.enum(['node-top', 'node-right', 'node-bottom', 'node-left']).optional().nullable(),
  targetHandle: z.enum(['node-top', 'node-right', 'node-bottom', 'node-left']).optional().nullable(),
})

export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('networking.view')
    const searchParams = req.nextUrl.searchParams
    const officeId = searchParams.get('officeId')

    if (!officeId) {
      return NextResponse.json(
        { error: 'officeId is required' },
        { status: 400 }
      )
    }
    requireOfficeAccess(permissions, officeId)

    // Get all equipment for this office
    const equipment = await prisma.networkingEquipment.findMany({
      where: { officeId },
      select: { id: true },
    })

    const equipmentIds = equipment.map((e) => e.id)

    const connections = await prisma.networkingConnection.findMany({
      where: {
        AND: [
          { fromEquipmentId: { in: equipmentIds } },
          { toEquipmentId: { in: equipmentIds } },
        ],
      },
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

    return NextResponse.json(connections)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('networking.manage')
    const body = await req.json()
    const data = createConnectionSchema.parse(body)

    // Verify both equipment exist and get their offices
    const [fromEquipment, toEquipment] = await Promise.all([
      prisma.networkingEquipment.findUnique({
        where: { id: data.fromEquipmentId },
        include: { office: true },
      }),
      prisma.networkingEquipment.findUnique({
        where: { id: data.toEquipmentId },
        include: { office: true },
      }),
    ])

    if (!fromEquipment || !toEquipment) {
      return createErrorResponse('Equipment not found', 404)
    }

    // Check permission for office (both should be same office)
    if (fromEquipment.officeId !== toEquipment.officeId) {
      return createErrorResponse('Equipment must be in the same office', 400)
    }

    requireOfficeAccess(permissions, fromEquipment.officeId)

    // Check if connection already exists
    const existing = await prisma.networkingConnection.findUnique({
      where: {
        fromEquipmentId_toEquipmentId: {
          fromEquipmentId: data.fromEquipmentId,
          toEquipmentId: data.toEquipmentId,
        },
      },
    })

    if (existing) {
      return NextResponse.json(
        { error: 'Connection already exists' },
        { status: 400 }
      )
    }

    const connection = await prisma.networkingConnection.create({
      data: {
        fromEquipmentId: data.fromEquipmentId,
        toEquipmentId: data.toEquipmentId,
        connectionType: data.connectionType,
        fromPort: data.fromPort || null,
        toPort: data.toPort || null,
        sourceHandle: data.sourceHandle || null,
        targetHandle: data.targetHandle || null,
      },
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
      action: 'CONNECT',
      entity: 'NetworkingConnection',
      entityId: connection.id,
      details: {
        fromEquipmentId: connection.fromEquipmentId,
        toEquipmentId: connection.toEquipmentId,
        fromEquipmentName: connection.fromEquipment.name,
        toEquipmentName: connection.toEquipment.name,
        fromEquipmentType: connection.fromEquipment.type.name,
        toEquipmentType: connection.toEquipment.type.name,
        fromAssetTag: connection.fromEquipment.assetTag,
        toAssetTag: connection.toEquipment.assetTag,
        officeId: fromEquipment.officeId,
        officeName: fromEquipment.office.name,
        connectionType: connection.connectionType,
        fromPort: connection.fromPort,
        toPort: connection.toPort,
      },
    })

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'
    await createNetworkingAlertNotifications({
      event: 'connectionChanges',
      networkingEquipmentId: connection.fromEquipmentId,
      officeId: fromEquipment.officeId,
      title: `Network equipment connected`,
      message: `${connection.fromEquipment.name} connected to ${connection.toEquipment.name} by ${userName}`,
      actorUserId: permissions.userId,
      actorName: userName,
      metadata: {
        connectionId: connection.id,
        fromEquipmentId: connection.fromEquipmentId,
        toEquipmentId: connection.toEquipmentId,
        action: 'connected',
      },
    })

    return NextResponse.json(connection, { status: 201 })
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

export async function DELETE(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('networking.manage')
    const searchParams = req.nextUrl.searchParams
    const fromEquipmentId = searchParams.get('fromEquipmentId')
    const toEquipmentId = searchParams.get('toEquipmentId')

    if (!fromEquipmentId || !toEquipmentId) {
      return NextResponse.json(
        { error: 'fromEquipmentId and toEquipmentId are required' },
        { status: 400 }
      )
    }

    const connection = await prisma.networkingConnection.findUnique({
      where: {
        fromEquipmentId_toEquipmentId: {
          fromEquipmentId,
          toEquipmentId,
        },
      },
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

    await prisma.networkingConnection.delete({
      where: {
        fromEquipmentId_toEquipmentId: {
          fromEquipmentId,
          toEquipmentId,
        },
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DISCONNECT',
      entity: 'NetworkingConnection',
      entityId: connection.id,
      details: {
        fromEquipmentId,
        toEquipmentId,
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

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'
    await createNetworkingAlertNotifications({
      event: 'connectionChanges',
      networkingEquipmentId: connection.fromEquipmentId,
      officeId: connection.fromEquipment.officeId,
      title: `Network equipment disconnected`,
      message: `${connection.fromEquipment.name} disconnected from ${connection.toEquipment.name} by ${userName}`,
      actorUserId: permissions.userId,
      actorName: userName,
      metadata: {
        connectionId: connection.id,
        fromEquipmentId,
        toEquipmentId,
        action: 'disconnected',
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}
