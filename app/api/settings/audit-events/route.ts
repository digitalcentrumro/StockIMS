import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import {
  AUDIT_EVENT_DEFINITIONS,
  disabledSecuritySensitiveAuditEventKeys,
  isSecuritySensitiveAuditEventKey,
} from '@/lib/audit-settings'
import { createAuditLog } from '@/lib/audit'
import { requirePermissionKey } from '@/lib/permissions'
import { createRouteErrorResponse } from '@/lib/error-handler'

const updateSchema = z.object({
  settings: z.array(z.object({ eventKey: z.string(), enabled: z.boolean() })),
})

export async function GET() {
  try {
    await requirePermissionKey('manage.platformSettings')
    const saved = await prisma.auditEventSetting.findMany()
    const enabledByKey = new Map(saved.map((row) => [row.eventKey, row.enabled]))
    return NextResponse.json({
      settings: AUDIT_EVENT_DEFINITIONS.map((definition) => ({
        ...definition,
        enabled: isSecuritySensitiveAuditEventKey(definition.key)
          ? true
          : enabledByKey.get(definition.key) ?? true,
      })),
    })
  } catch (error) {
    return createRouteErrorResponse(error, 'Unable to load audit settings')
  }
}

export async function PUT(request: Request) {
  try {
    const permissions = await requirePermissionKey('manage.platformSettings')
    const parsed = updateSchema.safeParse(await request.json())
    if (!parsed.success) return NextResponse.json({ error: 'Invalid audit settings' }, { status: 400 })

    const protectedKeys = disabledSecuritySensitiveAuditEventKeys(parsed.data.settings)
    if (protectedKeys.length > 0) {
      return NextResponse.json(
        { error: `Security-sensitive audit events cannot be disabled: ${protectedKeys.join(', ')}` },
        { status: 400 },
      )
    }

    const allowedKeys = new Set(AUDIT_EVENT_DEFINITIONS.map((item) => item.key))
    const settingsByKey = new Map<string, { eventKey: string; enabled: boolean }>()
    for (const item of parsed.data.settings) {
      if (allowedKeys.has(item.eventKey)) settingsByKey.set(item.eventKey, item)
    }
    for (const definition of AUDIT_EVENT_DEFINITIONS) {
      if (definition.securitySensitive) {
        settingsByKey.set(definition.key, { eventKey: definition.key, enabled: true })
      }
    }
    const settings = [...settingsByKey.values()]
    await prisma.$transaction(settings.map((item) => prisma.auditEventSetting.upsert({
      where: { eventKey: item.eventKey },
      update: { enabled: item.enabled },
      create: item,
    })))

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Settings',
      entityId: 'audit-reports',
      details: { changedSettings: settings },
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    return createRouteErrorResponse(error, 'Unable to save audit settings')
  }
}
