import * as fs from 'fs'
import * as path from 'path'
import { NextResponse } from 'next/server'
import { requirePermission } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { normalizeBackupConfig, type BackupConfig } from '@/lib/backup-config'
import { ensureBackupDir, getBackupDirectory, setBackupDirectory } from '@/lib/backup'
import { checkS3Connection, deleteFromS3, uploadToS3 } from '@/lib/s3'
import { createRouteErrorResponse } from '@/lib/error-handler'
import { createAuditLog } from '@/lib/audit'
import { notifyOperationalEvent } from '@/lib/notification-events'

async function verifyLocalStorage(config: BackupConfig): Promise<void> {
  setBackupDirectory(config.folderLocation)
  ensureBackupDir()

  const verifyPath = path.join(getBackupDirectory(), `.stockims-backup-verify-${Date.now()}.tmp`)
  fs.writeFileSync(verifyPath, 'stockims-backup-verification')
  fs.unlinkSync(verifyPath)
}

async function verifyS3Storage(): Promise<void> {
  const key = `stockims/verification/backup-${Date.now()}.txt`
  // react-doctor-disable-next-line react-doctor/async-parallel -- S3 verification must check the bucket, write a test object, then delete that object in order.
  await checkS3Connection()
  await uploadToS3({
    key,
    body: Buffer.from('stockims-backup-verification'),
    contentType: 'text/plain',
  })
  await deleteFromS3(key)
}

async function updateBackupVerification(
  config: BackupConfig,
  enabled: boolean,
  success: boolean,
  errorMessage: string | null = null,
) {
  const updatedConfig = normalizeBackupConfig({
    ...config,
    verificationStatus: success ? 'verified_active' : 'verification_failed',
    lastVerifiedAt: new Date().toISOString(),
    lastVerificationError: errorMessage,
  }, enabled)

  await prisma.integration.update({
    where: { name: 'backups' },
    data: {
      enabled,
      config: JSON.stringify(updatedConfig),
    },
  })

  return updatedConfig
}

export async function POST() {
  try {
    const permissions = await requirePermission('canManageBackups')

    const integration = await prisma.integration.findUnique({
      where: { name: 'backups' },
    })

    if (!integration) {
      return NextResponse.json({ error: 'Backup configuration is not saved yet' }, { status: 400 })
    }

    const config = normalizeBackupConfig(JSON.parse(integration.config), integration.enabled)

    try {
      if (config.destinationType === 's3') {
        await verifyS3Storage()
      } else {
        await verifyLocalStorage(config)
      }

      const updatedConfig = await updateBackupVerification(config, integration.enabled, true)
      await createAuditLog({
        userId: permissions.userId,
        action: 'VERIFY',
        entity: 'Backup',
        details: { summary: `Verified ${config.destinationType} backup destination`, destinationType: config.destinationType, outcome: 'success' },
      })
      return NextResponse.json({
        success: true,
        enabled: integration.enabled,
        config: updatedConfig,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Backup storage verification failed'
      const updatedConfig = await updateBackupVerification(config, integration.enabled, false, message)
      await createAuditLog({
        userId: permissions.userId,
        action: 'VERIFY',
        entity: 'Backup',
        details: { summary: 'Backup destination verification failed', destinationType: config.destinationType, outcome: 'failed', error: 'Storage verification failed' },
      })
      await notifyOperationalEvent({
        type: 'backup_verification_failed',
        title: 'Backup verification failed',
        message: `The ${config.destinationType} backup destination did not pass verification.`,
        entity: 'Backup', entityId: 'verification', link: '/manage/backups',
      }).catch((notificationError) => console.error('Failed to send backup verification notification:', notificationError))
      return NextResponse.json({
        success: false,
        enabled: integration.enabled,
        config: updatedConfig,
        error: message,
      }, { status: 500 })
    }
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to verify backup storage')
  }
}
