import { prisma } from '@/lib/prisma'
import {
  categoryEventEnabled,
  isCategoryEnabled,
  normalizeNotificationSettings,
  type NotificationCategory,
  type WatchableAssetEntity,
} from '@/lib/notification-preferences'
import { getUserNetworkingOfficePermissions } from '@/lib/permissions'

export type NotificationType =
  | 'EQUIPMENT_ADDED'
  | 'LICENSE_ADDED'
  | 'LICENSE_EXPIRING'
  | 'EMPLOYEE_EQUIPMENT_ASSIGNED'
  | 'EMPLOYEE_UPDATED'
  | 'EMPLOYEE_DEACTIVATED'
  | 'EMPLOYEE_NOTE_ADDED'
  | 'EMPLOYEE_NOTE_DELETED'
  | 'EMPLOYEE_DOCUMENT_ADDED'
  | 'EMPLOYEE_EQUIPMENT_TRANSFERRED'
  | 'EMPLOYEE_EQUIPMENT_RECOVERED'
  | 'EQUIPMENT_LIFECYCLE_ALERT'
  | 'OFFICE_EQUIPMENT_TRANSFERRED'
  | 'NEW_ONBOARD'
  | 'NEW_OFFBOARD'
  | 'ASSET_TRANSFERRED'
  | 'ASSET_RECOVERED'
  | 'ASSET_LIFECYCLE_ENDS'
  | 'ASSET_INSTALLED'
  | 'LICENSE_ASSIGNED'
  | 'LICENSE_EXPIRED'
  | 'NETWORKING_CHANGED'
  | 'INVENTORY_CHANGED'

interface CreateNotificationParams {
  userId: string
  type: NotificationType | string
  title: string
  message: string
  entity?: string
  entityId?: string
  actorUserId?: string | null
  actorName?: string | null
  dedupeKey?: string | null
  metadata?: Record<string, any>
}

interface NotificationEventParams extends Omit<CreateNotificationParams, 'userId'> {
  categories: NotificationCategory[]
  officeId?: string | null
}

interface UserWithSettings {
  id: string
  notificationSettings: string | null
}

const legacyTypeToCategory: Partial<Record<NotificationType, NotificationCategory>> = {
  EQUIPMENT_ADDED: 'OFFICE_ALERTS',
  EMPLOYEE_EQUIPMENT_ASSIGNED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_UPDATED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_DEACTIVATED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_NOTE_ADDED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_NOTE_DELETED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_DOCUMENT_ADDED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_EQUIPMENT_TRANSFERRED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_EQUIPMENT_RECOVERED: 'TRACKED_EMPLOYEES',
  EQUIPMENT_LIFECYCLE_ALERT: 'ASSETS_ALERTS',
  LICENSE_EXPIRING: 'LICENSES_ALERTS',
  OFFICE_EQUIPMENT_TRANSFERRED: 'OFFICE_ALERTS',
  INVENTORY_CHANGED: 'OFFICE_ALERTS',
}

const licenseEventByType: Partial<Record<NotificationType, string>> = {
  LICENSE_EXPIRING: 'expiring7Days',
  LICENSE_EXPIRED: 'expired',
  LICENSE_ASSIGNED: 'assigned',
}

const assetEventByType: Partial<Record<NotificationType, string>> = {
  ASSET_TRANSFERRED: 'transfers',
  EMPLOYEE_EQUIPMENT_TRANSFERRED: 'transfers',
  OFFICE_EQUIPMENT_TRANSFERRED: 'transfers',
  ASSET_RECOVERED: 'recovered',
  EMPLOYEE_EQUIPMENT_RECOVERED: 'recovered',
  ASSET_LIFECYCLE_ENDS: 'lifecycleEnds',
  EQUIPMENT_LIFECYCLE_ALERT: 'lifecycleEnds',
  ASSET_INSTALLED: 'installs',
}

function stringifyMetadata(metadata: Record<string, any> | undefined) {
  if (!metadata || Object.keys(metadata).length === 0) return null
  return JSON.stringify(metadata)
}

export async function getActorName(actorUserId?: string | null) {
  if (!actorUserId) return null
  const user = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { name: true, username: true },
  })
  return user?.name || user?.username || null
}

async function createNotification(params: CreateNotificationParams) {
  try {
    if (params.dedupeKey) {
      const existing = await prisma.notification.findFirst({
        where: {
          userId: params.userId,
          dedupeKey: params.dedupeKey,
        },
        select: { id: true },
      })
      if (existing) return null
    }

    return await prisma.notification.create({
      data: {
        userId: params.userId,
        type: params.type,
        title: params.title,
        message: params.message,
        entity: params.entity,
        entityId: params.entityId,
        actorUserId: params.actorUserId || null,
        actorName: params.actorName || null,
        dedupeKey: params.dedupeKey || null,
        metadata: stringifyMetadata(params.metadata),
      },
    })
  } catch (error) {
    console.error('Failed to create notification:', error)
    return null
  }
}

function trackedEmployeeEnabled(user: UserWithSettings, hasTrackedEmployees = false) {
  const settings = normalizeNotificationSettings(user.notificationSettings, { hasTrackedEmployees })
  return isCategoryEnabled(settings, 'TRACKED_EMPLOYEES')
}

function newEmployeeEventEnabled(user: UserWithSettings, category: 'NEW_ONBOARDS' | 'NEW_OFFBOARDS', officeId?: string | null) {
  const settings = normalizeNotificationSettings(user.notificationSettings)
  const categorySetting = settings.categories[category]
  if (!categorySetting.enabled) return false
  if (categorySetting.scope === 'ALL') return true
  return Boolean(officeId && categorySetting.officeIds?.includes(officeId))
}

function officeEventEnabled(user: UserWithSettings, event: string, officeId?: string | null) {
  if (!officeId) return false
  const settings = normalizeNotificationSettings(user.notificationSettings)
  const category = settings.categories.OFFICE_ALERTS
  if (!category.enabled || !category.officeIds?.includes(officeId)) return false
  return category.events?.[event] !== false
}

function licenseEventEnabled(user: UserWithSettings, event: string) {
  const settings = normalizeNotificationSettings(user.notificationSettings)
  return categoryEventEnabled(settings, 'LICENSES_ALERTS', event)
}

function networkingEventEnabled(user: UserWithSettings, event: string) {
  const settings = normalizeNotificationSettings(user.notificationSettings)
  return categoryEventEnabled(settings, 'NETWORKING_ALERTS', event)
}

function assetEventEnabled(user: UserWithSettings, input: { entity: WatchableAssetEntity; entityId: string; event: string }) {
  const settings = normalizeNotificationSettings(user.notificationSettings)
  if (!categoryEventEnabled(settings, 'ASSETS_ALERTS', input.event)) return false
  return Boolean(settings.categories.ASSETS_ALERTS.watchedAssets?.some((asset) => asset.entity === input.entity && asset.entityId === input.entityId))
}

async function networkingOfficeAllowed(userId: string, officeId?: string | null) {
  if (!officeId) return false
  const allowedOffices = await getUserNetworkingOfficePermissions(userId)
  return allowedOffices.includes(officeId)
}

function notificationWithCategories(params: NotificationEventParams, categories: NotificationCategory[]) {
  return {
    ...params,
    metadata: {
      ...(params.metadata || {}),
      matchedCategories: categories,
    },
    dedupeKey: params.dedupeKey || `${params.type}:${params.entity || 'none'}:${params.entityId || 'none'}:${categories.sort().join(',')}`,
  }
}

export async function createNotificationsForTrackingUsers(
  employeeId: string,
  params: Omit<CreateNotificationParams, 'userId'>,
) {
  try {
    const trackingUsers = await prisma.employeeTracking.findMany({
      where: { employeeId },
      include: {
        user: {
          select: { id: true, notificationSettings: true },
        },
      },
    })

    if (trackingUsers.length === 0) return []

    const notifications = await Promise.all(
      trackingUsers.map(async (tracking) => {
        if (!trackedEmployeeEnabled(tracking.user, true)) return null
        return createNotification({
          ...params,
          userId: tracking.userId,
          dedupeKey: params.dedupeKey || `${params.type}:tracked:${employeeId}:${params.entity || 'Employee'}:${params.entityId || employeeId}`,
          metadata: {
            ...(params.metadata || {}),
            employeeId,
            matchedCategories: ['TRACKED_EMPLOYEES'],
          },
        })
      }),
    )

    return notifications.filter((n): n is NonNullable<typeof n> => n !== null)
  } catch (error) {
    console.error('Failed to create notifications for tracking users:', error)
    return []
  }
}

export async function createNotificationsForAllUsers(params: Omit<CreateNotificationParams, 'userId'> & { officeId?: string | null }) {
  try {
    const users = await prisma.user.findMany({
      select: { id: true, notificationSettings: true },
    })
    const category = legacyTypeToCategory[params.type as NotificationType]
    const notifications = await Promise.all(
      users.map(async (user) => {
        if (!category) return null
        const settings = normalizeNotificationSettings(user.notificationSettings)
        if (!isCategoryEnabled(settings, category)) return null

        if (category === 'LICENSES_ALERTS') {
          const event = licenseEventByType[params.type as NotificationType]
          if (!event || !licenseEventEnabled(user, event)) return null
        }

        if (category === 'OFFICE_ALERTS') {
          if (!officeEventEnabled(user, 'inventoryChanges', params.officeId)) return null
        }

        if (category === 'ASSETS_ALERTS') {
          const event = assetEventByType[params.type as NotificationType]
          if (!event || !params.entity || !params.entityId) return null
          if (!assetEventEnabled(user, { entity: params.entity as WatchableAssetEntity, entityId: params.entityId, event })) return null
        }

        return createNotification({
          ...notificationWithCategories({ ...params, categories: [category] }, [category]),
          userId: user.id,
        })
      }),
    )

    return notifications.filter((n): n is NonNullable<typeof n> => n !== null)
  } catch (error) {
    console.error('Failed to create notifications for all users:', error)
    return []
  }
}

export async function createNewEmployeeNotifications(input: {
  employeeId: string
  employeeName: string
  officeId: string
  actorUserId?: string | null
  actorName?: string | null
  kind: 'onboard' | 'offboard'
  message: string
}) {
  const users = await prisma.user.findMany({ select: { id: true, notificationSettings: true } })
  const category = input.kind === 'onboard' ? 'NEW_ONBOARDS' : 'NEW_OFFBOARDS'
  const officeEvent = input.kind === 'onboard' ? 'onboardings' : 'offboardings'
  const type: NotificationType = input.kind === 'onboard' ? 'NEW_ONBOARD' : 'NEW_OFFBOARD'
  const title = input.kind === 'onboard' ? `New onboard: ${input.employeeName}` : `New offboard: ${input.employeeName}`

  const notifications = await Promise.all(users.map(async (user) => {
    const matchedCategories: NotificationCategory[] = []
    if (newEmployeeEventEnabled(user, category, input.officeId)) matchedCategories.push(category)
    if (officeEventEnabled(user, officeEvent, input.officeId)) matchedCategories.push('OFFICE_ALERTS')
    if (matchedCategories.length === 0) return null

    return createNotification({
      userId: user.id,
      type,
      title,
      message: input.message,
      entity: 'Employee',
      entityId: input.employeeId,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
      dedupeKey: `${type}:${input.employeeId}`,
      metadata: {
        employeeId: input.employeeId,
        officeId: input.officeId,
        matchedCategories,
      },
    })
  }))

  return notifications.filter((n): n is NonNullable<typeof n> => n !== null)
}

export async function createAssetAlertNotifications(input: {
  entity: WatchableAssetEntity
  entityId: string
  label: string
  officeId?: string | null
  event: keyof typeof assetEventByType | string
  type: NotificationType
  title: string
  message: string
  actorUserId?: string | null
  actorName?: string | null
  dedupeKey?: string | null
  metadata?: Record<string, any>
}) {
  const users = await prisma.user.findMany({ select: { id: true, notificationSettings: true } })
  const assetEvent = assetEventByType[input.type] || input.event
  const notifications = await Promise.all(users.map(async (user) => {
    const matchedCategories: NotificationCategory[] = []
    if (assetEventEnabled(user, { entity: input.entity, entityId: input.entityId, event: assetEvent })) {
      matchedCategories.push('ASSETS_ALERTS')
    }
    if (officeEventEnabled(user, 'inventoryChanges', input.officeId)) {
      matchedCategories.push('OFFICE_ALERTS')
    }
    if (matchedCategories.length === 0) return null

    return createNotification({
      userId: user.id,
      type: input.type,
      title: input.title,
      message: input.message,
      entity: input.entity,
      entityId: input.entityId,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
      dedupeKey: input.dedupeKey || `${input.type}:${input.entity}:${input.entityId}:${Date.now()}`,
      metadata: {
        ...(input.metadata || {}),
        label: input.label,
        officeId: input.officeId,
        matchedCategories,
      },
    })
  }))

  return notifications.filter((n): n is NonNullable<typeof n> => n !== null)
}

export async function createOfficeInventoryChangeNotifications(input: {
  officeId: string
  entity: string
  entityId: string
  title: string
  message: string
  actorUserId?: string | null
  actorName?: string | null
  dedupeKey?: string | null
  metadata?: Record<string, any>
}) {
  const users = await prisma.user.findMany({ select: { id: true, notificationSettings: true } })
  const notifications = await Promise.all(users.map(async (user) => {
    if (!officeEventEnabled(user, 'inventoryChanges', input.officeId)) return null

    return createNotification({
      userId: user.id,
      type: 'INVENTORY_CHANGED',
      title: input.title,
      message: input.message,
      entity: input.entity,
      entityId: input.entityId,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
      dedupeKey: input.dedupeKey || `INVENTORY_CHANGED:${input.entity}:${input.entityId}:${Date.now()}`,
      metadata: {
        ...(input.metadata || {}),
        officeId: input.officeId,
        matchedCategories: ['OFFICE_ALERTS'],
      },
    })
  }))

  return notifications.filter((n): n is NonNullable<typeof n> => n !== null)
}

export async function createLicenseAlertNotifications(input: {
  event: 'expiring7Days' | 'expired' | 'assigned'
  licenseId: string
  title: string
  message: string
  actorUserId?: string | null
  actorName?: string | null
  employeeId?: string | null
  employeeOfficeId?: string | null
  metadata?: Record<string, any>
}) {
  const users = await prisma.user.findMany({ select: { id: true, notificationSettings: true } })
  const type: NotificationType = input.event === 'assigned' ? 'LICENSE_ASSIGNED' : input.event === 'expired' ? 'LICENSE_EXPIRED' : 'LICENSE_EXPIRING'
  const notifications = await Promise.all(users.map(async (user) => {
    const matchedCategories: NotificationCategory[] = []
    if (licenseEventEnabled(user, input.event)) matchedCategories.push('LICENSES_ALERTS')
    if (input.employeeOfficeId && officeEventEnabled(user, 'inventoryChanges', input.employeeOfficeId)) {
      matchedCategories.push('OFFICE_ALERTS')
    }
    if (matchedCategories.length === 0) return null

    return createNotification({
      userId: user.id,
      type,
      title: input.title,
      message: input.message,
      entity: 'License',
      entityId: input.licenseId,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
      dedupeKey: `${type}:${input.licenseId}:${input.employeeId || 'none'}`,
      metadata: {
        ...(input.metadata || {}),
        employeeId: input.employeeId,
        employeeOfficeId: input.employeeOfficeId,
        matchedCategories,
      },
    })
  }))

  return notifications.filter((n): n is NonNullable<typeof n> => n !== null)
}

export async function createNetworkingAlertNotifications(input: {
  event: 'statusChanges' | 'connectionChanges' | 'ipChanges' | 'macChanges' | 'officeChanges'
  networkingEquipmentId: string
  officeId: string
  title: string
  message: string
  actorUserId?: string | null
  actorName?: string | null
  metadata?: Record<string, any>
}) {
  const users = await prisma.user.findMany({ select: { id: true, notificationSettings: true } })
  const notifications = await Promise.all(users.map(async (user) => {
    const matchedCategories: NotificationCategory[] = []
    const hasNetworkingAccess = await networkingOfficeAllowed(user.id, input.officeId)
    if (!hasNetworkingAccess) return null
    if (networkingEventEnabled(user, input.event)) matchedCategories.push('NETWORKING_ALERTS')
    if (officeEventEnabled(user, 'networkingChanges', input.officeId)) matchedCategories.push('OFFICE_ALERTS')
    if (matchedCategories.length === 0) return null

    return createNotification({
      userId: user.id,
      type: 'NETWORKING_CHANGED',
      title: input.title,
      message: input.message,
      entity: 'NetworkingEquipment',
      entityId: input.networkingEquipmentId,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
      dedupeKey: `NETWORKING_CHANGED:${input.event}:${input.networkingEquipmentId}:${Date.now()}`,
      metadata: {
        ...(input.metadata || {}),
        officeId: input.officeId,
        networkingEvent: input.event,
        matchedCategories,
      },
    })
  }))

  return notifications.filter((n): n is NonNullable<typeof n> => n !== null)
}
