import {
  DEFAULT_TICKET_FIELD_USAGE,
  TICKET_SETTINGS_INTEGRATION_NAME,
  type TicketSettingsConfig,
} from './ticket-settings'

export const DEMO_TICKET_SETTINGS: TicketSettingsConfig = {
  platform: 'jira',
  urlTemplate: 'https://yourcompany.atlassian.net/browse/{ticket}',
  ticketNumberLength: 6,
  onboardingFormat: 'REQ-XXXXXX',
  offboardingFormat: 'REQ-XXXXXX',
  requestFormat: 'REQ-XXXXXX',
  purchaseFormat: 'PUR-XXXXXX',
  fieldUsage: { ...DEFAULT_TICKET_FIELD_USAGE },
}

export const DEMO_TICKET_SETTINGS_INTEGRATION = {
  name: TICKET_SETTINGS_INTEGRATION_NAME,
  enabled: true,
  config: JSON.stringify(DEMO_TICKET_SETTINGS),
} as const
