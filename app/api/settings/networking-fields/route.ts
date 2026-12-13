import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { requireAuth, requireOwner } from '@/lib/permissions'
import { DEFAULT_NETWORKING_FIELD_SETTINGS, normalizeNetworkingFieldSettings } from '@/lib/networking-fields'
import { createRouteErrorResponse } from '@/lib/error-handler'

const INTEGRATION_NAME = 'networking_fields'

export async function GET() {
  try {
    await requireAuth()
    const integration = await prisma.integration.findUnique({ where: { name: INTEGRATION_NAME } })
    const parsed = integration?.config ? JSON.parse(integration.config) : DEFAULT_NETWORKING_FIELD_SETTINGS
    return NextResponse.json({ settings: normalizeNetworkingFieldSettings(parsed) })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to load networking fields')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const permissions = await requireOwner()
    const settings = normalizeNetworkingFieldSettings(await request.json())
    const integration = await prisma.integration.upsert({
      where: { name: INTEGRATION_NAME },
      update: { enabled: true, config: JSON.stringify(settings) },
      create: { name: INTEGRATION_NAME, enabled: true, config: JSON.stringify(settings) },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Integration',
      entityId: integration.id,
      details: {
        name: INTEGRATION_NAME,
        enabledFields: Object.entries(settings).flatMap(([key, enabled]) => enabled ? [key] : []),
      },
    })
    return NextResponse.json({ settings })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to save networking fields')
  }
}
