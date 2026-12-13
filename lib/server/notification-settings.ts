import { prisma } from '@/lib/prisma'
import { normalizeNotificationSettings } from '@/lib/notification-preferences'

export async function getCurrentUserNotificationSettings(userId: string) {
  const [user, trackedCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { notificationSettings: true },
    }),
    prisma.employeeTracking.count({ where: { userId } }),
  ])

  return normalizeNotificationSettings(user?.notificationSettings, {
    hasTrackedEmployees: trackedCount > 0,
  })
}
