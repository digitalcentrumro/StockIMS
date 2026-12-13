import { prisma } from '@/lib/prisma'
import {
  COST_SETTINGS_INTEGRATION_NAME,
  DEFAULT_COST_SETTINGS,
  normalizeCostSettings,
  type CostSettings,
} from '@/lib/cost-settings'

export async function getCostSettings(): Promise<CostSettings> {
  const integration = await prisma.integration
    .findUnique({ where: { name: COST_SETTINGS_INTEGRATION_NAME } })
    .catch(() => null)
  if (!integration) return { ...DEFAULT_COST_SETTINGS }
  try {
    return normalizeCostSettings({ ...JSON.parse(integration.config || '{}'), enabled: integration.enabled })
  } catch {
    return { ...DEFAULT_COST_SETTINGS }
  }
}
