export const NOTIFICATION_CATEGORIES = [
  'TRACKED_EMPLOYEES',
  'NEW_ONBOARDS',
  'NEW_OFFBOARDS',
  'ASSETS_ALERTS',
  'INVENTORY_ALERTS',
  'LICENSES_ALERTS',
  'NETWORKING_ALERTS',
  'OFFICE_ALERTS',
] as const

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]
export type NotificationScope = 'ALL' | 'SELECTED'
export type WatchableAssetEntity = 'Equipment' | 'InventoryAccessory' | 'InventoryComponent'

export interface WatchedAsset {
  entity: WatchableAssetEntity
  entityId: string
  label: string
  officeId?: string | null
  identifier?: string | null
}

export interface NotificationCategorySetting {
  enabled: boolean
  scope?: NotificationScope
  officeIds?: string[]
  watchedAssets?: WatchedAsset[]
  events?: Record<string, boolean>
}

export interface NotificationSettingsV2 {
  version: 2
  categories: Record<NotificationCategory, NotificationCategorySetting>
}

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  TRACKED_EMPLOYEES: 'Tracked Employees',
  NEW_ONBOARDS: 'New Onboards',
  NEW_OFFBOARDS: 'New Offboards',
  ASSETS_ALERTS: 'Assets Alerts',
  INVENTORY_ALERTS: 'Inventory Stock Alerts',
  LICENSES_ALERTS: 'Licenses Alerts',
  NETWORKING_ALERTS: 'Networking Alerts',
  OFFICE_ALERTS: 'Office Alerts',
}

export const LICENSE_ALERT_EVENTS = {
  expiring7Days: 'Expiring in the next 7 days',
  expired: 'Expired',
  assigned: 'Assigned to an employee',
} as const

export const NETWORKING_ALERT_EVENTS = {
  statusChanges: 'Status changes',
  connectionChanges: 'Connected or disconnected',
  ipChanges: 'IP changes',
  macChanges: 'MAC changes',
  officeChanges: 'Office changes',
} as const

export const OFFICE_ALERT_EVENTS = {
  onboardings: 'Onboardings',
  offboardings: 'Offboardings',
  inventoryChanges: 'Inventory changes',
  networkingChanges: 'Networking changes',
} as const

export const ASSET_ALERT_EVENTS = {
  transfers: 'Transferred',
  recovered: 'Recovered or returned',
  lifecycleEnds: 'Lifecycle ends',
  installs: 'Installed or uninstalled',
} as const

export const INVENTORY_ALERT_EVENTS = {
  consumableStockLow: 'Consumable stock is low',
  accessoryStockLow: 'Accessory stock is low',
  componentStockLow: 'Component stock is low',
} as const

const legacyTrackedTypes = [
  'EMPLOYEE_EQUIPMENT_ASSIGNED',
  'EMPLOYEE_UPDATED',
  'EMPLOYEE_DEACTIVATED',
  'EMPLOYEE_NOTE_ADDED',
  'EMPLOYEE_NOTE_DELETED',
  'EMPLOYEE_EQUIPMENT_TRANSFERRED',
  'EMPLOYEE_EQUIPMENT_RECOVERED',
]

function allDisabled<T extends Record<string, string>>(events: T) {
  return Object.fromEntries(Object.keys(events).map((key) => [key, false]))
}

export function defaultNotificationSettingsV2(_input: { hasTrackedEmployees?: boolean } = {}): NotificationSettingsV2 {
  return {
    version: 2,
    categories: {
      TRACKED_EMPLOYEES: {
        enabled: false,
      },
      NEW_ONBOARDS: {
        enabled: false,
        scope: 'SELECTED',
        officeIds: [],
      },
      NEW_OFFBOARDS: {
        enabled: false,
        scope: 'SELECTED',
        officeIds: [],
      },
      ASSETS_ALERTS: {
        enabled: false,
        watchedAssets: [],
        events: allDisabled(ASSET_ALERT_EVENTS),
      },
      INVENTORY_ALERTS: {
        enabled: false,
        events: allDisabled(INVENTORY_ALERT_EVENTS),
      },
      LICENSES_ALERTS: {
        enabled: false,
        events: allDisabled(LICENSE_ALERT_EVENTS),
      },
      NETWORKING_ALERTS: {
        enabled: false,
        events: allDisabled(NETWORKING_ALERT_EVENTS),
      },
      OFFICE_ALERTS: {
        enabled: false,
        officeIds: [],
        events: allDisabled(OFFICE_ALERT_EVENTS),
      },
    },
  }
}

function parseSettings(raw: string | null | undefined) {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function isCategory(value: string): value is NotificationCategory {
  return NOTIFICATION_CATEGORIES.includes(value as NotificationCategory)
}

function uniqueStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.trim().length > 0))]
}

function normalizeEvents(current: Record<string, boolean> | undefined, allowed: Record<string, string>) {
  const defaults = allDisabled(allowed)
  if (!current || typeof current !== 'object') return defaults
  return Object.fromEntries(
    Object.keys(defaults).map((key) => [key, typeof current[key] === 'boolean' ? current[key] : defaults[key]]),
  )
}

function normalizeWatchedAssets(values: unknown): WatchedAsset[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  const assets: WatchedAsset[] = []

  for (const value of values) {
    if (!value || typeof value !== 'object') continue
    const asset = value as Partial<WatchedAsset>
    if (!asset.entity || !asset.entityId || !asset.label) continue
    if (!['Equipment', 'InventoryAccessory', 'InventoryComponent'].includes(asset.entity)) continue
    const key = `${asset.entity}:${asset.entityId}`
    if (seen.has(key)) continue
    seen.add(key)
    assets.push({
      entity: asset.entity,
      entityId: asset.entityId,
      label: asset.label,
      officeId: asset.officeId || null,
      identifier: asset.identifier || null,
    })
  }

  return assets
}

function normalizeV2Settings(raw: any, defaults: NotificationSettingsV2): NotificationSettingsV2 {
  const categories = { ...defaults.categories }
  const rawCategories = raw?.categories && typeof raw.categories === 'object' ? raw.categories : {}

  for (const category of NOTIFICATION_CATEGORIES) {
    const current = rawCategories[category] || {}
    categories[category] = {
      ...categories[category],
      enabled: typeof current.enabled === 'boolean' ? current.enabled : categories[category].enabled,
    }
  }

  categories.NEW_ONBOARDS.scope = currentScope(rawCategories.NEW_ONBOARDS?.scope)
  categories.NEW_ONBOARDS.officeIds = uniqueStrings(rawCategories.NEW_ONBOARDS?.officeIds)
  categories.NEW_OFFBOARDS.scope = currentScope(rawCategories.NEW_OFFBOARDS?.scope)
  categories.NEW_OFFBOARDS.officeIds = uniqueStrings(rawCategories.NEW_OFFBOARDS?.officeIds)

  categories.ASSETS_ALERTS.watchedAssets = normalizeWatchedAssets(rawCategories.ASSETS_ALERTS?.watchedAssets)
  categories.ASSETS_ALERTS.events = normalizeEvents(rawCategories.ASSETS_ALERTS?.events, ASSET_ALERT_EVENTS)
  categories.INVENTORY_ALERTS.events = normalizeEvents(rawCategories.INVENTORY_ALERTS?.events, INVENTORY_ALERT_EVENTS)
  categories.LICENSES_ALERTS.events = normalizeEvents(rawCategories.LICENSES_ALERTS?.events, LICENSE_ALERT_EVENTS)
  categories.NETWORKING_ALERTS.events = normalizeEvents(rawCategories.NETWORKING_ALERTS?.events, NETWORKING_ALERT_EVENTS)
  categories.OFFICE_ALERTS.officeIds = uniqueStrings(rawCategories.OFFICE_ALERTS?.officeIds)
  categories.OFFICE_ALERTS.events = normalizeEvents(rawCategories.OFFICE_ALERTS?.events, OFFICE_ALERT_EVENTS)

  return { version: 2, categories }
}

function currentScope(scope: unknown): NotificationScope {
  return scope === 'ALL' ? 'ALL' : 'SELECTED'
}

function migrateLegacySettings(raw: Record<string, unknown>, defaults: NotificationSettingsV2) {
  const settings = defaultNotificationSettingsV2({ hasTrackedEmployees: defaults.categories.TRACKED_EMPLOYEES.enabled })
  const trackedSettingExists = legacyTrackedTypes.some((type) => typeof raw[type] === 'boolean')
  if (trackedSettingExists) {
    settings.categories.TRACKED_EMPLOYEES.enabled = legacyTrackedTypes.some((type) => raw[type] !== false)
  }
  return settings
}

export function normalizeNotificationSettings(
  rawSettings: string | null | undefined,
  input: { hasTrackedEmployees?: boolean } = {},
): NotificationSettingsV2 {
  const defaults = defaultNotificationSettingsV2(input)
  const parsed = parseSettings(rawSettings)
  if (!parsed || typeof parsed !== 'object') return defaults
  if (parsed.version === 2) return normalizeV2Settings(parsed, defaults)
  return migrateLegacySettings(parsed, defaults)
}

export function serializeNotificationSettings(settings: NotificationSettingsV2) {
  return JSON.stringify(normalizeV2Settings(settings, defaultNotificationSettingsV2()))
}

export function isNotificationCategory(value: string): value is NotificationCategory {
  return isCategory(value)
}

export function isCategoryEnabled(settings: NotificationSettingsV2, category: NotificationCategory) {
  return settings.categories[category]?.enabled !== false
}

export function categoryEventEnabled(settings: NotificationSettingsV2, category: NotificationCategory, event: string) {
  const categorySetting = settings.categories[category]
  if (!categorySetting?.enabled) return false
  return categorySetting.events?.[event] !== false
}
