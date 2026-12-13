import { NextRequest, NextResponse } from 'next/server'
import { readFile } from 'fs/promises'
import { requirePermission } from '@/lib/permissions'
import { listBackups } from '@/lib/backup'
import { getS3ObjectBuffer } from '@/lib/s3'

function safeAttachmentName(filename: string) {
  return filename.replace(/["\r\n]/g, '')
}

export async function GET(request: NextRequest) {
  try {
    await requirePermission('canManageBackups')

    const filename = request.nextUrl.searchParams.get('filename')
    if (!filename) {
      return NextResponse.json(
        { error: 'filename is required' },
        { status: 400 }
      )
    }

    const backup = (await listBackups()).find((item) => item.filename === filename)
    if (!backup) {
      return NextResponse.json(
        { error: 'Backup file not found' },
        { status: 404 }
      )
    }

    const file = backup.storage === 's3' && backup.key
      ? await getS3ObjectBuffer(backup.key)
      : await readFile(backup.path)
    return new NextResponse(new Uint8Array(file), {
      headers: {
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="${safeAttachmentName(backup.filename)}"`,
        'Content-Length': String(file.byteLength),
        'Content-Type': 'application/octet-stream',
      },
    })
  } catch (error) {
    console.error('Failed to download backup:', error)
    const message = error instanceof Error ? error.message : 'Failed to download backup'
    return NextResponse.json(
      { error: message },
      { status: message === 'Unauthorized' ? 401 : message.startsWith('Forbidden') ? 403 : 500 }
    )
  }
}
