import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { DEFAULT_BACKUP_CONFIG, normalizeBackupConfig } from '@/lib/backup-config'
import { enforceSetupSession } from '@/lib/setup-session'
import { validateBackupEncryptionEnvironment } from '@/lib/backup'

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json().catch(() => ({}))
    const config = normalizeBackupConfig(body || DEFAULT_BACKUP_CONFIG, body?.enabled ?? false)
    if (config.enabled) validateBackupEncryptionEnvironment()

    await prisma.integration.upsert({
      where: { name: 'backups' },
      update: {
        enabled: config.enabled,
        config: JSON.stringify(config),
      },
      create: {
        name: 'backups',
        enabled: config.enabled,
        config: JSON.stringify(config),
      },
    })

    return NextResponse.json({ success: true, config })
  } catch (error) {
    console.error('Failed to save setup backup config:', error)
    return NextResponse.json({ error: 'Failed to save backup configuration' }, { status: 500 })
  }
}
