import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireOwner } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { z } from 'zod'

const updateTypeSchema = z.object({
  name: z.string().min(1).max(255),
  icon: z.string().optional().nullable(),
})

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const type = await prisma.networkingEquipmentType.findUnique({
      where: { id: params.id },
      include: {
        _count: {
          select: { equipment: true },
        },
      },
    })

    if (!type) {
      return createErrorResponse('Equipment type not found', 404)
    }

    return NextResponse.json(type)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requireOwner()
    const body = await req.json()
    const data = updateTypeSchema.parse(body)

    const existing = await prisma.networkingEquipmentType.findUnique({
      where: { id: params.id },
    })

    if (!existing) {
      return createErrorResponse('Equipment type not found', 404)
    }

    const nameExists = await prisma.networkingEquipmentType.findFirst({
      where: {
        name: data.name,
        id: { not: params.id },
      },
    })

    if (nameExists) {
      return NextResponse.json(
        { error: 'Equipment type name already exists' },
        { status: 400 }
      )
    }

    const type = await prisma.networkingEquipmentType.update({
      where: { id: params.id },
      data: {
        name: data.name,
        icon: data.icon || null,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'NetworkingEquipmentType',
      entityId: type.id,
      details: { name: type.name },
    })

    return NextResponse.json(type)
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
    const permissions = await requireOwner()

    const type = await prisma.networkingEquipmentType.findUnique({
      where: { id: params.id },
      include: {
        _count: {
          select: { equipment: true },
        },
      },
    })

    if (!type) {
      return createErrorResponse('Equipment type not found', 404)
    }

    if (type._count.equipment > 0) {
      return NextResponse.json(
        { error: 'Cannot delete equipment type with associated equipment' },
        { status: 400 }
      )
    }

    await prisma.networkingEquipmentType.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'NetworkingEquipmentType',
      entityId: params.id,
      details: { name: type.name },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}
