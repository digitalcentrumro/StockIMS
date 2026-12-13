import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getCurrentUserNotificationSettings } from '@/lib/server/notification-settings'
import {
  defaultNotificationSettingsV2,
  isNotificationCategory,
  normalizeNotificationSettings,
  serializeNotificationSettings,
  type NotificationCategory,
  type NotificationSettingsV2,
} from '@/lib/notification-preferences'

export const dynamic = 'force-dynamic'

const legacyTypeToCategory: Record<string, NotificationCategory> = {
  EMPLOYEE_EQUIPMENT_ASSIGNED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_UPDATED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_DEACTIVATED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_NOTE_ADDED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_NOTE_DELETED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_EQUIPMENT_TRANSFERRED: 'TRACKED_EMPLOYEES',
  EMPLOYEE_EQUIPMENT_RECOVERED: 'TRACKED_EMPLOYEES',
  EQUIPMENT_LIFECYCLE_ALERT: 'ASSETS_ALERTS',
  LICENSE_EXPIRING: 'LICENSES_ALERTS',
  OFFICE_EQUIPMENT_TRANSFERRED: 'OFFICE_ALERTS',
}

function mergeCategorySetting(settings: NotificationSettingsV2, category: NotificationCategory, patch: Record<string, any>) {
  const current = settings.categories[category] || defaultNotificationSettingsV2().categories[category]
  settings.categories[category] = {
    ...current,
    ...patch,
    events: patch.events ? { ...(current.events || {}), ...patch.events } : current.events,
  }
  return settings
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const settings = await getCurrentUserNotificationSettings(session.user.id)
    return NextResponse.json({ settings })
  } catch (error: any) {
    console.error('Failed to fetch notification settings:', error)
    return NextResponse.json({ error: error.message || 'Failed to fetch notification settings' }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    let settings = await getCurrentUserNotificationSettings(session.user.id)

    if (body.settings && typeof body.settings === 'object') {
      settings = normalizeNotificationSettings(JSON.stringify(body.settings))
    } else if (body.category && isNotificationCategory(body.category)) {
      const { category, ...patch } = body
      settings = mergeCategorySetting(settings, category, patch)
    } else if (body.type && typeof body.enabled === 'boolean') {
      const category = isNotificationCategory(body.type)
        ? body.type
        : legacyTypeToCategory[body.type]

      if (!category) {
        return NextResponse.json({ error: 'Unknown notification setting type' }, { status: 400 })
      }

      settings = mergeCategorySetting(settings, category, { enabled: body.enabled })
    } else {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    const normalized = normalizeNotificationSettings(serializeNotificationSettings(settings))

    await prisma.user.update({
      where: { id: session.user.id },
      data: { notificationSettings: serializeNotificationSettings(normalized) },
    })

    return NextResponse.json({ success: true, settings: normalized })
  } catch (error: any) {
    console.error('Failed to update notification setting:', error)
    return NextResponse.json({ error: error.message || 'Failed to update notification setting' }, { status: 500 })
  }
}
