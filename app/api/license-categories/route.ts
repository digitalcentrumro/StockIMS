import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireOwner, getCurrentUserPermissions } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { z } from 'zod'
import { normalizeCategoryIconPayload } from '@/lib/category-icons'
import { sanitizeCategorySvg } from '@/lib/svg-sanitizer'

const createCategorySchema = z.object({
  name: z.string().min(1).max(255),
  iconType: z.enum(['POOL', 'CUSTOM_SVG']).optional().default('POOL'),
  iconKey: z.string().optional().nullable(),
  iconSvg: z.string().optional().nullable(),
})

export async function GET() {
  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return createErrorResponse('Unauthorized', 401)
    }

    // Both Owners and Users can view categories
    const categories = await prisma.licenseCategory.findMany({
      include: {
        _count: {
          select: {
            licenses: true,
            products: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    })

    return NextResponse.json(categories)
  } catch (error: any) {
    return createErrorResponse(error, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requireOwner()
    const body = await req.json()
    const data = createCategorySchema.parse(body)
    const icon = normalizeCategoryIconPayload(data, data.name)

    // Check if category already exists
    const existing = await prisma.licenseCategory.findUnique({
      where: { name: data.name },
    })

    if (existing) {
      return NextResponse.json(
        { error: 'Category already exists' },
        { status: 400 }
      )
    }

    const category = await prisma.licenseCategory.create({
      data: {
        name: data.name,
        iconType: icon.iconType,
        iconKey: icon.iconType === 'POOL' ? icon.iconKey : null,
        iconSvg: icon.iconType === 'CUSTOM_SVG' ? sanitizeCategorySvg(data.iconSvg) : null,
      },
    })

    // Automatically assign new license category to all full access role users
    const fullAccessRoles = await prisma.role.findMany({
      where: { hasFullAccess: true },
      select: { id: true },
    })
    
    if (fullAccessRoles.length > 0) {
      const roleIds = fullAccessRoles.map(r => r.id)
      const fullAccessUsers = await prisma.user.findMany({
        where: { roleId: { in: roleIds } },
        select: { id: true },
      })
      
      // Assign category to all full access role users
      await Promise.all(
        fullAccessUsers.map((user) =>
          prisma.userLicenseCategoryPermission.upsert({
            where: {
              userId_categoryId: {
                userId: user.id,
                categoryId: category.id,
              },
            },
            update: {},
            create: {
              userId: user.id,
              categoryId: category.id,
            },
          })
        )
      )
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'LicenseCategory',
      entityId: category.id,
      details: { name: category.name, iconType: category.iconType, iconKey: category.iconKey },
    })

    return NextResponse.json(category, { status: 201 })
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
