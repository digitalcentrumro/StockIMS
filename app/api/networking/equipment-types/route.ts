import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireOwner, getCurrentUserPermissions } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { z } from 'zod'

const createTypeSchema = z.object({
  name: z.string().min(1).max(255),
  icon: z.string().optional().nullable(),
})

export async function GET() {
  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return createErrorResponse('Unauthorized', 401)
    }

    const types = await prisma.networkingEquipmentType.findMany({
      orderBy: { name: 'asc' },
    })

    return NextResponse.json(types)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requireOwner()
    const body = await req.json()
    const data = createTypeSchema.parse(body)

    // Check if type already exists
    const existing = await prisma.networkingEquipmentType.findUnique({
      where: { name: data.name },
    })

    if (existing) {
      return NextResponse.json(
        { error: 'Equipment type already exists' },
        { status: 400 }
      )
    }

    const type = await prisma.networkingEquipmentType.create({
      data: {
        name: data.name,
        icon: data.icon || null,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'NetworkingEquipmentType',
      entityId: type.id,
      details: { name: type.name },
    })

    return NextResponse.json(type, { status: 201 })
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

export async function PUT(req: NextRequest) {
  try {
    const permissions = await requireOwner()
    const body = await req.json()
    const { id, ...data } = body
    
    if (!id) {
      return NextResponse.json({ error: 'Type ID is required' }, { status: 400 })
    }

    const updateData = createTypeSchema.parse(data)

    // Check if type exists
    const existing = await prisma.networkingEquipmentType.findUnique({
      where: { id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Equipment type not found' }, { status: 404 })
    }

    // Check if name is being changed and if new name already exists
    if (updateData.name !== existing.name) {
      const nameExists = await prisma.networkingEquipmentType.findUnique({
        where: { name: updateData.name },
      })
      if (nameExists) {
        return NextResponse.json(
          { error: 'Equipment type with this name already exists' },
          { status: 400 }
        )
      }
    }

    const updated = await prisma.networkingEquipmentType.update({
      where: { id },
      data: updateData,
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'NetworkingEquipmentType',
      entityId: updated.id,
      details: { name: updated.name },
    })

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

export async function DELETE(req: NextRequest) {
  try {
    const permissions = await requireOwner()
    const { searchParams } = new URL(req.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'Type ID is required' }, { status: 400 })
    }

    // Check if type exists
    const existing = await prisma.networkingEquipmentType.findUnique({
      where: { id },
      include: {
        equipment: true,
      },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Equipment type not found' }, { status: 404 })
    }

    // Check if type is in use
    if (existing.equipment.length > 0) {
      return NextResponse.json(
        { error: 'Cannot delete equipment type that is in use' },
        { status: 400 }
      )
    }

    await prisma.networkingEquipmentType.delete({
      where: { id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'NetworkingEquipmentType',
      entityId: id,
      details: { name: existing.name },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}
