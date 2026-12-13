import { prisma } from '@/lib/prisma'
import { categoryEventEnabled, normalizeNotificationSettings } from '@/lib/notification-preferences'

/**
 * Schedule lifecycle notifications for equipment when lifecycle start date is set or updated.
 * Creates 4 scheduled notifications:
 * - 3 years from start date (1 year remaining)
 * - 3.5 years from start date (6 months remaining)
 * - 3.75 years from start date (3 months remaining)
 * - 4 years from start date (expired)
 */
export async function scheduleLifecycleNotifications(
  equipmentId: string,
  lifecycleStartDate: Date | null
) {
  if (!lifecycleStartDate) {
    // If date is removed, delete any pending lifecycle notifications
    await prisma.notification.deleteMany({
      where: {
        entity: 'Equipment',
        entityId: equipmentId,
        type: 'EQUIPMENT_LIFECYCLE_ALERT',
        scheduledFor: { not: null },
      },
    })
    return
  }

  // Delete existing scheduled notifications for this equipment
  await prisma.notification.deleteMany({
    where: {
      entity: 'Equipment',
      entityId: equipmentId,
      type: 'EQUIPMENT_LIFECYCLE_ALERT',
      scheduledFor: { not: null },
    },
  })

  // Calculate alert dates
  const alert1Year = new Date(lifecycleStartDate)
  alert1Year.setFullYear(alert1Year.getFullYear() + 3) // 3 years = 1 year remaining

  const alert6Months = new Date(lifecycleStartDate)
  alert6Months.setFullYear(alert6Months.getFullYear() + 3)
  alert6Months.setMonth(alert6Months.getMonth() + 6) // 3.5 years = 6 months remaining

  const alert3Months = new Date(lifecycleStartDate)
  alert3Months.setFullYear(alert3Months.getFullYear() + 3)
  alert3Months.setMonth(alert3Months.getMonth() + 9) // 3.75 years = 3 months remaining

  const alertExpired = new Date(lifecycleStartDate)
  alertExpired.setFullYear(alertExpired.getFullYear() + 4) // 4 years = expired

  // Get equipment details for messages
  const equipment = await prisma.equipment.findUnique({
    where: { id: equipmentId },
    include: {
      equipmentType: { select: { name: true } },
      office: { select: { name: true } },
    },
  })

  if (!equipment) return

  const equipmentName = equipment.equipmentType.name
  const serialNumber = equipment.serialNumber
  const officeName = equipment.office.name

  // Get users who explicitly watch this equipment for lifecycle alerts.
  const users = await prisma.user.findMany({
    select: { id: true, notificationSettings: true }
  })

  const notificationsToCreate = users.flatMap(user => {
    const settings = normalizeNotificationSettings(user.notificationSettings)
    const watchesEquipment = settings.categories.ASSETS_ALERTS.watchedAssets?.some(
      (asset) => asset.entity === 'Equipment' && asset.entityId === equipmentId,
    )
    if (!watchesEquipment || !categoryEventEnabled(settings, 'ASSETS_ALERTS', 'lifecycleEnds')) return []

    const metadata = JSON.stringify({
      officeName,
      serialNumber,
      matchedCategories: ['ASSETS_ALERTS'],
    })

    return [
      {
        userId: user.id,
        type: 'EQUIPMENT_LIFECYCLE_ALERT',
        title: `Equipment Lifecycle Alert: ${equipmentName}`,
        message: `${equipmentName}${serialNumber ? ` (${serialNumber})` : ''} is approaching its lifecycle end date (1 year remaining). Location: ${officeName}`,
        entity: 'Equipment',
        entityId: equipmentId,
        scheduledFor: alert1Year,
        isRead: false,
        dedupeKey: `${user.id}:EQUIPMENT_LIFECYCLE_ALERT:${equipmentId}:1Y`,
        metadata,
      },
      {
        userId: user.id,
        type: 'EQUIPMENT_LIFECYCLE_ALERT',
        title: `Equipment Lifecycle Alert: ${equipmentName}`,
        message: `${equipmentName}${serialNumber ? ` (${serialNumber})` : ''} is approaching its lifecycle end date (6 months remaining). Location: ${officeName}`,
        entity: 'Equipment',
        entityId: equipmentId,
        scheduledFor: alert6Months,
        isRead: false,
        dedupeKey: `${user.id}:EQUIPMENT_LIFECYCLE_ALERT:${equipmentId}:6M`,
        metadata,
      },
      {
        userId: user.id,
        type: 'EQUIPMENT_LIFECYCLE_ALERT',
        title: `Equipment Lifecycle Alert: ${equipmentName}`,
        message: `${equipmentName}${serialNumber ? ` (${serialNumber})` : ''} is approaching its lifecycle end date (3 months remaining). Location: ${officeName}`,
        entity: 'Equipment',
        entityId: equipmentId,
        scheduledFor: alert3Months,
        isRead: false,
        dedupeKey: `${user.id}:EQUIPMENT_LIFECYCLE_ALERT:${equipmentId}:3M`,
        metadata,
      },
      {
        userId: user.id,
        type: 'EQUIPMENT_LIFECYCLE_ALERT',
        title: `Equipment Lifecycle Alert: ${equipmentName}`,
        message: `${equipmentName}${serialNumber ? ` (${serialNumber})` : ''} has reached the end of its lifecycle (4 years). Location: ${officeName}`,
        entity: 'Equipment',
        entityId: equipmentId,
        scheduledFor: alertExpired,
        isRead: false,
        dedupeKey: `${user.id}:EQUIPMENT_LIFECYCLE_ALERT:${equipmentId}:EXPIRED`,
        metadata,
      },
    ]
  })

  if (notificationsToCreate.length > 0) {
    await prisma.notification.createMany({
      data: notificationsToCreate,
    })
  }
}
