import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, canEditOffice, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { cached, cacheKeys, invalidateCache } from '@/lib/cache'
import { z } from 'zod'

const createEquipmentTypeSchema = z.object({
  name: z.string().min(1),
  category: z.string().min(1),
  isCustom: z.boolean().default(false),
  officeId: z.string().optional().nullable(),
  defaultCpu: z.string().optional().nullable(),
  defaultRam: z.string().optional().nullable(),
  defaultStorage: z.string().optional().nullable(),
  defaultGpu: z.string().optional().nullable(),
})

const updateEquipmentTypeSchema = z.object({
  name: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  categoryId: z.string().optional().nullable(),
  isCustom: z.boolean().optional(),
  officeId: z.string().optional().nullable(),
  defaultCpu: z.string().optional().nullable(),
  defaultRam: z.string().optional().nullable(),
  defaultStorage: z.string().optional().nullable(),
  defaultGpu: z.string().optional().nullable(),
})

export async function GET() {
  try {
    await requireAuth()
    
    // Use cache for equipment types (5 minute TTL)
    const cacheKey = cacheKeys.equipmentTypes()
    const equipmentTypes = await cached(cacheKey, async () => {
      return await prisma.equipmentType.findMany({
        orderBy: { name: 'asc' },
        include: {
          office: true,
          equipmentCategory: true,
        },
      })
    }, 5 * 60 * 1000) // 5 minutes

    return NextResponse.json(equipmentTypes)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch equipment types' },
      { status: 403 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')
    const body = await req.json()
    const data = createEquipmentTypeSchema.parse(body)

    // Check if office access is required
    if (data.officeId && !(await canEditOffice(permissions, data.officeId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    // Check if exact configuration already exists (name + all specs)
    const existing = await prisma.equipmentType.findFirst({
      where: {
        name: data.name,
        defaultCpu: data.defaultCpu || null,
        defaultRam: data.defaultRam || null,
        defaultStorage: data.defaultStorage || null,
        defaultGpu: data.defaultGpu || null,
        isCustom: data.isCustom || false,
      },
    })

    if (existing) {
      return NextResponse.json(
        { error: 'Equipment type with this name and configuration already exists' },
        { status: 400 }
      )
    }

    // Find category by name
    let categoryId: string | null = null
    if (data.category) {
      const category = await prisma.equipmentCategory.findUnique({
        where: { name: data.category },
      })
      categoryId = category?.id || null
    }

    const equipmentType = await prisma.equipmentType.create({
      data: {
        name: data.name,
        category: data.category,
        categoryId: categoryId,
        isCustom: data.isCustom,
        officeId: data.officeId || null,
        defaultCpu: data.defaultCpu || null,
        defaultRam: data.defaultRam || null,
        defaultStorage: data.defaultStorage || null,
        defaultGpu: data.defaultGpu || null,
      },
      include: {
        office: true,
        equipmentCategory: true,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'EquipmentType',
      entityId: equipmentType.id,
      details: {
        name: equipmentType.name,
        category: equipmentType.category,
        isCustom: equipmentType.isCustom,
      },
    })

    // Invalidate equipment types cache
    invalidateCache(cacheKeys.equipmentTypes())

    return NextResponse.json(equipmentType, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to create equipment type' },
      { status: 400 }
    )
  }
}
