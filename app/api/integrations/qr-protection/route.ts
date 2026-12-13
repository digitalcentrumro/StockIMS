import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, isOwner, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { z } from 'zod'

const qrProtectionConfigSchema = z.object({
  enabled: z.boolean(),
})

export async function GET() {
  try {
    const permissions = await requirePermissionKey('manage.integrations')
    
    const integration = await prisma.integration.findUnique({
      where: { name: 'qr_protection' },
    })

    if (!integration) {
      // Return default configuration
      return NextResponse.json({
        enabled: true,
        lastChanged: null,
      })
    }

    return NextResponse.json({
      enabled: integration.enabled,
      lastChanged: integration.updatedAt,
    })
  } catch (error: any) {
    console.error('Error fetching QR Protection config:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to fetch QR Protection configuration' },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requireAuth()
    
    // Only Owners can configure QR Protection
    if (!isOwner(permissions)) {
      return NextResponse.json({ error: 'Forbidden: Owner access required' }, { status: 403 })
    }

    const body = await req.json()
    const data = qrProtectionConfigSchema.parse(body)

    // Create or update integration
    const integration = await prisma.integration.upsert({
      where: { name: 'qr_protection' },
      create: {
        name: 'qr_protection',
        enabled: data.enabled,
        config: JSON.stringify({ mode: 'authenticated' }),
      },
      update: {
        enabled: data.enabled,
        config: JSON.stringify({ mode: 'authenticated' }),
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Integration',
      entityId: integration.id,
      details: {
        name: 'qr_protection',
        integration: 'qr_protection',
        enabled: data.enabled,
        accessMode: 'authenticated',
      },
    })

    return NextResponse.json({
      success: true,
      enabled: integration.enabled,
      lastChanged: integration.updatedAt,
    })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors }, { status: 400 })
    }
    console.error('Error updating QR Protection config:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to update QR Protection configuration' },
      { status: 500 }
    )
  }
}

export async function PUT() {
  return NextResponse.json(
    { error: 'PIN verification is no longer supported. QR codes require authenticated application access.' },
    { status: 410 }
  )
}
