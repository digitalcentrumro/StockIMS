'use client'

import { useQuery } from '@tanstack/react-query'
import {
  createTicketLink,
  normalizeTicketSettingsConfig,
  TICKET_SETTINGS_INTEGRATION_NAME,
  type TicketSettingsConfig,
} from '@/lib/ticket-settings'

interface TicketSettingsHookConfig {
  enabled: boolean
  baseUrl: string | null
  urlTemplate: string | null
  settings: TicketSettingsConfig | null
}

const DISABLED_TICKET_SETTINGS: TicketSettingsHookConfig = {
  enabled: false,
  baseUrl: null,
  urlTemplate: null,
  settings: null,
}

async function fetchTicketSettingsConfig(): Promise<TicketSettingsHookConfig> {
  try {
    const response = await fetch('/api/integrations')
    if (!response.ok) {
      return DISABLED_TICKET_SETTINGS
    }

    const integrations = await response.json()
    const jiraIntegration = integrations.find((i: any) => i.name === TICKET_SETTINGS_INTEGRATION_NAME)

    if (!jiraIntegration?.enabled) {
      return DISABLED_TICKET_SETTINGS
    }

    const ticketSettings = normalizeTicketSettingsConfig(JSON.parse(jiraIntegration.config))
    return {
      enabled: true,
      baseUrl: ticketSettings.urlTemplate || null,
      urlTemplate: ticketSettings.urlTemplate || null,
      settings: ticketSettings,
    }
  } catch (error) {
    console.error('Error fetching ticket settings:', error)
    return DISABLED_TICKET_SETTINGS
  }
}

export function useTicketSettings() {
  const { data: config = DISABLED_TICKET_SETTINGS, isLoading } = useQuery({
    queryKey: ['ticket-settings'],
    queryFn: fetchTicketSettingsConfig,
  })

  return { ...config, loading: isLoading }
}

export const useJiraConfig = useTicketSettings

export function createJiraLink(ticket: string | null | undefined, baseUrl: string | null): string | null {
  return createTicketLink(ticket, baseUrl)
}
