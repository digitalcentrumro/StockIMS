import { prisma } from '@/lib/prisma'
import { DEFAULT_ASSET_TAG_SETTINGS, normalizeAssetTagSettings, validateAssetTagSettings } from '@/lib/asset-tag-format'

export const ASSET_TAG_SETTINGS_INTEGRATION_NAME = 'asset_tag_format'

export async function getAssetTagSettings(client: any = prisma) {
  const integration = await client.integration.findUnique({
    where: { name: ASSET_TAG_SETTINGS_INTEGRATION_NAME },
    select: { config: true },
  })
  if (!integration?.config) return DEFAULT_ASSET_TAG_SETTINGS
  try {
    return validateAssetTagSettings(normalizeAssetTagSettings(JSON.parse(integration.config)))
  } catch {
    return DEFAULT_ASSET_TAG_SETTINGS
  }
}
