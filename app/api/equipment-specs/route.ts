import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'

const createSpecSchema = z.object({
  type: z.enum(['CPU', 'RAM', 'STORAGE', 'GPU']),
  value: z.string().min(1),
  order: z.number().int().optional().default(0),
})

const updateSpecSchema = z.object({
  value: z.string().min(1).optional(),
  order: z.number().int().optional(),
})

export async function GET(req: NextRequest) {
  try {
    await requireAuth()
    
    const searchParams = req.nextUrl.searchParams
    const type = searchParams.get('type') as 'CPU' | 'RAM' | 'STORAGE' | 'GPU' | null

    const where: any = {}
    if (type) {
      where.type = type
    }

    const specs = await prisma.equipmentSpec.findMany({
      where,
      orderBy: [
        { type: 'asc' },
        { order: 'asc' },
        { value: 'asc' },
      ],
    })

    return NextResponse.json(specs)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch equipment specs' },
      { status: 403 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('manage.equipmentTypes')
    const body = await req.json()
    const data = createSpecSchema.parse(body)

    // Check if spec already exists
    const existing = await prisma.equipmentSpec.findUnique({
      where: {
        type_value: {
          type: data.type,
          value: data.value,
        },
      },
    })

    if (existing) {
      return NextResponse.json(
        { error: 'Spec with this value already exists for this type' },
        { status: 400 }
      )
    }

    // If order is not provided or is 0, calculate it automatically (max order + 1 for this type)
    let order = data.order
    if (!order || order === 0) {
      const maxOrderResult = await prisma.equipmentSpec.findFirst({
        where: { type: data.type },
        orderBy: { order: 'desc' },
        select: { order: true },
      })
      order = maxOrderResult ? maxOrderResult.order + 1 : 0
    }

    const spec = await prisma.equipmentSpec.create({
      data: {
        type: data.type,
        value: data.value,
        order: order,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'EquipmentSpecs',
      entityId: spec.id,
      details: {
        summary: `Created a new standard spec for ${spec.type}: ${spec.value}`,
        specType: spec.type,
        value: spec.value,
        order: spec.order,
      },
    })

    return NextResponse.json(spec, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to create equipment spec' },
      { status: 400 }
    )
  }
}
