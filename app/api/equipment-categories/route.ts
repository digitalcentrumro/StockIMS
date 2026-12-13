import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'
import { defaultCategoryIconKey, normalizeCategoryIconPayload } from '@/lib/category-icons'
import { sanitizeCategorySvg } from '@/lib/svg-sanitizer'

const createCategorySchema = z.object({
  name: z.string().min(1).max(255),
  assignmentType: z.enum(['EMPLOYEE', 'OFFICE']).default('EMPLOYEE'),
  requiresSerialNumber: z.boolean().optional().default(false),
  requiresImei: z.boolean().optional().default(false),
  iconType: z.enum(['POOL', 'CUSTOM_SVG']).optional().default('POOL'),
  iconKey: z.string().optional().nullable(),
  iconSvg: z.string().optional().nullable(),
})

function inferAssignmentType(categoryName: string): 'EMPLOYEE' | 'OFFICE' {
  return categoryName === 'Scanners & Printers' || categoryName === 'Audio/Video'
    ? 'OFFICE'
    : 'EMPLOYEE'
}

export async function GET() {
  try {
    await requireAuth()

    const [categories, equipmentTypes] = await Promise.all([
      prisma.equipmentCategory.findMany({
        orderBy: { name: 'asc' },
      }),
      prisma.equipmentType.findMany({
        select: { category: true },
        distinct: ['category'],
      }),
    ])

    const existingCategoryNames = new Set(categories.map((category) => category.name))
    const legacyCategories = equipmentTypes.reduce<Array<{
      id: string
      name: string
      assignmentType: 'EMPLOYEE' | 'OFFICE'
      requiresSerialNumber: boolean
      requiresImei: boolean
      iconType: 'POOL' | 'CUSTOM_SVG'
      iconKey: string | null
      iconSvg: string | null
    }>>((result, equipmentType) => {
      const name = equipmentType.category
      if (name === null || name === undefined || existingCategoryNames.has(name)) {
        return result
      }

      result.push({
        id: `virtual-${name}`,
        name,
        assignmentType: inferAssignmentType(name),
        requiresSerialNumber: false,
        requiresImei: /phone|mobile|tablet/i.test(name),
        iconType: 'POOL',
        iconKey: defaultCategoryIconKey(name),
        iconSvg: null,
      })
      return result
    }, [])

    const allCategories = [...categories, ...legacyCategories].sort((a, b) =>
      a.name.localeCompare(b.name)
    )

    return NextResponse.json(allCategories)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch categories' },
      { status: 403 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')
    const body = await req.json()
    const data = createCategorySchema.parse(body)
    const icon = normalizeCategoryIconPayload(data, data.name)

    // Check if category already exists
    const existing = await prisma.equipmentCategory.findUnique({
      where: { name: data.name },
    })

    if (existing) {
      return NextResponse.json(
        { error: 'Category already exists' },
        { status: 400 }
      )
    }

    const category = await prisma.equipmentCategory.create({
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

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'EquipmentCategory',
      entityId: category.id,
      details: {
        name: category.name,
        assignmentType: category.assignmentType,
        requiresSerialNumber: category.requiresSerialNumber,
        requiresImei: category.requiresImei,
        iconType: category.iconType,
        iconKey: category.iconKey,
      },
    })

    return NextResponse.json(category, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to create category' },
      { status: 400 }
    )
  }
}
