import { NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { isImportType, previewImport } from '@/lib/import-center'
import { z } from 'zod'
import { createRouteErrorResponse } from '@/lib/error-handler'

const importPreviewSchema = z.object({
  importType: z.string(),
  rows: z.array(z.record(z.string(), z.string())),
  mapping: z.record(z.string(), z.string()).default({}),
  mode: z.enum(['CREATE_ONLY', 'CREATE_MISSING', 'UPDATE_SELECTED']).default('CREATE_MISSING'),
})

export async function POST(req: Request) {
  try {
    await requirePermissionKey('import.run')
    const body = importPreviewSchema.parse(await req.json())
    if (!isImportType(body.importType)) {
      return NextResponse.json({ error: 'Invalid import type' }, { status: 400 })
    }

    const preview = await previewImport({
      importType: body.importType,
      rows: body.rows,
      mapping: body.mapping,
      mode: body.mode,
    })

    return NextResponse.json(preview)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return createRouteErrorResponse(error, 'Failed to preview import')
  }
}

