import { NextResponse } from 'next/server'
import { IMPORT_FIELDS, IMPORT_TYPES } from '@/lib/import-center'
import { requireAuth } from '@/lib/permissions'
import { createRouteErrorResponse } from '@/lib/error-handler'

export async function GET() {
  try {
    await requireAuth()
    return NextResponse.json({
      importTypes: IMPORT_TYPES,
      fields: IMPORT_FIELDS,
    })
  } catch (error) {
    return createRouteErrorResponse(error, 'Unable to load import fields')
  }
}

