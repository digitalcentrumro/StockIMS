import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAuditLog } from '@/lib/audit'
import { getBoardSettings, saveBoardSettings } from '@/lib/board-settings'
import { createErrorResponse } from '@/lib/error-handler'
import { requireAuth, requirePermissionKey } from '@/lib/permissions'

export const dynamic = 'force-dynamic'

const updateSchema = z.object({ autoArchiveDays: z.number().int().min(1).max(365) })

export async function GET() {
  try {
    const auth = await requireAuth()
    const canUseBoard = auth.hasFullAccess
      || auth.permissions['board.managePersonal']
      || auth.permissions['board.manageTeam']
    if (!canUseBoard) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    return NextResponse.json({ settings: await getBoardSettings() })
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = await requirePermissionKey('manage.platformSettings')
    const before = await getBoardSettings()
    const settings = await saveBoardSettings(updateSchema.parse(await req.json()))
    await createAuditLog({
      userId: auth.userId,
      action: 'UPDATE',
      entity: 'Settings',
      entityId: 'board_settings',
      details: { summary: `Changed Board auto-archive retention from ${before.autoArchiveDays} to ${settings.autoArchiveDays} days`, before, after: settings },
    })
    return NextResponse.json({ settings })
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}
