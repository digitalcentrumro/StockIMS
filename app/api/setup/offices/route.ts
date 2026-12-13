import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { enforceSetupSession } from '@/lib/setup-session'

const officesSchema = z.object({
  offices: z.array(
    z.object({
      name: z.string().min(1),
      country: z.string().min(1),
    })
  ).min(1),
})

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json()
    const validated = officesSchema.parse(body)

    // Check for duplicate names
    const names = validated.offices.map(o => o.name.trim().toLowerCase())
    const duplicates = names.filter((name, index) => names.indexOf(name) !== index)
    if (duplicates.length > 0) {
      return NextResponse.json({ error: 'Office names must be unique' }, { status: 400 })
    }

    // Create offices
    const createdOffices = await Promise.all(
      validated.offices.map(office =>
        prisma.office.upsert({
          where: { name: office.name.trim() },
          update: {
            country: office.country.trim(),
          },
          create: {
            name: office.name.trim(),
            country: office.country.trim(),
          },
        })
      )
    )

    return NextResponse.json({
      success: true,
      offices: createdOffices.map(o => ({ id: o.id, name: o.name, country: o.country })),
    })
  } catch (error: any) {
    console.error('Failed to create offices:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input data' }, { status: 400 })
    }
    if (error.code === 'P2002') {
      return NextResponse.json({ error: 'Office name already exists' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to create offices' }, { status: 500 })
  }
}
