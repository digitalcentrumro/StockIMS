import { prisma } from '@/lib/prisma'
import {
  createTicketLink as buildTicketLink,
  normalizeTicketSettingsConfig,
  TICKET_SETTINGS_INTEGRATION_NAME,
  type TicketField,
  type TicketSettingsConfig,
} from '@/lib/ticket-settings'
import { STOCKY_INTEGRATION_NAME, maskStockyConfig, normalizeStockyConfig } from '@/lib/stocky'
import { decryptConfigSecrets, maskConfigSecrets } from '@/lib/integration-secrets'

export const INTEGRATION_NAMES = [
  'azure_sso',
  TICKET_SETTINGS_INTEGRATION_NAME,
  'backups',
  'export',
  'azure_monitor',
  STOCKY_INTEGRATION_NAME,
  'email_smtp',
  'slack',
  'teams',
  'mdm_entra',
  'mdm_intune',
  'mdm_jamf',
  'onboarding_offboarding_documents',
] as const

export type IntegrationName = (typeof INTEGRATION_NAMES)[number]

export const SECRET_KEYS_BY_INTEGRATION: Partial<Record<IntegrationName, string[]>> = {
  azure_sso: ['clientSecret'],
  email_smtp: ['password'],
  slack: ['webhookUrl'],
  teams: ['webhookUrl'],
  mdm_entra: ['clientSecret'],
  mdm_intune: ['clientSecret'],
  mdm_jamf: ['clientSecret', 'apiToken'],
  stocky_ai: ['apiKey'],
}

export function getIntegrationSecretKeys(name: string) {
  return SECRET_KEYS_BY_INTEGRATION[name as IntegrationName] || []
}

export interface AzureSSOConfig {
  clientId: string
  clientSecret: string
  tenantId: string
}

export type JiraConfig = TicketSettingsConfig

export interface IntegrationConfig {
  azure_sso?: AzureSSOConfig
  ticket_settings?: JiraConfig
}

/**
 * Mask sensitive values for display in UI
 * Shows only last N characters, rest as asterisks
 */
function maskSensitiveValue(value: string | null | undefined, showLast: number = 4): string {
  if (!value || value.length === 0) return ''
  if (value.length <= showLast) return '*'.repeat(value.length)
  return '*'.repeat(Math.max(0, value.length - showLast)) + value.slice(-showLast)
}

/**
 * Get integration from database
 */
async function getIntegration(name: string) {
  return await prisma.integration.findUnique({
    where: { name },
  })
}

export async function getIntegrationConfig<T extends Record<string, any> = Record<string, any>>(name: string) {
  const integration = await getIntegration(name)
  if (!integration || !integration.config) return null

  try {
    const config = JSON.parse(integration.config) as T
    return decryptConfigSecrets(config, getIntegrationSecretKeys(name))
  } catch {
    return null
  }
}

/**
 * Check if integration is enabled
 */
export async function isIntegrationEnabled(name: string): Promise<boolean> {
  const integration = await getIntegration(name)
  if (!integration || !integration.config) return false
  
  try {
    const config = JSON.parse(integration.config)
    return integration.enabled && config && Object.keys(config).length > 0
  } catch {
    return false
  }
}

/**
 * Get custom ticket settings configuration
 */
async function getTicketSettingsConfig(): Promise<JiraConfig | null> {
  const integration = await getIntegration(TICKET_SETTINGS_INTEGRATION_NAME)
  if (!integration || !integration.config) return null
  
  try {
    return normalizeTicketSettingsConfig(JSON.parse(integration.config))
  } catch {
    return null
  }
}

/**
 * Get ticket format pattern for a specific ticket type
 */
export async function getTicketFormat(type: TicketField): Promise<string | null> {
  const config = await getTicketSettingsConfig()
  if (!config) return null
  
  switch (type) {
    case 'onboarding':
      return config.onboardingFormat || null
    case 'offboarding':
      return config.offboardingFormat || null
    case 'request':
      return config.requestFormat || null
    case 'purchase':
      return config.purchaseFormat || null
    default:
      return null
  }
}

/**
 * Get ticket URL structure
 */
export async function getTicketUrlTemplate(): Promise<string | null> {
  const config = await getTicketSettingsConfig()
  return config?.urlTemplate || null
}

/**
 * Create external ticket link
 * Returns null if ticket linking is disabled or ticket is invalid
 */
async function createTicketLink(ticket: string | null | undefined): Promise<string | null> {
  if (!ticket) return null
  
  const enabled = await isIntegrationEnabled(TICKET_SETTINGS_INTEGRATION_NAME)
  if (!enabled) return null
  
  const baseUrl = await getTicketUrlTemplate()
  if (!baseUrl) return null
  
  return buildTicketLink(ticket, baseUrl)
}

/**
 * Get integration config with sensitive values masked for UI display
 */
export async function getMaskedIntegrationConfig(name: string) {
  try {
    const integration = await getIntegration(name)
    if (!integration || !integration.config) return null
    
    const config = JSON.parse(integration.config)
    
    if (name === 'azure_sso') {
      return {
        ...config,
        clientId: maskSensitiveValue(config.clientId),
        clientSecret: maskSensitiveValue(config.clientSecret),
        tenantId: maskSensitiveValue(config.tenantId),
      }
    }

    if (name === STOCKY_INTEGRATION_NAME) {
      return maskStockyConfig(normalizeStockyConfig(config, integration.enabled))
    }

    const secretKeys = getIntegrationSecretKeys(name)
    if (secretKeys.length > 0) {
      return maskConfigSecrets(config, secretKeys)
    }
    
    // Ticket settings have no sensitive data, return as-is
    return config
  } catch (error) {
    console.error(`Error getting masked config for ${name}:`, error)
    return null
  }
}

/**
 * Convert ticket format pattern to regex pattern
 * Example: "REQ-XXXX" -> "^REQ-\\d{4}$"
 */
export function formatPatternToRegex(format: string): RegExp {
  const regexPattern = format
    .split(/(X+)/gi)
    .map((part) => /^X+$/i.test(part)
      ? `\\d{${part.length}}`
      : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('')
  return new RegExp(`^${regexPattern}$`)
}
