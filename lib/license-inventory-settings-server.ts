import { prisma } from '@/lib/prisma'
import {
  DEFAULT_LICENSE_INVENTORY_SETTINGS,
  LICENSE_INVENTORY_SETTINGS_NAME,
  normalizeLicenseInventorySettings,
  type LicenseInventorySettings,
} from '@/lib/license-inventory-settings'

export async function getLicenseInventorySettings(): Promise<LicenseInventorySettings> {
  const integration = await prisma.integration
    .findUnique({ where: { name: LICENSE_INVENTORY_SETTINGS_NAME } })
    .catch(() => null)
  if (!integration) return { ...DEFAULT_LICENSE_INVENTORY_SETTINGS }
  try {
    return normalizeLicenseInventorySettings(JSON.parse(integration.config || '{}'))
  } catch {
    return { ...DEFAULT_LICENSE_INVENTORY_SETTINGS }
  }
}
