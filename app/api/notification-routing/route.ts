import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAuditLog } from '@/lib/audit'
import { getCurrentUserPermissions, isOwner } from '@/lib/permissions'
import { getNotificationRouting, NOTIFICATION_EVENT_CATALOG, saveNotificationRouting } from '@/lib/notification-routing'

const routeSchema = z.object({
  eventKey: z.string(),
  inApp: z.boolean(),
  email: z.boolean(),
  slack: z.boolean(),
  teams: z.boolean(),
  settings: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
})

export async function GET() {
  const permissions = await getCurrentUserPermissions()
  if (!permissions) return NextResponse.json({ error: 'Your session has expired. Sign in again.' }, { status: 401 })
  if (!isOwner(permissions)) return NextResponse.json({ error: 'Owner access is required to view notification routing.' }, { status: 403 })
  return NextResponse.json({ catalog: NOTIFICATION_EVENT_CATALOG, routes: await getNotificationRouting() })
}

export async function PUT(req: NextRequest) {
  const permissions = await getCurrentUserPermissions()
  if (!permissions) return NextResponse.json({ error: 'Your session has expired. Sign in again.' }, { status: 401 })
  if (!isOwner(permissions)) return NextResponse.json({ error: 'Owner access is required to change notification routing.' }, { status: 403 })
  const parsed = z.object({ routes: z.array(routeSchema) }).safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'Notification routing contains invalid values.', details: parsed.error.flatten() }, { status: 400 })
  const routes = await saveNotificationRouting(parsed.data.routes)
  await createAuditLog({
    userId: permissions.userId,
    action: 'UPDATE',
    entity: 'Settings',
    entityId: 'organization',
    details: { eventCount: routes.length },
  })
  return NextResponse.json({ routes })
}
