import { NextRequest, NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'

const updateSpecSchema = z.object({
  value: z.string().min(1).optional(),
  order: z.number().int().optional(),
})

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')
    const body = await req.json()
    const data = updateSpecSchema.parse(body)

    const existing = await prisma.equipmentSpec.findUnique({
      where: { id: params.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Equipment spec not found' }, { status: 404 })
    }

    // Check if value already exists (if changing value)
    if (data.value && data.value !== existing.value) {
      const valueExists = await prisma.equipmentSpec.findUnique({
        where: {
          type_value: {
            type: existing.type,
            value: data.value,
          },
        },
      })
      if (valueExists) {
        return NextResponse.json(
          { error: 'Spec with this value already exists for this type' },
          { status: 400 }
        )
      }
    }

    const updateData: any = {}
    if (data.value !== undefined) updateData.value = data.value
    if (data.order !== undefined) updateData.order = data.order

    const spec = await prisma.equipmentSpec.update({
      where: { id: params.id },
      data: updateData,
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'EquipmentSpecs',
      entityId: spec.id,
      details: {
        summary: data.value !== undefined && data.value !== existing.value
          ? `Updated the ${existing.type} standard from ${existing.value} to ${spec.value}`
          : `Updated the display order for ${existing.type} standard ${spec.value}`,
        specType: existing.type,
        previousValue: existing.value,
        value: spec.value,
        previousOrder: existing.order,
        order: spec.order,
      },
    })

    return NextResponse.json(spec)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to update equipment spec' },
      { status: 400 }
    )
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')

    const existing = await prisma.equipmentSpec.findUnique({
      where: { id: params.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Equipment spec not found' }, { status: 404 })
    }

    await prisma.equipmentSpec.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'EquipmentSpecs',
      entityId: params.id,
      details: {
        summary: `Deleted the ${existing.type} standard spec: ${existing.value}`,
        specType: existing.type,
        value: existing.value,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to delete equipment spec' },
      { status: 400 }
    )
  }
}
