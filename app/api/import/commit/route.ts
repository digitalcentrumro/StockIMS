import { NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { commitImport, isImportType } from '@/lib/import-center'
import { createAuditLog } from '@/lib/audit'
import { notifyOperationalEvent } from '@/lib/notification-events'
import { z } from 'zod'
import { createRouteErrorResponse, getHttpStatusForError } from '@/lib/error-handler'

const importCommitSchema = z.object({
  importType: z.string(),
  rows: z.array(z.record(z.string(), z.string())),
  mapping: z.record(z.string(), z.string()).default({}),
  mode: z.enum(['CREATE_ONLY', 'CREATE_MISSING', 'UPDATE_SELECTED']).default('CREATE_MISSING'),
})

export async function POST(req: Request) {
  try {
    const permissions = await requirePermissionKey('import.run')
    const body = importCommitSchema.parse(await req.json())
    if (!isImportType(body.importType)) {
      return NextResponse.json({ error: 'Invalid import type' }, { status: 400 })
    }

    const result = await commitImport({
      importType: body.importType,
      rows: body.rows,
      mapping: body.mapping,
      mode: body.mode,
      userId: permissions.userId,
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'IMPORT',
      entity: 'ImportJob',
      details: {
        importType: body.importType,
        created: result.created,
        updated: result.updated,
        skipped: result.skipped,
        failed: result.failed,
        totalRows: body.rows.length,
        jobId: result.jobId,
      },
    })

    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    if (getHttpStatusForError(error) < 500) {
      return createRouteErrorResponse(error, 'Failed to commit import')
    }
    try {
      await notifyOperationalEvent({
        type: 'import_failed',
        title: 'Import failed',
        message: error instanceof Error ? error.message : 'An import job failed.',
        entity: 'ImportJob',
        link: '/manage/import',
      })
    } catch (notificationError) {
      console.error('Failed to send import failure notification:', notificationError)
    }
    return createRouteErrorResponse(error, 'Failed to commit import')
  }
}

