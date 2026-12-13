export type BackupFrequencyType = 'preset' | 'custom'
export type BackupFrequencyUnit = 'hours' | 'days'
export type BackupRetentionUnit = 'days' | 'weeks' | 'months'
export type BackupTriggerMode = 'app_scheduler' | 'external_scheduler' | 'manual_only'
export type BackupDestinationType = 'local' | 's3'
export type BackupVerificationStatus =
  | 'not_configured'
  | 'configured_unverified'
  | 'verified_active'
  | 'verification_failed'

export interface BackupConfig {
  enabled: boolean
  /** Backup interval, always stored in hours (the UI converts days to hours). */
  frequency: number
  frequencyType: BackupFrequencyType
  /** Display unit for the custom frequency field only; it does not change `frequency`. */
  frequencyUnit: BackupFrequencyUnit
  retentionDays: number
  retentionUnit: BackupRetentionUnit
  folderLocation: string
  triggerMode: BackupTriggerMode
  destinationType: BackupDestinationType
  verificationStatus: BackupVerificationStatus
  lastVerifiedAt: string | null
  lastVerificationError: string | null
}

export const DEFAULT_BACKUP_CONFIG: BackupConfig = {
  enabled: false,
  frequency: 8,
  frequencyType: 'preset',
  frequencyUnit: 'hours',
  retentionDays: 30,
  retentionUnit: 'days',
  folderLocation: 'backups/',
  triggerMode: 'manual_only',
  destinationType: 'local',
  verificationStatus: 'not_configured',
  lastVerifiedAt: null,
  lastVerificationError: null,
}

export const BACKUP_TRIGGER_LABELS: Record<BackupTriggerMode, string> = {
  app_scheduler: 'App scheduler',
  external_scheduler: 'External scheduler',
  manual_only: 'Manual only',
}

export const BACKUP_DESTINATION_LABELS: Record<BackupDestinationType, string> = {
  local: 'Local / Docker volume',
  s3: 'S3-compatible bucket',
}

export const BACKUP_VERIFICATION_LABELS: Record<BackupVerificationStatus, string> = {
  not_configured: 'Not configured',
  configured_unverified: 'Configured, not verified',
  verified_active: 'Verified active',
  verification_failed: 'Verification failed',
}

export function normalizeBackupConfig(
  input: Partial<BackupConfig> | null | undefined,
  integrationEnabled?: boolean,
): BackupConfig {
  const config = input || {}
  const frequency = Number.isFinite(config.frequency) ? Number(config.frequency) : DEFAULT_BACKUP_CONFIG.frequency
  const retentionDays = Number.isFinite(config.retentionDays)
    ? Number(config.retentionDays)
    : DEFAULT_BACKUP_CONFIG.retentionDays

  const enabled = integrationEnabled ?? config.enabled ?? DEFAULT_BACKUP_CONFIG.enabled
  const triggerMode = isBackupTriggerMode(config.triggerMode)
    ? config.triggerMode
    : enabled
      ? 'app_scheduler'
      : DEFAULT_BACKUP_CONFIG.triggerMode

  const destinationType = isBackupDestinationType(config.destinationType)
    ? config.destinationType
    : DEFAULT_BACKUP_CONFIG.destinationType

  const verificationStatus = isBackupVerificationStatus(config.verificationStatus)
    ? config.verificationStatus
    : destinationType === 'local' && config.folderLocation
      ? 'configured_unverified'
      : DEFAULT_BACKUP_CONFIG.verificationStatus

  return {
    enabled,
    frequency: Math.max(1, Math.round(frequency)),
    frequencyType: config.frequencyType === 'custom' ? 'custom' : 'preset',
    frequencyUnit: isBackupFrequencyUnit(config.frequencyUnit) ? config.frequencyUnit : DEFAULT_BACKUP_CONFIG.frequencyUnit,
    retentionDays: Math.min(365, Math.max(1, Math.round(retentionDays))),
    retentionUnit: isBackupRetentionUnit(config.retentionUnit) ? config.retentionUnit : DEFAULT_BACKUP_CONFIG.retentionUnit,
    folderLocation: normalizeFolderLocation(config.folderLocation),
    triggerMode,
    destinationType,
    verificationStatus,
    lastVerifiedAt: typeof config.lastVerifiedAt === 'string' ? config.lastVerifiedAt : null,
    lastVerificationError: typeof config.lastVerificationError === 'string' ? config.lastVerificationError : null,
  }
}

export function serializeBackupConfig(config: Partial<BackupConfig>, integrationEnabled?: boolean): BackupConfig {
  return normalizeBackupConfig(config, integrationEnabled)
}

function normalizeFolderLocation(value: unknown): string {
  if (typeof value !== 'string') {
    return DEFAULT_BACKUP_CONFIG.folderLocation
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : DEFAULT_BACKUP_CONFIG.folderLocation
}

function isBackupTriggerMode(value: unknown): value is BackupTriggerMode {
  return value === 'app_scheduler' || value === 'external_scheduler' || value === 'manual_only'
}

function isBackupFrequencyUnit(value: unknown): value is BackupFrequencyUnit {
  return value === 'hours' || value === 'days'
}

function isBackupRetentionUnit(value: unknown): value is BackupRetentionUnit {
  return value === 'days' || value === 'weeks' || value === 'months'
}

function isBackupDestinationType(value: unknown): value is BackupDestinationType {
  return value === 'local' || value === 's3'
}

function isBackupVerificationStatus(value: unknown): value is BackupVerificationStatus {
  return (
    value === 'not_configured' ||
    value === 'configured_unverified' ||
    value === 'verified_active' ||
    value === 'verification_failed'
  )
}
