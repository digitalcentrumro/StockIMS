import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'
import { normalizeCategoryIconPayload } from '@/lib/category-icons'
import { sanitizeCategorySvg } from '@/lib/svg-sanitizer'

const updateCategorySchema = z.object({
  name: z.string().min(1).max(255),
  assignmentType: z.enum(['EMPLOYEE', 'OFFICE']).default('EMPLOYEE'),
  requiresSerialNumber: z.boolean().optional().default(false),
  requiresImei: z.boolean().optional().default(false),
  iconType: z.enum(['POOL', 'CUSTOM_SVG']).optional().default('POOL'),
  iconKey: z.string().optional().nullable(),
  iconSvg: z.string().optional().nullable(),
})

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requireAuth()
    
    const category = await prisma.equipmentCategory.findUnique({
      where: { id: params.id },
    })

    if (!category) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 })
    }

    return NextResponse.json(category)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch category' },
      { status: 403 }
    )
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')
    const body = await req.json()
    const data = updateCategorySchema.parse(body)
    const icon = normalizeCategoryIconPayload(data, data.name)

    const existing = await prisma.equipmentCategory.findUnique({
      where: { id: params.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 })
    }

    // Check if name already exists (if changing name)
    if (data.name !== existing.name) {
      const nameExists = await prisma.equipmentCategory.findUnique({
        where: { name: data.name },
      })
      if (nameExists) {
        return NextResponse.json(
          { error: 'Category with this name already exists' },
          { status: 400 }
        )
      }
    }

    const category = await prisma.equipmentCategory.update({
      where: { id: params.id },
      data: {
        name: data.name,
        assignmentType: data.assignmentType,
        requiresSerialNumber: data.requiresSerialNumber,
        requiresImei: data.requiresImei,
        iconType: icon.iconType,
        iconKey: icon.iconType === 'POOL' ? icon.iconKey : null,
        iconSvg: icon.iconType === 'CUSTOM_SVG' ? sanitizeCategorySvg(data.iconSvg) : null,
      },
    })

    // If name changed, update all equipment types that use the old category name
    // This ensures both the legacy 'category' field and the new 'categoryId' field are updated
    if (data.name !== existing.name) {
      await prisma.equipmentType.updateMany({
        where: {
          OR: [
            { category: existing.name }, // Legacy field
            { categoryId: params.id }, // New field
          ],
        },
        data: {
          category: data.name, // Update legacy field
          categoryId: category.id, // Update new field
        },
      })
    } else {
      // Even if name didn't change, ensure categoryId is set for all equipment types using this category
      await prisma.equipmentType.updateMany({
        where: { category: category.name },
        data: { categoryId: category.id },
      })
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'EquipmentCategory',
      entityId: category.id,
      details: { 
        name: category.name, 
        assignmentType: category.assignmentType,
        requiresSerialNumber: category.requiresSerialNumber,
        requiresImei: category.requiresImei,
        previousName: existing.name,
        previousAssignmentType: existing.assignmentType,
        previousRequiresSerialNumber: existing.requiresSerialNumber,
        previousRequiresImei: existing.requiresImei,
        iconType: category.iconType,
        iconKey: category.iconKey,
      },
    })

    return NextResponse.json(category)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to update category' },
      { status: 400 }
    )
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')

    const existing = await prisma.equipmentCategory.findUnique({
      where: { id: params.id },
      include: {
        equipmentTypes: true,
      },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 })
    }

    // Check if there are equipment types using this category
    // Check both by categoryId (new field) and category name (legacy field)
    const typesByCategoryId = existing.equipmentTypes.length
    const typesByCategoryName = await prisma.equipmentType.count({
      where: { category: existing.name },
    })

    if (typesByCategoryId > 0 || typesByCategoryName > 0) {
      return NextResponse.json(
        { error: 'Cannot delete category that is in use. Please remove all associated equipment types first.' },
        { status: 400 }
      )
    }

    await prisma.equipmentCategory.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'EquipmentCategory',
      entityId: params.id,
      details: {
        name: existing.name,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to delete category' },
      { status: 400 }
    )
  }
}
