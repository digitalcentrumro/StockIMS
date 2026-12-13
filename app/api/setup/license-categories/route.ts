import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { enforceSetupSession } from '@/lib/setup-session'

const licenseCategoriesSchema = z.object({
  categories: z.array(z.string()).optional().default([]),
})

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json()
    const validated = licenseCategoriesSchema.parse(body)

    if (validated.categories.length === 0) {
      return NextResponse.json({ success: true, count: 0 })
    }

    // Create license categories
    const created = await Promise.all(
      validated.categories.map(name =>
        prisma.licenseCategory.upsert({
          where: { name },
          update: {},
          create: { name },
        })
      )
    )

    return NextResponse.json({
      success: true,
      count: created.length,
    })
  } catch (error: any) {
    console.error('Failed to create license categories:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input data' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to create license categories' }, { status: 500 })
  }
}
