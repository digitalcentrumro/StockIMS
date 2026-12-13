import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { getCurrentUserPermissions, requireOwner } from '@/lib/permissions'
import { z } from 'zod'

const createProductSchema = z.object({
  name: z.string().min(1).max(255),
  categoryId: z.string().min(1),
})

export async function GET(req: NextRequest) {
  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return createErrorResponse('Unauthorized', 401)
    }

    const categoryId = req.nextUrl.searchParams.get('categoryId') || undefined
    const products = await prisma.licenseProduct.findMany({
      where: categoryId ? { categoryId } : undefined,
      include: {
        category: true,
        _count: {
          select: { licenses: true },
        },
      },
      orderBy: [
        { category: { name: 'asc' } },
        { name: 'asc' },
      ],
    })

    return NextResponse.json(products)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const [permissions, body] = await Promise.all([
      requireOwner(),
      req.json(),
    ])
    const data = createProductSchema.parse(body)

    const category = await prisma.licenseCategory.findUnique({
      where: { id: data.categoryId },
    })

    if (!category) {
      return createErrorResponse('Category not found', 404)
    }

    const existing = await prisma.licenseProduct.findUnique({
      where: {
        categoryId_name: {
          categoryId: data.categoryId,
          name: data.name,
        },
      },
    })

    if (existing) {
      return NextResponse.json({ error: 'Product already exists in this category' }, { status: 400 })
    }

    const product = await prisma.licenseProduct.create({
      data: {
        categoryId: data.categoryId,
        name: data.name,
      },
      include: {
        category: true,
        _count: { select: { licenses: true } },
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'LicenseProduct',
      entityId: product.id,
      details: {
        productName: product.name,
        categoryId: product.categoryId,
        categoryName: product.category.name,
      },
    })

    return NextResponse.json(product, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return createErrorResponse(error, 500)
  }
}
