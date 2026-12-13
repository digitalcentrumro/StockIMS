import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { enforceSetupSession } from '@/lib/setup-session'

const networkingTypesSchema = z.object({
  networkingTypes: z.array(
    z.object({
      name: z.string().min(1),
      icon: z.string().nullable().optional(),
    })
  ).optional().default([]),
})

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json()
    const validated = networkingTypesSchema.parse(body)

    if (validated.networkingTypes.length === 0) {
      return NextResponse.json({ success: true, count: 0 })
    }

    // Create networking equipment types
    const created = await Promise.all(
      validated.networkingTypes.map(type =>
        prisma.networkingEquipmentType.upsert({
          where: { name: type.name },
          update: {
            icon: type.icon || null,
          },
          create: {
            name: type.name,
            icon: type.icon || null,
          },
        })
      )
    )

    return NextResponse.json({
      success: true,
      count: created.length,
    })
  } catch (error: any) {
    console.error('Failed to create networking equipment types:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input data' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to create networking equipment types' }, { status: 500 })
  }
}
