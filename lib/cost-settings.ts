export const COST_SETTINGS_INTEGRATION_NAME = 'costs_currency'
export const DEFAULT_COST_SETTINGS = { enabled: true, currency: 'EUR' } as const
export type CostSettings = { enabled: boolean; currency: string }

export function normalizeCostSettings(value: unknown): CostSettings {
  const config = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const currency = typeof config.currency === 'string' && /^[A-Z]{3}$/.test(config.currency.toUpperCase())
    ? config.currency.toUpperCase()
    : DEFAULT_COST_SETTINGS.currency
  return { enabled: config.enabled !== false, currency }
}
