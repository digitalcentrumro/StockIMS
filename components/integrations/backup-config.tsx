'use client'

import { useState, type Dispatch, type SetStateAction } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { ArrowClockwise, Database, FloppyDisk, ShieldCheck } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import {
  BACKUP_DESTINATION_LABELS,
  BACKUP_TRIGGER_LABELS,
  BACKUP_VERIFICATION_LABELS,
  DEFAULT_BACKUP_CONFIG,
  normalizeBackupConfig,
  serializeBackupConfig,
  type BackupConfig as BackupConfigSettings,
  type BackupDestinationType,
  type BackupFrequencyUnit,
  type BackupRetentionUnit,
  type BackupTriggerMode,
} from '@/lib/backup-config'
import { useQuery, useQueryClient } from '@tanstack/react-query'

const RefreshCw = ArrowClockwise
const Save = FloppyDisk

interface BackupConfigProps {
  integrationId?: string
  onClose?: () => void
  onConfigChanged?: () => void
}

type SetBackupConfig = Dispatch<SetStateAction<BackupConfigSettings>>

const FREQUENCY_PRESETS = [
  { label: 'Every 1 hour', value: 1 },
  { label: 'Every 4 hours', value: 4 },
  { label: 'Every 8 hours', value: 8 },
  { label: 'Every 12 hours', value: 12 },
  { label: 'Every 24 hours', value: 24 },
  { label: 'Custom', value: -1 },
]
const RETENTION_PRESETS = [
  { label: '7 days', value: 7 },
  { label: '14 days', value: 14 },
  { label: '30 days', value: 30 },
  { label: '60 days', value: 60 },
  { label: '90 days', value: 90 },
  { label: '180 days', value: 180 },
  { label: '365 days', value: 365 },
  { label: 'Custom', value: -1 },
]
const FREQUENCY_UNIT_OPTIONS: Array<{ label: string; value: BackupFrequencyUnit }> = [
  { label: 'Hours', value: 'hours' },
  { label: 'Days', value: 'days' },
]
const RETENTION_UNIT_OPTIONS: Array<{ label: string; value: BackupRetentionUnit }> = [
  { label: 'Days', value: 'days' },
  { label: 'Weeks', value: 'weeks' },
  { label: 'Months', value: 'months' },
]

const TRIGGER_OPTIONS: BackupTriggerMode[] = ['manual_only', 'app_scheduler', 'external_scheduler']
const DESTINATION_OPTIONS: BackupDestinationType[] = ['local', 's3']

export function BackupConfig({ integrationId, onClose, onConfigChanged }: BackupConfigProps) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [configDraft, setConfigDraft] = useState<BackupConfigSettings | null>(null)
  const backupConfigQueryKey = ['backup-config', integrationId]
  const { data: loadedConfig, isLoading: loading } = useQuery<BackupConfigSettings>({
    queryKey: backupConfigQueryKey,
    queryFn: async () => {
      const integrationsRes = await fetch('/api/integrations')
      if (integrationsRes.ok) {
        const integrations = await integrationsRes.json()
        const backupIntegration = integrations.find((integration: any) => integration.name === 'backups')

        if (backupIntegration) {
          try {
            return normalizeBackupConfig(JSON.parse(backupIntegration.config), backupIntegration.enabled)
          } catch {
            return normalizeBackupConfig(null, backupIntegration.enabled)
          }
        }
      }
      return DEFAULT_BACKUP_CONFIG
    },
  })
  const config = configDraft ?? loadedConfig ?? DEFAULT_BACKUP_CONFIG
  const setConfig: SetBackupConfig = (value) => {
    setConfigDraft((current) => {
      const base = current ?? loadedConfig ?? DEFAULT_BACKUP_CONFIG
      return typeof value === 'function'
        ? (value as (previous: BackupConfigSettings) => BackupConfigSettings)(base)
        : value
    })
  }

  const handleSave = async () => {
    if (!isValidBackupConfig(config, toast.showError)) {
      return
    }

    setSaving(true)
    try {
      await saveBackupConfig(config)
      toast.showSuccess('Backup configuration saved. Service will restart with the new settings.')
      setConfigDraft(null)
      await queryClient.invalidateQueries({ queryKey: backupConfigQueryKey })
      onConfigChanged?.()
      if (onClose) onClose()
    } catch (error: any) {
      console.error('Failed to save Backup config:', error)
      toast.showError(error.message || 'Failed to save configuration')
    } finally {
      setSaving(false)
    }
  }

  const handleVerify = async () => {
    if (configDraft) {
      toast.showError('Save configuration changes before verifying storage')
      return
    }
    if (!isValidBackupConfig(config, toast.showError)) {
      return
    }

    setVerifying(true)
    try {
      const res = await fetch('/api/backup/verify', { method: 'POST' })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (result.config) {
          const nextConfig = normalizeBackupConfig(result.config, result.enabled)
          queryClient.setQueryData(backupConfigQueryKey, nextConfig)
          setConfigDraft(null)
          onConfigChanged?.()
        }
        throw new Error(result.error || 'Backup storage verification failed')
      }
      const nextConfig = normalizeBackupConfig(result.config, result.enabled)
      queryClient.setQueryData(backupConfigQueryKey, nextConfig)
      setConfigDraft(null)
      onConfigChanged?.()
      toast.showSuccess('Backup storage verified successfully')
    } catch (error: any) {
      console.error('Failed to verify backup storage:', error)
      toast.showError(error.message || 'Backup storage verification failed')
    } finally {
      setVerifying(false)
    }
  }

  if (loading) {
    return <LoadingBackupConfigCard />
  }

  return (
    <Card>
      <BackupConfigHeader />
      <CardContent className="space-y-6">
        <BackupEnabledField config={config} setConfig={setConfig} disabled={false} />

        {config.enabled && (
          <>
            <BackupModeFields config={config} setConfig={setConfig} disabled={false} />
            {config.triggerMode === 'app_scheduler' && (
              <SchedulerFields config={config} setConfig={setConfig} disabled={false} />
            )}
            <RetentionStorageFields config={config} setConfig={setConfig} disabled={false} />
            {config.triggerMode === 'external_scheduler' && <ExternalSchedulerHint />}
            <StorageVerificationPanel
              config={config}
              verifying={verifying}
              onVerify={handleVerify}
              hasUnsavedChanges={configDraft !== null}
            />
          </>
        )}

        <div className="flex justify-end pt-4 border-t">
          <Button type="button" onClick={handleSave} disabled={saving}>
            <Save className="h-4 w-4 mr-2" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function LoadingBackupConfigCard() {
  return (
    <Card>
      <CardContent className="py-8">
        <div className="text-center text-muted-foreground">
          <Database className="h-8 w-8 mx-auto mb-2 opacity-50 animate-pulse" />
          <p className="text-sm">Loading Backup configuration...</p>
        </div>
      </CardContent>
    </Card>
  )
}

function BackupConfigHeader() {
  return (
    <CardHeader>
      <div className="flex items-center gap-2">
        <Database className="h-5 w-5" />
        <div>
          <CardTitle>Backup Configuration</CardTitle>
          <CardDescription>Configure manual backups, internal scheduling, or an external scheduler.</CardDescription>
        </div>
      </div>
    </CardHeader>
  )
}

function BackupEnabledField({
  config,
  setConfig,
  disabled = false,
}: {
  config: BackupConfigSettings
  setConfig: SetBackupConfig
  disabled?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <Label htmlFor="enabled">Enable Backups</Label>
        <p className="text-xs text-muted-foreground mt-1">
          Enables backup creation from the app, scheduler, or external endpoint.
        </p>
      </div>
      <Switch
        id="enabled"
        checked={config.enabled}
        onCheckedChange={(checked) => setConfig(prev => ({ ...prev, enabled: checked }))}
        disabled={disabled}
      />
    </div>
  )
}

function BackupModeFields({
  config,
  setConfig,
  disabled = false,
}: {
  config: BackupConfigSettings
  setConfig: SetBackupConfig
  disabled?: boolean
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <Label htmlFor="triggerMode">Trigger Mode</Label>
        <Select
          id="triggerMode"
          value={config.triggerMode}
          onChange={(event) => setConfig(prev => ({
            ...prev,
            triggerMode: event.target.value as BackupTriggerMode,
          }))}
          disabled={disabled}
        >
          {TRIGGER_OPTIONS.map(option => (
            <option key={option} value={option}>
              {BACKUP_TRIGGER_LABELS[option]}
            </option>
          ))}
        </Select>
      </div>

      <div>
        <Label htmlFor="destinationType">Backup Destination</Label>
        <Select
          id="destinationType"
          value={config.destinationType}
          onChange={(event) => setConfig(prev => ({
            ...prev,
            destinationType: event.target.value as BackupDestinationType,
            verificationStatus: 'configured_unverified',
            lastVerificationError: null,
          }))}
          disabled={disabled}
        >
          {DESTINATION_OPTIONS.map(option => (
            <option key={option} value={option}>
              {BACKUP_DESTINATION_LABELS[option]}
            </option>
          ))}
        </Select>
      </div>
    </div>
  )
}

function SchedulerFields({
  config,
  setConfig,
  disabled = false,
}: {
  config: BackupConfigSettings
  setConfig: SetBackupConfig
  disabled?: boolean
}) {
  const frequencySelectValue = getFrequencySelectValue(config)
  const customFrequencyValue = getCustomFrequencyDisplayValue(config)

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <Label htmlFor="frequencyType">Backup Frequency</Label>
        <Select
          id="frequencyType"
          value={frequencySelectValue}
          onChange={(event) => handleFrequencyTypeChange(event.target.value, setConfig)}
          disabled={disabled}
        >
          {FREQUENCY_PRESETS.map((preset) => (
            <option key={preset.value} value={preset.value.toString()}>
              {preset.label}
            </option>
          ))}
        </Select>
      </div>

      {config.frequencyType === 'custom' && (
        <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
          <div>
            <Label htmlFor="customFrequency">Custom Frequency</Label>
            <Input
              id="customFrequency"
              type="number"
              min="1"
              value={customFrequencyValue}
              onChange={(event) => {
                const value = parseInt(event.target.value) || 1
                setConfig(prev => ({
                  ...prev,
                  frequency: frequencyValueToHours(value, prev.frequencyUnit),
                }))
              }}
              disabled={disabled}
            />
          </div>
          <div>
            <Label htmlFor="customFrequencyUnit">Unit</Label>
            <Select
              id="customFrequencyUnit"
              value={config.frequencyUnit}
              onChange={(event) => {
                const unit = event.target.value as BackupFrequencyUnit
                setConfig(prev => ({
                  ...prev,
                  frequencyUnit: unit,
                  frequency: frequencyValueToHours(getCustomFrequencyDisplayValue(prev), unit),
                }))
              }}
              disabled={disabled}
            >
              {FREQUENCY_UNIT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
          </div>
        </div>
      )}
    </div>
  )
}

function RetentionStorageFields({
  config,
  setConfig,
  disabled = false,
}: {
  config: BackupConfigSettings
  setConfig: SetBackupConfig
  disabled?: boolean
}) {
  const retentionSelectValue = getRetentionSelectValue(config)
  const customRetentionValue = getCustomRetentionDisplayValue(config)

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="grid gap-2 min-[520px]:grid-cols-[minmax(0,1fr)_8rem]">
        <div>
          <Label htmlFor="retentionPreset">Retention Period</Label>
          <Select
            id="retentionPreset"
            value={retentionSelectValue}
            onChange={(event) => handleRetentionPresetChange(event.target.value, setConfig)}
            disabled={disabled}
          >
            {RETENTION_PRESETS.map((preset) => (
              <option key={preset.value} value={preset.value.toString()}>{preset.label}</option>
            ))}
          </Select>
        </div>
        {retentionSelectValue === '-1' ? (
          <div>
            <Label htmlFor="retentionUnit">Unit</Label>
            <Select
              id="retentionUnit"
              value={config.retentionUnit}
              onChange={(event) => {
                const unit = event.target.value as BackupRetentionUnit
                setConfig(prev => ({
                  ...prev,
                  retentionUnit: unit,
                  retentionDays: retentionValueToDays(getCustomRetentionDisplayValue(prev), unit),
                }))
              }}
              disabled={disabled}
            >
              {RETENTION_UNIT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
          </div>
        ) : null}
        {retentionSelectValue === '-1' ? (
          <div className="min-[520px]:col-span-2">
            <Label htmlFor="customRetention">Custom Retention</Label>
            <Input
              id="customRetention"
              type="number"
              min="1"
              max="365"
              value={customRetentionValue}
              onChange={(event) => {
                const value = parseInt(event.target.value) || 1
                setConfig(prev => ({ ...prev, retentionDays: retentionValueToDays(value, prev.retentionUnit) }))
              }}
              disabled={disabled}
            />
          </div>
        ) : null}
      </div>

      <div>
        <Label htmlFor="folderLocation">{config.destinationType === 's3' ? 'Bucket Prefix / Folder' : 'Local Backup Folder'}</Label>
        <Input
          id="folderLocation"
          type="text"
          value={config.folderLocation}
          onChange={(event) => setConfig(prev => ({
            ...prev,
            folderLocation: event.target.value,
            verificationStatus: 'configured_unverified',
            lastVerificationError: null,
          }))}
          placeholder={config.destinationType === 's3' ? 'stockims/backups/' : 'backups/'}
          disabled={disabled}
        />
      </div>
    </div>
  )
}

function ExternalSchedulerHint() {
  return (
    <div className="rounded-md border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
      External schedulers should call <code className="rounded bg-background px-1.5 py-0.5">POST /api/backup/external</code> with the <code className="rounded bg-background px-1.5 py-0.5">X-StockIMS-Backup-Token</code> header.
    </div>
  )
}

function StorageVerificationPanel({
  config,
  verifying,
  onVerify,
  hasUnsavedChanges = false,
}: {
  config: BackupConfigSettings
  verifying: boolean
  onVerify: () => void
  hasUnsavedChanges?: boolean
}) {
  return (
    <div className="rounded-md border border-border/60 p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">Storage Verification</span>
            <Badge variant={config.verificationStatus === 'verified_active' ? 'default' : 'outline'}>
              {BACKUP_VERIFICATION_LABELS[config.verificationStatus]}
            </Badge>
          </div>
          {config.lastVerifiedAt && (
            <p className="text-xs text-muted-foreground mt-1">
              Last verified: {new Date(config.lastVerifiedAt).toLocaleString('en-US', { timeZone: 'UTC' })} UTC
            </p>
          )}
          {config.lastVerificationError && (
            <p className="text-xs text-destructive mt-1">{config.lastVerificationError}</p>
          )}
          {hasUnsavedChanges && (
            <p className="text-xs text-muted-foreground mt-1">Save configuration changes before verifying storage.</p>
          )}
        </div>
        <Button type="button" variant="outline" onClick={onVerify} disabled={hasUnsavedChanges || verifying}>
          {verifying ? (
            <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <ShieldCheck className="h-4 w-4 mr-2" />
          )}
          Verify
        </Button>
      </div>
    </div>
  )
}

function isValidBackupConfig(config: BackupConfigSettings, showError: (message: string) => void): boolean {
  if (config.retentionDays < 1 || config.retentionDays > 365) {
    showError('Retention period must be between 1 and 365 days')
    return false
  }

  if (config.frequencyType === 'custom' && config.frequency < 1) {
    showError('Custom frequency must be at least 1 hour')
    return false
  }

  if (!config.folderLocation.trim()) {
    showError('Folder location is required')
    return false
  }

  return true
}

async function saveBackupConfig(config: BackupConfigSettings): Promise<void> {
  const integrationsRes = await fetch('/api/integrations')
  if (!integrationsRes.ok) throw new Error('Failed to fetch integrations')
  const integrations = await integrationsRes.json()
  const backupIntegration = integrations.find((integration: any) => integration.name === 'backups')
  const configToSave = serializeBackupConfig(config, config.enabled)

  if (backupIntegration) {
    const res = await fetch(`/api/integrations/${backupIntegration.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: config.enabled,
        config: configToSave,
      }),
    })

    if (!res.ok) {
      const error = await res.json()
      throw new Error(error.error || 'Failed to save configuration')
    }
    return
  }

  const res = await fetch('/api/integrations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'backups',
      enabled: config.enabled,
      config: configToSave,
    }),
  })

  if (!res.ok) {
    const error = await res.json()
    throw new Error(error.error || 'Failed to save configuration')
  }
}

function handleFrequencyTypeChange(value: string, setConfig: SetBackupConfig) {
  if (value === '-1') {
    setConfig(prev => ({ ...prev, frequencyType: 'custom', frequencyUnit: 'hours', frequency: 1 }))
    return
  }

  const preset = FREQUENCY_PRESETS.find(item => item.value.toString() === value)
  if (preset && preset.value !== -1) {
    setConfig(prev => ({ ...prev, frequencyType: 'preset', frequencyUnit: 'hours', frequency: preset.value }))
  }
}

function getFrequencySelectValue(config: BackupConfigSettings) {
  if (config.frequencyType === 'custom') {
    return '-1'
  }
  const preset = FREQUENCY_PRESETS.find(item => item.value === config.frequency)
  return preset ? preset.value.toString() : '8'
}

function frequencyValueToHours(value: number, unit: BackupFrequencyUnit) {
  const normalized = Math.max(1, Math.round(value))
  return unit === 'days' ? normalized * 24 : normalized
}

function getCustomFrequencyDisplayValue(config: BackupConfigSettings) {
  if (config.frequencyUnit === 'days') {
    return Math.max(1, Math.round(config.frequency / 24))
  }
  return Math.max(1, config.frequency)
}

function getRetentionSelectValue(config: BackupConfigSettings) {
  if (config.retentionUnit !== 'days') return '-1'
  const preset = RETENTION_PRESETS.find(item => item.value === config.retentionDays)
  return preset ? preset.value.toString() : '-1'
}

function handleRetentionPresetChange(value: string, setConfig: SetBackupConfig) {
  if (value === '-1') {
    setConfig(prev => ({ ...prev, retentionUnit: 'days', retentionDays: prev.retentionDays || 30 }))
    return
  }

  const preset = RETENTION_PRESETS.find(item => item.value.toString() === value)
  if (preset && preset.value !== -1) {
    setConfig(prev => ({ ...prev, retentionUnit: 'days', retentionDays: preset.value }))
  }
}

function getCustomRetentionDisplayValue(config: BackupConfigSettings) {
  if (config.retentionUnit === 'months') {
    return Math.max(1, Math.round(config.retentionDays / 30))
  }
  if (config.retentionUnit === 'weeks') {
    return Math.max(1, Math.round(config.retentionDays / 7))
  }
  return Math.max(1, config.retentionDays)
}

function retentionValueToDays(value: number, unit: BackupRetentionUnit) {
  const normalized = Math.max(1, Math.round(value))
  if (unit === 'months') return Math.min(365, normalized * 30)
  if (unit === 'weeks') return Math.min(365, normalized * 7)
  return Math.min(365, normalized)
}
