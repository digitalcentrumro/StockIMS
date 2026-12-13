export type TicketPlatform =
  | 'jira'
  | 'servicenow'
  | 'zendesk'
  | 'freshservice'
  | 'azure_devops'
  | 'github'
  | 'gitlab'
  | 'linear'
  | 'youtrack'
  | 'monday'
  | 'clickup'
  | 'zoho_desk'
  | 'manageengine'
  | 'custom'

export const TICKET_SETTINGS_INTEGRATION_NAME = 'ticket_settings'

export const MIN_TICKET_NUMBER_LENGTH = 1
export const MAX_TICKET_NUMBER_LENGTH = 20
export const DEFAULT_TICKET_NUMBER_LENGTH = 4

export type TicketField = 'onboarding' | 'offboarding' | 'request' | 'purchase'

export type TicketUsageKey =
  | 'onboarding.employee'
  | 'offboarding.employee'
  | 'request.assignEquipment'
  | 'request.assignLicense'
  | 'request.recoverEquipment'
  | 'request.transferEquipment'
  | 'purchase.addEquipment'
  | 'purchase.assignEquipment'

export interface TicketPlatformOption {
  value: TicketPlatform
  label: string
  urlTemplate: string
}

export interface TicketSettingsConfig {
  platform: TicketPlatform
  urlTemplate: string
  ticketNumberLength: number
  onboardingFormat: string
  offboardingFormat: string
  requestFormat: string
  purchaseFormat: string
  fieldUsage: Record<TicketUsageKey, boolean>
}

export const TICKET_PLATFORM_OPTIONS: TicketPlatformOption[] = [
  { value: 'jira', label: 'Jira / Jira Service Management', urlTemplate: 'https://yourcompany.atlassian.net/browse/{ticket}' },
  { value: 'servicenow', label: 'ServiceNow', urlTemplate: 'https://yourcompany.service-now.com/nav_to.do?uri=task.do?sysparm_query=number={ticket}' },
  { value: 'zendesk', label: 'Zendesk', urlTemplate: 'https://yourcompany.zendesk.com/agent/tickets/{ticket}' },
  { value: 'freshservice', label: 'Freshservice / Freshdesk', urlTemplate: 'https://yourcompany.freshservice.com/a/tickets/{ticket}' },
  { value: 'azure_devops', label: 'Azure DevOps Boards', urlTemplate: 'https://dev.azure.com/organization/project/_workitems/edit/{ticket}' },
  { value: 'github', label: 'GitHub Issues', urlTemplate: 'https://github.com/organization/repository/issues/{ticket}' },
  { value: 'gitlab', label: 'GitLab Issues', urlTemplate: 'https://gitlab.com/group/project/-/issues/{ticket}' },
  { value: 'linear', label: 'Linear', urlTemplate: 'https://linear.app/workspace/issue/{ticket}' },
  { value: 'youtrack', label: 'YouTrack', urlTemplate: 'https://yourcompany.youtrack.cloud/issue/{ticket}' },
  { value: 'monday', label: 'Monday.com', urlTemplate: 'https://yourcompany.monday.com/boards/board_id/pulses/{ticket}' },
  { value: 'clickup', label: 'ClickUp', urlTemplate: 'https://app.clickup.com/t/{ticket}' },
  { value: 'zoho_desk', label: 'Zoho Desk', urlTemplate: 'https://desk.zoho.com/support/yourcompany/ShowHomePage.do#Cases/dv/{ticket}' },
  { value: 'manageengine', label: 'ManageEngine ServiceDesk Plus', urlTemplate: 'https://yourcompany.example.com/WorkOrder.do?woMode=viewWO&woID={ticket}' },
  { value: 'custom', label: 'Other / Custom', urlTemplate: 'https://example.com/tickets/{ticket}' },
]

export const DEFAULT_TICKET_FIELD_USAGE: Record<TicketUsageKey, boolean> = {
  'onboarding.employee': true,
  'offboarding.employee': true,
  'request.assignEquipment': true,
  'request.assignLicense': true,
  'request.recoverEquipment': true,
  'request.transferEquipment': true,
  'purchase.addEquipment': true,
  'purchase.assignEquipment': true,
}

export const DEFAULT_TICKET_SETTINGS: TicketSettingsConfig = {
  platform: 'jira',
  urlTemplate: 'https://yourcompany.atlassian.net/browse/{ticket}',
  ticketNumberLength: DEFAULT_TICKET_NUMBER_LENGTH,
  onboardingFormat: 'REQ-XXXX',
  offboardingFormat: 'REQ-XXXX',
  requestFormat: 'REQ-XXXX',
  purchaseFormat: 'PUR-XXXX',
  fieldUsage: DEFAULT_TICKET_FIELD_USAGE,
}

export const TICKET_USAGE_LABELS: Record<TicketUsageKey, string> = {
  'onboarding.employee': 'Employee onboarding',
  'offboarding.employee': 'Employee offboarding',
  'request.assignEquipment': 'Assign equipment to employee',
  'request.assignLicense': 'Assign license to employee',
  'request.recoverEquipment': 'Recover equipment',
  'request.transferEquipment': 'Transfer equipment',
  'purchase.addEquipment': 'Add equipment / stock intake',
  'purchase.assignEquipment': 'Assign purchased equipment',
}

export function getPlatformUrlTemplate(platform: TicketPlatform): string {
  return TICKET_PLATFORM_OPTIONS.find((option) => option.value === platform)?.urlTemplate || DEFAULT_TICKET_SETTINGS.urlTemplate
}

export function normalizeTicketNumberLength(value: unknown, format?: string): number {
  const parsedValue = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim()
      ? Number(value)
      : Number.NaN
  const inferredLength = format?.match(/X+/i)?.[0].length
  const candidate = Number.isFinite(parsedValue)
    ? Math.round(parsedValue)
    : inferredLength ?? DEFAULT_TICKET_NUMBER_LENGTH

  return Math.min(MAX_TICKET_NUMBER_LENGTH, Math.max(MIN_TICKET_NUMBER_LENGTH, candidate))
}

export function applyTicketNumberLength(format: string, length: number): string {
  const normalizedLength = normalizeTicketNumberLength(length)
  const placeholder = 'X'.repeat(normalizedLength)
  const trimmedFormat = format.trim()

  if (!trimmedFormat) return placeholder
  if (/X+/i.test(trimmedFormat)) return trimmedFormat.replace(/X+/gi, placeholder)

  return `${trimmedFormat.replace(/-+$/g, '')}-${placeholder}`
}

export function normalizeTicketSettingsConfig(
  config: Partial<TicketSettingsConfig> & { baseUrl?: string; issueUrlTemplate?: string } = {},
): TicketSettingsConfig {
  const onboardingFormat = config.onboardingFormat || DEFAULT_TICKET_SETTINGS.onboardingFormat
  const offboardingFormat = config.offboardingFormat || DEFAULT_TICKET_SETTINGS.offboardingFormat
  const requestFormat = config.requestFormat || onboardingFormat || DEFAULT_TICKET_SETTINGS.requestFormat
  const purchaseFormat = config.purchaseFormat || DEFAULT_TICKET_SETTINGS.purchaseFormat
  const ticketNumberLength = normalizeTicketNumberLength(
    config.ticketNumberLength,
    requestFormat || onboardingFormat,
  )

  return {
    ...DEFAULT_TICKET_SETTINGS,
    ...config,
    urlTemplate: config.urlTemplate || config.issueUrlTemplate || config.baseUrl || DEFAULT_TICKET_SETTINGS.urlTemplate,
    ticketNumberLength,
    onboardingFormat: applyTicketNumberLength(onboardingFormat, ticketNumberLength),
    offboardingFormat: applyTicketNumberLength(offboardingFormat, ticketNumberLength),
    requestFormat: applyTicketNumberLength(requestFormat, ticketNumberLength),
    purchaseFormat: applyTicketNumberLength(purchaseFormat, ticketNumberLength),
    fieldUsage: {
      ...DEFAULT_TICKET_FIELD_USAGE,
      ...(config.fieldUsage || {}),
    },
  }
}

export function createTicketLink(ticket: string | null | undefined, urlTemplate: string | null | undefined): string | null {
  if (!ticket || !urlTemplate) return null

  const ticketUpper = ticket.toUpperCase().trim()
  if (!ticketUpper) return null

  if (urlTemplate.includes('{ticket}')) {
    return urlTemplate.replaceAll('{ticket}', encodeURIComponent(ticketUpper))
  }

  return `${urlTemplate}${ticketUpper}`
}

export function isTicketFieldEnabled(
  config: TicketSettingsConfig | null | undefined,
  usageKey: TicketUsageKey,
): boolean {
  return normalizeTicketSettingsConfig(config || {}).fieldUsage[usageKey] !== false
}
