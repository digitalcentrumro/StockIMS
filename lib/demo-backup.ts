const DEMO_BACKUP_AGE_MS = 6 * 60 * 60 * 1000
const DEMO_BACKUP_SIZE_BYTES = 86_507_520
const demoBackupCreatedAt = new Date(Date.now() - DEMO_BACKUP_AGE_MS)

export function createDemoSampleBackup(createdAt: Date) {
  const timestamp = createdAt
    .toISOString()
    .replace('T', '_')
    .replace('Z', '')
    .replace(/[:.]/g, '-')
  const filename = `backup_demo_sample_${timestamp}.dump.enc`

  return {
    filename,
    path: `demo://${filename}`,
    size: DEMO_BACKUP_SIZE_BYTES,
    createdAt: new Date(createdAt),
    storage: 'local' as const,
  }
}

export function getDemoSampleBackup() {
  return createDemoSampleBackup(demoBackupCreatedAt)
}
