import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { normalizeBackupConfig } from '@/lib/backup-config'
import { cleanupOldBackups, createBackup } from '@/lib/backup'
import { createExternalBackupSuccessResponse } from '@/lib/backup-response'
import { timingSafeEqual } from 'crypto'

const BACKUP_TOKEN_HEADER = 'x-stockims-backup-token'

export async function POST(request: NextRequest) {
  try {
    const expectedToken = process.env.STOCKIMS_BACKUP_TOKEN || process.env.BACKUP_EXTERNAL_TOKEN
    if (!expectedToken) {
      return NextResponse.json(
        { error: 'External backup token is not configured on this StockIMS instance' },
        { status: 503 },
      )
    }

    const providedToken = request.headers.get(BACKUP_TOKEN_HEADER)
    const expectedBuffer = Buffer.from(expectedToken)
    const providedBuffer = Buffer.from(providedToken || '')
    if (!providedToken || expectedBuffer.length !== providedBuffer.length || !timingSafeEqual(expectedBuffer, providedBuffer)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const integration = await prisma.integration.findUnique({
      where: { name: 'backups' },
    })

    const config = normalizeBackupConfig(
      integration ? JSON.parse(integration.config) : null,
      integration?.enabled ?? false,
    )

    if (!config.enabled || config.triggerMode !== 'external_scheduler') {
      return NextResponse.json(
        { error: 'External backup trigger is not enabled for this StockIMS instance' },
        { status: 409 },
      )
    }

    const backupPath = await createBackup()
    await cleanupOldBackups()

    return NextResponse.json(createExternalBackupSuccessResponse(backupPath))
  } catch (error) {
    console.error('Failed to create external backup:', error)
    return NextResponse.json(
      { error: 'Failed to create external backup' },
      { status: 500 },
    )
  }
}
