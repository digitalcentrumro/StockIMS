import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { requireOwner } from '@/lib/permissions'
import { formatLicenseProductAuditDetails } from '@/lib/audit-entity-details'
import { z } from 'zod'

const updateProductSchema = z.object({
  name: z.string().min(1).max(255),
  categoryId: z.string().min(1),
})

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const product = await prisma.licenseProduct.findUnique({
      where: { id: params.id },
      include: {
        category: true,
        _count: { select: { licenses: true } },
      },
    })

    if (!product) {
      return createErrorResponse('Product not found', 404)
    }

    return NextResponse.json(product)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const [permissions, body] = await Promise.all([
      requireOwner(),
      req.json(),
    ])
    const data = updateProductSchema.parse(body)

    const [existing, category, duplicate] = await Promise.all([
      prisma.licenseProduct.findUnique({
        where: { id: params.id },
      }),
      prisma.licenseCategory.findUnique({
        where: { id: data.categoryId },
      }),
      prisma.licenseProduct.findFirst({
        where: {
          id: { not: params.id },
          categoryId: data.categoryId,
          name: data.name,
        },
      }),
    ])

    if (!existing) {
      return createErrorResponse('Product not found', 404)
    }

    if (!category) {
      return createErrorResponse('Category not found', 404)
    }

    if (duplicate) {
      return NextResponse.json({ error: 'Product already exists in this category' }, { status: 400 })
    }

    const product = await prisma.licenseProduct.update({
      where: { id: params.id },
      data: {
        categoryId: data.categoryId,
        name: data.name,
      },
      include: {
        category: true,
        _count: { select: { licenses: true } },
      },
    })

    await Promise.all([
      prisma.license.updateMany({
        where: { productId: product.id },
        data: {
          categoryId: product.categoryId,
          name: product.name,
        },
      }),
      createAuditLog({
        userId: permissions.userId,
        action: 'UPDATE',
        entity: 'LicenseProduct',
        entityId: product.id,
        details: {
          productName: product.name,
          categoryId: product.categoryId,
          categoryName: product.category.name,
        },
      }),
    ])

    return NextResponse.json(product)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return createErrorResponse(error, 500)
  }
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requireOwner()
    const product = await prisma.licenseProduct.findUnique({
      where: { id: params.id },
      include: {
        _count: { select: { licenses: true } },
      },
    })

    if (!product) {
      return createErrorResponse('Product not found', 404)
    }

    if (product._count.licenses > 0) {
      const activeAssignments = await prisma.licenseAssignment.count({ where: { license: { productId: params.id } } })
      if (activeAssignments > 0) return NextResponse.json({ error: 'Unassign this license from all employees before archiving it.' }, { status: 400 })
      await prisma.licenseProduct.update({ where: { id: params.id }, data: { archived: true } })
      await createAuditLog({ userId: permissions.userId, action: 'UPDATE', entity: 'LicenseProduct', entityId: params.id, details: { productName: product.name, archived: true, summary: `Archived license ${product.name}; historical assignments and records were retained.` } })
      return NextResponse.json({ success: true, archived: true })
    }

    await prisma.licenseProduct.delete({
      where: { id: params.id },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'LicenseProduct',
      entityId: params.id,
      details: {
        productName: product.name,
        categoryId: product.categoryId,
        summary: formatLicenseProductAuditDetails('DELETE', product.name),
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}
