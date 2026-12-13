import { NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { getCurrentUserPermissions, isOwner } from '@/lib/permissions'
import { runNotificationEventScan } from '@/lib/notification-events'

export async function POST() {
  try {
    const permissions = await getCurrentUserPermissions()
    if (!permissions) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (!isOwner(permissions)) {
      return NextResponse.json({ error: 'Forbidden: Owner access required' }, { status: 403 })
    }

    const summary = await runNotificationEventScan()

    await createAuditLog({
      userId: permissions.userId,
      action: 'RUN_SYNC',
      entity: 'Settings',
      details: {
        name: 'notification_event_scan',
        total: summary.total,
        results: summary.results,
      },
    })

    return NextResponse.json({ success: true, summary })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to run notification events' },
      { status: 500 },
    )
  }
}
