export interface BackupSuccessResponse {
  success: true
  message: string
  backup: {
    id: string
    status: 'created'
  }
}

function safeBackupIdentifier(backupPath: string): string {
  const filename = backupPath.split(/[\\/]/).filter(Boolean).pop() || 'backup'
  return filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 255) || 'backup'
}

function createBackupSuccessResponse(backupPath: string, message: string): BackupSuccessResponse {
  return {
    success: true,
    message,
    backup: {
      id: safeBackupIdentifier(backupPath),
      status: 'created',
    },
  }
}

export function createExternalBackupSuccessResponse(backupPath: string): BackupSuccessResponse {
  return createBackupSuccessResponse(backupPath, 'External backup created successfully')
}

export function createManualBackupSuccessResponse(backupPath: string): BackupSuccessResponse {
  return createBackupSuccessResponse(backupPath, 'Backup created successfully')
}
