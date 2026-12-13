import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requirePermissionKey, canManageNetworkingOffice } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { z } from 'zod'
import { publishRealtimeChange } from '@/lib/server/realtime-events'

const updatePositionSchema = z.object({
  positionX: z.number(),
  positionY: z.number(),
})

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('networking.manage')
    const body = await req.json()
    const data = updatePositionSchema.parse(body)

    const equipment = await prisma.networkingEquipment.findUnique({
      where: { id: params.id },
      include: {
        office: true,
      },
    })

    if (!equipment) {
      return createErrorResponse('Equipment not found', 404)
    }

    // Check permission for office
    const canManage = await canManageNetworkingOffice(permissions, equipment.officeId)
    if (!canManage) {
      return createErrorResponse('Forbidden: No permission for this office', 403)
    }

    const updated = await prisma.networkingEquipment.update({
      where: { id: params.id },
      data: {
        positionX: data.positionX,
        positionY: data.positionY,
      },
    })
    await publishRealtimeChange({ action: 'UPDATE', entity: 'NetworkingEquipment', entityId: updated.id })

    return NextResponse.json(updated)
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
