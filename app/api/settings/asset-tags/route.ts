import { NextRequest, NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { createRouteErrorResponse } from '@/lib/error-handler'
import { prisma } from '@/lib/prisma'
import { requireAuth, requireOwner } from '@/lib/permissions'
import { normalizeAssetTagSettings, validateAssetTagSettings } from '@/lib/asset-tag-format'
import { ASSET_TAG_SETTINGS_INTEGRATION_NAME, getAssetTagSettings } from '@/lib/asset-tag-settings'

export async function GET() {
  try {
    await requireAuth()
    return NextResponse.json({ settings: await getAssetTagSettings() })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to load asset-tag settings')
  }
}
export async function PUT(request: NextRequest) {
  try {
    const permissions = await requireOwner()
    const settings = validateAssetTagSettings(normalizeAssetTagSettings(await request.json()))
    const integration = await prisma.integration.upsert({
      where: { name: ASSET_TAG_SETTINGS_INTEGRATION_NAME },
      update: { enabled: true, config: JSON.stringify(settings) },
      create: { name: ASSET_TAG_SETTINGS_INTEGRATION_NAME, enabled: true, config: JSON.stringify(settings) },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Integration',
      entityId: integration.id,
      details: {
        name: 'Asset Tag Format',
        prefixes: settings.prefixes,
        appliesTo: 'new_asset_tags_only',
      },
    })
    return NextResponse.json({ settings })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to save asset-tag settings')
  }
}
