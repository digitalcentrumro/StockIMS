import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, canEditOffice, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { invalidateCache, cacheKeys } from '@/lib/cache'
import { z } from 'zod'

const updateEquipmentTypeSchema = z.object({
  name: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  isCustom: z.boolean().optional(),
  officeId: z.string().optional().nullable(),
  defaultCpu: z.string().optional().nullable(),
  defaultRam: z.string().optional().nullable(),
  defaultStorage: z.string().optional().nullable(),
  defaultGpu: z.string().optional().nullable(),
})

export async function GET(
  req: NextRequest,
  props: { params: Promise<Promise<{ id: string }> | { id: string }> }
) {
  const params = await props.params;
  try {
    await requireAuth()
    
    const resolvedParams = await Promise.resolve(params)
    const equipmentType = await prisma.equipmentType.findUnique({
      where: { id: resolvedParams.id },
      include: {
        office: true,
        equipmentCategory: true,
      },
    })

    if (!equipmentType) {
      return NextResponse.json({ error: 'Equipment type not found' }, { status: 404 })
    }

    return NextResponse.json(equipmentType)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch equipment type' },
      { status: 403 }
    )
  }
}

export async function PUT(
  req: NextRequest,
  props: { params: Promise<Promise<{ id: string }> | { id: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')
    const body = await req.json()
    const data = updateEquipmentTypeSchema.parse(body)

    const resolvedParams = await Promise.resolve(params)
    const existing = await prisma.equipmentType.findUnique({
      where: { id: resolvedParams.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Equipment type not found' }, { status: 404 })
    }

    // Check if office access is required
    const officeId = data.officeId !== undefined ? data.officeId : existing.officeId
    if (officeId && !(await canEditOffice(permissions, officeId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    // Check if exact configuration already exists (excluding current item)
    const finalName = data.name !== undefined ? data.name : existing.name
    const finalCpu = data.defaultCpu !== undefined ? (data.defaultCpu || null) : existing.defaultCpu
    const finalRam = data.defaultRam !== undefined ? (data.defaultRam || null) : existing.defaultRam
    const finalStorage = data.defaultStorage !== undefined ? (data.defaultStorage || null) : existing.defaultStorage
    const finalGpu = data.defaultGpu !== undefined ? (data.defaultGpu || null) : existing.defaultGpu
    const finalIsCustom = data.isCustom !== undefined ? data.isCustom : existing.isCustom

    // Only check for duplicates if something changed
    const hasChanges = 
      finalName !== existing.name ||
      finalCpu !== existing.defaultCpu ||
      finalRam !== existing.defaultRam ||
      finalStorage !== existing.defaultStorage ||
      finalGpu !== existing.defaultGpu ||
      finalIsCustom !== existing.isCustom

    if (hasChanges) {
      const duplicate = await prisma.equipmentType.findFirst({
        where: {
          name: finalName,
          defaultCpu: finalCpu,
          defaultRam: finalRam,
          defaultStorage: finalStorage,
          defaultGpu: finalGpu,
          isCustom: finalIsCustom,
          NOT: { id: resolvedParams.id }, // Exclude current item
        },
      })

      if (duplicate) {
        return NextResponse.json(
          { error: 'Equipment type with this name and configuration already exists' },
          { status: 400 }
        )
      }
    }

    const updateData: any = {}
    if (data.name !== undefined) updateData.name = data.name
    if (data.category !== undefined) {
      updateData.category = data.category
      // Also set categoryId by looking up the EquipmentCategory
      const category = await prisma.equipmentCategory.findUnique({
        where: { name: data.category },
      })
      if (category) {
        updateData.categoryId = category.id
      } else {
        // Category doesn't exist yet, set categoryId to null
        updateData.categoryId = null
      }
    }
    if (data.isCustom !== undefined) updateData.isCustom = data.isCustom
    if (data.officeId !== undefined) updateData.officeId = data.officeId || null
    if (data.defaultCpu !== undefined) updateData.defaultCpu = data.defaultCpu || null
    if (data.defaultRam !== undefined) updateData.defaultRam = data.defaultRam || null
    if (data.defaultStorage !== undefined) updateData.defaultStorage = data.defaultStorage || null
    if (data.defaultGpu !== undefined) updateData.defaultGpu = data.defaultGpu || null

    const equipmentType = await prisma.equipmentType.update({
      where: { id: resolvedParams.id },
      data: updateData,
      include: {
        office: true,
        equipmentCategory: true,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'EquipmentType',
      entityId: equipmentType.id,
      details: updateData,
    })

    // Invalidate equipment types cache
    invalidateCache(cacheKeys.equipmentTypes())

    return NextResponse.json(equipmentType)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to update equipment type' },
      { status: 400 }
    )
  }
}

export async function DELETE(
  req: NextRequest,
  props: { params: Promise<Promise<{ id: string }> | { id: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')

    const resolvedParams = await Promise.resolve(params)
    const existing = await prisma.equipmentType.findUnique({
      where: { id: resolvedParams.id },
      include: {
        equipment: true,
      },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Equipment type not found' }, { status: 404 })
    }

    // Check if there are equipment items using this type
    if (existing.equipment.length > 0) {
      return NextResponse.json(
        { error: 'Cannot delete equipment type that is in use. Please remove all associated equipment first.' },
        { status: 400 }
      )
    }

    await prisma.equipmentType.delete({
      where: { id: resolvedParams.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'EquipmentType',
      entityId: resolvedParams.id,
      details: {
        name: existing.name,
      },
    })

    // Invalidate equipment types cache
    invalidateCache(cacheKeys.equipmentTypes())

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to delete equipment type' },
      { status: 400 }
    )
  }
}
