import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireOwner } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { z } from 'zod'
import { normalizeCategoryIconPayload } from '@/lib/category-icons'
import { sanitizeCategorySvg } from '@/lib/svg-sanitizer'

const updateCategorySchema = z.object({
  name: z.string().min(1).max(255),
  iconType: z.enum(['POOL', 'CUSTOM_SVG']).optional().default('POOL'),
  iconKey: z.string().optional().nullable(),
  iconSvg: z.string().optional().nullable(),
})

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const category = await prisma.licenseCategory.findUnique({
      where: { id: params.id },
      include: {
        _count: {
          select: { licenses: true, products: true },
        },
      },
    })

    if (!category) {
      return createErrorResponse('Category not found', 404)
    }

    return NextResponse.json(category)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requireOwner()
    const body = await req.json()
    const data = updateCategorySchema.parse(body)
    const icon = normalizeCategoryIconPayload(data, data.name)

    // Check if category exists
    const existing = await prisma.licenseCategory.findUnique({
      where: { id: params.id },
    })

    if (!existing) {
      return createErrorResponse('Category not found', 404)
    }

    // Check if name is already taken by another category
    const nameExists = await prisma.licenseCategory.findFirst({
      where: {
        name: data.name,
        id: { not: params.id },
      },
    })

    if (nameExists) {
      return NextResponse.json(
        { error: 'Category name already exists' },
        { status: 400 }
      )
    }

    const category = await prisma.licenseCategory.update({
      where: { id: params.id },
      data: {
        name: data.name,
        iconType: icon.iconType,
        iconKey: icon.iconType === 'POOL' ? icon.iconKey : null,
        iconSvg: icon.iconType === 'CUSTOM_SVG' ? sanitizeCategorySvg(data.iconSvg) : null,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'LicenseCategory',
      entityId: category.id,
      details: { name: category.name, iconType: category.iconType, iconKey: category.iconKey },
    })

    return NextResponse.json(category)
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

    // Check if category exists and has licenses
    const category = await prisma.licenseCategory.findUnique({
      where: { id: params.id },
      include: {
        _count: {
          select: { licenses: true, products: true },
        },
      },
    })

    if (!category) {
      return createErrorResponse('Category not found', 404)
    }

    if (category._count.licenses > 0 || category._count.products > 0) {
      return NextResponse.json(
        { error: 'Cannot delete category with associated products or licenses' },
        { status: 400 }
      )
    }

    await prisma.licenseCategory.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'LicenseCategory',
      entityId: params.id,
      details: { name: category.name },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}
