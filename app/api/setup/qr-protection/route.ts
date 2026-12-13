import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { enforceSetupSession } from '@/lib/setup-session'

const qrProtectionSchema = z.object({
  enabled: z.boolean(),
})

const AUTHENTICATED_QR_CONFIG = {
  mode: 'authenticated',
}

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json()
    const validated = qrProtectionSchema.parse(body)

    await prisma.integration.upsert({
      where: { name: 'qr_protection' },
      update: {
        enabled: validated.enabled,
        config: JSON.stringify(AUTHENTICATED_QR_CONFIG),
      },
      create: {
        name: 'qr_protection',
        enabled: validated.enabled,
        config: JSON.stringify(AUTHENTICATED_QR_CONFIG),
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Failed to save QR Protection config:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input data' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to save QR Protection configuration' }, { status: 500 })
  }
}
