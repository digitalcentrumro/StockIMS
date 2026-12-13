import { NextRequest, NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { requirePermissionKey } from '@/lib/permissions'
import { getStockyConfig, setStockyUserAccess } from '@/lib/stocky'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'

const updateStockyAccessSchema = z.object({
  enabled: z.boolean(),
})

export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params

  try {
    await requirePermissionKey('manage.users')
    const config = await getStockyConfig()

    return NextResponse.json({
      enabled: config.allowedUserIds.includes(params.id),
      configured: Boolean(config.apiKey && config.baseUrl && config.model),
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch Stocky access' },
      { status: error instanceof Error && error.message.startsWith('Forbidden') ? 403 : 500 },
    )
  }
}

export async function PUT(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params

  try {
    const permissions = await requirePermissionKey('manage.users')
    const body = await request.json()
    const data = updateStockyAccessSchema.parse(body)

    const user = await prisma.user.findUnique({
      where: { id: params.id },
      select: { id: true, username: true },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    await setStockyUserAccess(params.id, data.enabled)

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'User',
      entityId: params.id,
      details: {
        username: user.username,
        stockyAccess: data.enabled,
      },
    })

    return NextResponse.json({ success: true, enabled: data.enabled })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.errors }, { status: 400 })
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update Stocky access' },
      { status: error instanceof Error && error.message.startsWith('Forbidden') ? 403 : 500 },
    )
  }
}
