import { normalizeBackupConfig, type BackupConfig } from './backup-config'

const globalForBackup = globalThis as unknown as {
  backupInterval: NodeJS.Timeout | null
  backupInitialized: boolean
  backupInProgress: boolean
}

globalForBackup.backupInterval = globalForBackup.backupInterval ?? null
globalForBackup.backupInitialized = globalForBackup.backupInitialized ?? false
globalForBackup.backupInProgress = globalForBackup.backupInProgress ?? false

async function getBackupConfig(): Promise<BackupConfig | null> {
  try {
    const { prisma } = await import('./prisma')
    const integration = await prisma.integration.findUnique({
      where: { name: 'backups' },
    })

    if (!integration || !integration.enabled) {
      return null
    }

    try {
      return normalizeBackupConfig(JSON.parse(integration.config), integration.enabled)
    } catch {
      return normalizeBackupConfig(null, integration.enabled)
    }
  } catch (error) {
    console.error('Failed to get backup config:', error)
    return null
  }
}

export async function initializeBackupService(force: boolean = false) {
  if (globalForBackup.backupInitialized && !force) {
    return
  }

  if (typeof window !== 'undefined') {
    return
  }

  try {
    const config = await getBackupConfig()

    if (!config || !config.enabled) {
      stopBackupService()
      console.log('Automatic backup service is disabled')
      return
    }

    if (config.triggerMode !== 'app_scheduler') {
      stopBackupService()
      console.log(`Backup service not started. Trigger mode is ${config.triggerMode}.`)
      return
    }

    const { cleanupOldBackups, ensureBackupDir, setBackupDirectory } = await import('./backup')

    setBackupDirectory(config.folderLocation)
    ensureBackupDir()
    const { tryAcquireBackgroundJobLease } = await import('./server/background-job-lease')
    if (await tryAcquireBackgroundJobLease('backup-cleanup', 10 * 60 * 1000)) {
      await cleanupOldBackups()
    }

    // `frequency` is stored in hours regardless of the display unit (see BackupConfig).
    const backupIntervalMs = config.frequency * 60 * 60 * 1000

    if (globalForBackup.backupInterval) {
      clearInterval(globalForBackup.backupInterval)
    }

    globalForBackup.backupInterval = setInterval(async () => {
      if (globalForBackup.backupInProgress) {
        console.log(`[${new Date().toISOString()}] Skipping backup - previous backup still in progress`)
        return
      }

      if (!await tryAcquireBackgroundJobLease('scheduled-backup', 2 * 60 * 60 * 1000)) {
        return
      }

      const currentConfig = await getBackupConfig()
      if (!currentConfig || !currentConfig.enabled || currentConfig.triggerMode !== 'app_scheduler') {
        console.log(`[${new Date().toISOString()}] Backups disabled or trigger mode changed, stopping service`)
        stopBackupService()
        return
      }

      globalForBackup.backupInProgress = true

      const { createBackup, cleanupOldBackups: cleanupFn } = await import('./backup')

      createBackup()
        .then(async () => {
          await cleanupFn()
          console.log(`[${new Date().toISOString()}] Automatic backup completed`)
        })
        .catch(async (error) => {
          console.error(`[${new Date().toISOString()}] Automatic backup failed:`, error)
          try {
            const { notifyOperationalEvent } = await import('./notification-events')
            await notifyOperationalEvent({
              type: 'backup_failed',
              title: 'Backup failed',
              message: error instanceof Error ? error.message : 'Automatic backup failed.',
              entity: 'Settings',
              entityId: 'backups',
              link: '/manage/backups',
            })
          } catch (notificationError) {
            console.error('Failed to send backup failure notification:', notificationError)
          }
        })
        .finally(() => {
          globalForBackup.backupInProgress = false
        })
    }, backupIntervalMs)

    console.log(`Automatic backup service initialized. Backups will run every ${config.frequency} hour(s).`)
    console.log(
      config.destinationType === 's3'
        ? 'Backups are stored in S3-compatible storage.'
        : `Backups are stored in: ${config.folderLocation}`
    )

    globalForBackup.backupInitialized = true
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Failed to initialize backup service:`, error)
    globalForBackup.backupInitialized = false
  }
}

export async function restartBackupService() {
  stopBackupService()
  await new Promise(resolve => setTimeout(resolve, 1000))
  await initializeBackupService(true)
}

export function stopBackupService() {
  if (globalForBackup.backupInterval) {
    clearInterval(globalForBackup.backupInterval)
    globalForBackup.backupInterval = null
    globalForBackup.backupInitialized = false
    console.log('Backup service stopped.')
  }
}
