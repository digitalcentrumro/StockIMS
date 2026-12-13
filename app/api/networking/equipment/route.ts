import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { findNextAvailableNetworkingCanvasPosition } from '@/lib/networking-canvas-layout'
import { withAllocatedAssetTag } from '@/lib/asset-tags'
import { z } from 'zod'

const createEquipmentSchema = z.object({
  name: z.string().min(1),
  typeId: z.string(),
  officeId: z.string(),
  ipAddress: z.string().optional().nullable(),
  macAddress: z.string().optional().nullable(),
  model: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  room: z.string().optional().nullable(),
  rack: z.string().optional().nullable(),
  port: z.string().optional().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  notes: z.string().optional().nullable(),
})

const getNetworkingEquipmentQuerySchema = z.object({
  page: z.string().optional().transform((val) => val ? parseInt(val, 10) : 1),
  limit: z.string().optional().transform((val) => val ? parseInt(val, 10) : 50),
  officeId: z.string().optional(),
  typeId: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  includeConnections: z.enum(['true', 'false']).optional().transform((value) => value === 'true'),
})

export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('networking.view')

    // Validate query parameters
    const searchParams = req.nextUrl.searchParams
    const queryParams = {
      page: searchParams.get('page') || '1',
      limit: searchParams.get('limit') || '50',
      officeId: searchParams.get('officeId') || undefined,
      typeId: searchParams.get('typeId') || undefined,
      status: searchParams.get('status') || undefined,
      includeConnections: searchParams.get('includeConnections') || 'false',
    }
    const validatedQuery = getNetworkingEquipmentQuerySchema.parse(queryParams)
    
    // Pagination
    const page = Math.max(1, validatedQuery.page)
    const limit = Math.min(validatedQuery.includeConnections ? 100 : 500, Math.max(1, validatedQuery.limit))
    const skip = (page - 1) * limit

    // Build where clause based on permissions
    let where: any = {
      officeId: officeScopeWhere(permissions),
    }
    
    if (validatedQuery.officeId) {
      requireOfficeAccess(permissions, validatedQuery.officeId)
      where.officeId = validatedQuery.officeId
    }

    if (validatedQuery.typeId) {
      where.typeId = validatedQuery.typeId
    }

    if (validatedQuery.status) {
      where.status = validatedQuery.status
    }

    const [equipmentRows, total] = await Promise.all([
      prisma.networkingEquipment.findMany({
        where,
        include: validatedQuery.includeConnections
          ? {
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
            }
          : { type: true, office: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.networkingEquipment.count({ where }),
    ])
    const equipment = equipmentRows.map((item) => ({
      ...item,
      connectionsFrom: 'connectionsFrom' in item ? item.connectionsFrom : [],
      connectionsTo: 'connectionsTo' in item ? item.connectionsTo : [],
    }))

    return NextResponse.json({
      equipment,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
    })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid query parameters', errors: error.errors }, { status: 400 })
    }
    return createErrorResponse(error, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('networking.manage')
    const body = await req.json()
    const data = createEquipmentSchema.parse(body)

    requireOfficeAccess(permissions, data.officeId)

    // Verify type and office exist
    const [type, office, existingCanvasPositions] = await Promise.all([
      prisma.networkingEquipmentType.findUnique({
        where: { id: data.typeId },
      }),
      prisma.office.findUnique({
        where: { id: data.officeId },
      }),
      prisma.networkingEquipment.findMany({
        where: { officeId: data.officeId },
        select: {
          positionX: true,
          positionY: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ])

    if (!type) {
      return createErrorResponse('Equipment type not found', 404)
    }

    if (!office) {
      return createErrorResponse('Office not found', 404)
    }

    const initialCanvasPosition = findNextAvailableNetworkingCanvasPosition(existingCanvasPositions)

    const equipment = await withAllocatedAssetTag({
      entity: 'NETWORKING',
      typeSourceKey: type.id,
      typeLabel: type.name,
      categorySourceKey: 'default',
      categoryLabel: 'Networking',
    }, (client, assetTag) => client.networkingEquipment.create({
        data: {
          name: data.name,
          assetTag,
          typeId: data.typeId,
          officeId: data.officeId,
          ipAddress: data.ipAddress || null,
          macAddress: data.macAddress || null,
          model: data.model || null,
          serialNumber: data.serialNumber || null,
          room: data.room || null,
          rack: data.rack || null,
          port: data.port || null,
          positionX: initialCanvasPosition.x,
          positionY: initialCanvasPosition.y,
          status: data.status || 'ACTIVE',
          notes: data.notes || null,
        },
        include: {
          type: true,
          office: true,
        },
      }))

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'NetworkingEquipment',
      entityId: equipment.id,
      details: {
        name: equipment.name,
        assetTag: equipment.assetTag,
        typeId: equipment.typeId,
        officeId: equipment.officeId,
      },
    })

    return NextResponse.json(equipment, { status: 201 })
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
