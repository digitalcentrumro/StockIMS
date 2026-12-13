import { prisma } from '@/lib/prisma'

const NOTIFICATION_CHANNEL_KEYS = ['inApp', 'email', 'slack', 'teams'] as const
export type NotificationRouteChannel = (typeof NOTIFICATION_CHANNEL_KEYS)[number]

export type NotificationEventCategory = 'critical' | 'licenses' | 'equipment' | 'employees' | 'inventory'

export interface NotificationEventDefinition {
  key: string
  category: NotificationEventCategory
  label: string
  description: string
  severity: 'CRITICAL' | 'WARNING' | 'INFO'
  defaultChannels: Record<NotificationRouteChannel, boolean>
  defaultSettings?: Record<string, number | string | boolean>
}

const critical = { inApp: true, email: true, slack: true, teams: true }
const important = { inApp: true, email: true, slack: true, teams: true }
const informational = { inApp: true, email: false, slack: false, teams: false }

export const NOTIFICATION_EVENT_CATALOG: NotificationEventDefinition[] = [
  { key: 'backup_failed', category: 'critical', label: 'Backup failed', description: 'A backup could not be created.', severity: 'CRITICAL', defaultChannels: critical },
  { key: 'backup_verification_failed', category: 'critical', label: 'Backup verification failed', description: 'A created backup did not pass integrity verification.', severity: 'CRITICAL', defaultChannels: critical },
  { key: 'backup_restore_failed', category: 'critical', label: 'Backup restoration failed', description: 'A requested database restoration could not be completed.', severity: 'CRITICAL', defaultChannels: critical },
  { key: 'import_failed', category: 'critical', label: 'Import failed', description: 'An inventory import could not be committed.', severity: 'CRITICAL', defaultChannels: critical },
  { key: 'sync_failed', category: 'critical', label: 'MDM / directory sync failed', description: 'An Entra, Intune, or Jamf synchronization failed.', severity: 'CRITICAL', defaultChannels: critical },
  { key: 'storage_unavailable', category: 'critical', label: 'Storage unavailable', description: 'Configured local or object storage could not be accessed.', severity: 'CRITICAL', defaultChannels: critical },
  { key: 'health_degraded', category: 'critical', label: 'Database / health degradation', description: 'Application health or database latency crossed the configured threshold.', severity: 'CRITICAL', defaultChannels: critical, defaultSettings: { latencyMs: 1500, consecutiveFailures: 3 } },
  { key: 'service_recovered', category: 'critical', label: 'Service recovered', description: 'A previously degraded monitored dependency recovered.', severity: 'INFO', defaultChannels: critical },

  { key: 'license_expiring_30', category: 'licenses', label: 'Expiring in 30 days', description: 'A license enters its 30-day renewal window.', severity: 'INFO', defaultChannels: informational },
  { key: 'license_expiring_7', category: 'licenses', label: 'Expiring in 7 days', description: 'A license enters its urgent 7-day renewal window.', severity: 'WARNING', defaultChannels: important },
  { key: 'license_expired', category: 'licenses', label: 'Expired', description: 'A license passed its expiration date.', severity: 'CRITICAL', defaultChannels: important },
  { key: 'license_renewal_required', category: 'licenses', label: 'Renewal required', description: 'A license is explicitly marked as requiring renewal.', severity: 'WARNING', defaultChannels: important },
  { key: 'license_no_seats', category: 'licenses', label: 'No seats available', description: 'Every available license record for a product is assigned.', severity: 'WARNING', defaultChannels: informational },

  { key: 'lifecycle_review', category: 'equipment', label: 'Lifecycle review required', description: 'Equipment passed the configured lifecycle window.', severity: 'WARNING', defaultChannels: informational, defaultSettings: { lifecycleYears: 4 } },
  { key: 'assignment_inconsistency', category: 'equipment', label: 'Assignment inconsistency', description: 'Equipment assignment data contradicts its inventory status.', severity: 'WARNING', defaultChannels: important },

  { key: 'former_employee_equipment_24h', category: 'employees', label: 'Former employee still has equipment', description: 'An employee offboarded for over 24 hours still has equipment.', severity: 'CRITICAL', defaultChannels: important, defaultSettings: { graceHours: 24 } },
  { key: 'former_employee_licenses_24h', category: 'employees', label: 'Former employee still has licenses', description: 'An employee offboarded for over 24 hours still has licenses.', severity: 'CRITICAL', defaultChannels: important, defaultSettings: { graceHours: 24 } },
  { key: 'employee_started_without_equipment', category: 'employees', label: 'Start date reached without equipment', description: 'An active employee reached their start date without assigned equipment.', severity: 'WARNING', defaultChannels: informational },
  { key: 'employee_end_date_active', category: 'employees', label: 'End date reached while still active', description: 'An employee reached their end date but remains operationally active.', severity: 'WARNING', defaultChannels: important },
  { key: 'onboarding_ticket_missing', category: 'employees', label: 'Required onboarding ticket missing', description: 'The onboarding ticket is required but absent.', severity: 'WARNING', defaultChannels: informational },
  { key: 'offboarding_ticket_missing', category: 'employees', label: 'Required offboarding ticket missing', description: 'The offboarding ticket is required but absent.', severity: 'WARNING', defaultChannels: informational },

  { key: 'consumable_stock_low', category: 'inventory', label: 'Consumable stock low', description: 'Consumable quantity reached its configured minimum.', severity: 'WARNING', defaultChannels: informational },
  { key: 'accessory_stock_low', category: 'inventory', label: 'Accessory stock low', description: 'Available accessory units reached the configured threshold.', severity: 'WARNING', defaultChannels: informational, defaultSettings: { minimumAvailable: 1 } },
  { key: 'component_stock_low', category: 'inventory', label: 'Component stock low', description: 'Available component units reached the configured threshold.', severity: 'WARNING', defaultChannels: informational, defaultSettings: { minimumAvailable: 1 } },
  { key: 'network_status_inactive', category: 'inventory', label: 'Networking marked inactive / disconnected', description: 'Administrative status changed; this is not a live connectivity check.', severity: 'WARNING', defaultChannels: informational },
]

export type NotificationEventKey = (typeof NOTIFICATION_EVENT_CATALOG)[number]['key']

export interface NotificationRoutingValue {
  eventKey: string
  inApp: boolean
  email: boolean
  slack: boolean
  teams: boolean
  settings: Record<string, number | string | boolean>
}

let routingCache: { expiresAt: number; routes: NotificationRoutingValue[] } | null = null

export function eventDefinition(eventKey: string) {
  return NOTIFICATION_EVENT_CATALOG.find((event) => event.key === eventKey)
}

export function defaultRouting(event: NotificationEventDefinition): NotificationRoutingValue {
  return { eventKey: event.key, ...event.defaultChannels, settings: { ...event.defaultSettings } }
}

export async function getNotificationRouting() {
  if (routingCache && routingCache.expiresAt > Date.now()) return routingCache.routes
  const saved = await prisma.notificationRoutingSetting.findMany()
  const byKey = new Map(saved.map((route) => [route.eventKey, route]))
  const routes = NOTIFICATION_EVENT_CATALOG.map((event) => {
    const route = byKey.get(event.key)
    if (!route) return defaultRouting(event)
    let settings: Record<string, number | string | boolean> = { ...event.defaultSettings }
    try { settings = { ...settings, ...JSON.parse(route.settings) } } catch { /* defaults remain */ }
    return { eventKey: event.key, inApp: route.inApp, email: route.email, slack: route.slack, teams: route.teams, settings }
  })
  routingCache = { routes, expiresAt: Date.now() + 30_000 }
  return routes
}

export async function getEventRouting(eventKey: string) {
  const definition = eventDefinition(eventKey)
  if (!definition) throw new Error(`Unknown notification event: ${eventKey}`)
  return (await getNotificationRouting()).find((route) => route.eventKey === eventKey) || defaultRouting(definition)
}

export async function saveNotificationRouting(routes: NotificationRoutingValue[]) {
  const validKeys = new Set(NOTIFICATION_EVENT_CATALOG.map((event) => event.key))
  const updates = routes.flatMap((route) => validKeys.has(route.eventKey)
    ? [prisma.notificationRoutingSetting.upsert({
        where: { eventKey: route.eventKey },
        create: { eventKey: route.eventKey, inApp: route.inApp, email: route.email, slack: route.slack, teams: route.teams, settings: JSON.stringify(route.settings || {}) },
        update: { inApp: route.inApp, email: route.email, slack: route.slack, teams: route.teams, settings: JSON.stringify(route.settings || {}) },
      })]
    : [])
  await prisma.$transaction(updates)
  routingCache = null
  return getNotificationRouting()
}
