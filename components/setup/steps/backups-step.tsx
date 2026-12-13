'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select } from '@/components/ui/select'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/providers/toast-context'
import { SkipForward } from '@phosphor-icons/react'
import {
  BACKUP_DESTINATION_LABELS,
  BACKUP_TRIGGER_LABELS,
  type BackupDestinationType,
  type BackupFrequencyUnit,
  type BackupRetentionUnit,
  type BackupTriggerMode,
} from '@/lib/backup-config'

const FREQUENCY_PRESETS = [
  { label: 'Every 1 hour', value: 1 },
  { label: 'Every 4 hours', value: 4 },
  { label: 'Every 8 hours', value: 8 },
  { label: 'Every 12 hours', value: 12 },
  { label: 'Every 24 hours', value: 24 },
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

interface BackupsStepProps {
  data: {
    enabled: boolean
    frequency: number
    frequencyType: 'preset' | 'custom'
    frequencyUnit: BackupFrequencyUnit
    retentionDays: number
    retentionUnit: BackupRetentionUnit
    folderLocation: string
    triggerMode: BackupTriggerMode
    destinationType: BackupDestinationType
    configured: boolean
  }
  onUpdate: (data: Partial<BackupsStepProps['data']>) => void
  onNext: () => void
  onBack: () => void
}

export function BackupsStep({ data, onUpdate, onNext, onBack }: BackupsStepProps) {
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const { enabled, frequency, frequencyType, frequencyUnit, retentionDays, retentionUnit, folderLocation, triggerMode, destinationType } = data
  const retentionPresetValue = retentionUnit === 'days' && RETENTION_PRESETS.some((preset) => preset.value === retentionDays)
    ? retentionDays.toString()
    : '-1'
  const customFrequencyValue = frequencyUnit === 'days' ? Math.max(1, Math.round(frequency / 24)) : frequency
  const customRetentionValue =
    retentionUnit === 'months'
      ? Math.max(1, Math.round(retentionDays / 30))
      : retentionUnit === 'weeks'
        ? Math.max(1, Math.round(retentionDays / 7))
        : retentionDays

  const saveBackups = async (markConfigured: boolean) => {
    setSaving(true)
    try {
      const res = await fetch('/api/setup/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
          frequency,
          frequencyType,
          frequencyUnit,
          retentionDays,
          retentionUnit,
          folderLocation,
          triggerMode,
          destinationType,
        }),
      })

      if (res.ok) {
        onUpdate({ configured: markConfigured })
        onNext()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save backup configuration')
      }
    } catch (error) {
      console.error('Failed to save backup config:', error)
      toast.showError('Failed to save configuration')
    } finally {
      setSaving(false)
    }
  }

  const handleSkip = async () => {
    await saveBackups(false)
  }

  const handleSave = async () => {
    if (enabled && triggerMode === 'app_scheduler' && frequencyType === 'custom' && (!frequency || frequency < 1)) {
      toast.showError('Please enter a valid frequency (minimum 1 hour)')
      return
    }

    if (enabled && (retentionDays < 1 || retentionDays > 365)) {
      toast.showError('Retention period must be between 1 and 365 days')
      return
    }

    if (enabled && !folderLocation.trim()) {
      toast.showError('Backup folder location is required')
      return
    }

    await saveBackups(true)
    toast.showSuccess('Backup configuration saved')
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">Backups Setup</h2>
        <p className="text-muted-foreground">
          Configure backups now, or leave them manual and enable scheduling later from Integrations.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Backup Configuration</CardTitle>
          <CardDescription>Choose how backups are triggered and where storage is verified.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="enable-backups">Enable Backups</Label>
              <p className="text-xs text-muted-foreground">
                Manual backups, app scheduling, and external scheduling use the same configuration.
              </p>
            </div>
            <Switch
              id="enable-backups"
              checked={enabled}
              onCheckedChange={(checked) => onUpdate({ enabled: checked })}
            />
          </div>

          {enabled && (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="trigger-mode">Trigger Mode</Label>
                  <Select
                    id="trigger-mode"
                    value={triggerMode}
                    onChange={(event) => onUpdate({ triggerMode: event.target.value as BackupTriggerMode })}
                  >
                    {Object.entries(BACKUP_TRIGGER_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="destination-type">Backup Destination</Label>
                  <Select
                    id="destination-type"
                    value={destinationType}
                    onChange={(event) => onUpdate({ destinationType: event.target.value as BackupDestinationType })}
                  >
                    {Object.entries(BACKUP_DESTINATION_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {triggerMode === 'app_scheduler' && (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="frequency-type">Backup Frequency</Label>
                    <Select
                      id="frequency-type"
                      value={frequencyType}
                      onChange={(event) => {
                        const newType = event.target.value as 'preset' | 'custom'
                        onUpdate({
                          frequencyType: newType,
                          ...(newType === 'preset' && frequencyType === 'custom' ? { frequency: 8, frequencyUnit: 'hours' as BackupFrequencyUnit } : {}),
                        })
                      }}
                    >
                      <option value="preset">Preset Interval</option>
                      <option value="custom">Custom Interval</option>
                    </Select>
                  </div>

                  {frequencyType === 'preset' ? (
                    <div className="space-y-2">
                      <Label htmlFor="frequency-preset">Interval</Label>
                      <Select
                        id="frequency-preset"
                        value={frequency.toString()}
                        onChange={(event) => onUpdate({ frequency: parseInt(event.target.value) })}
                      >
                        {FREQUENCY_PRESETS.map((preset) => (
                          <option key={preset.value} value={preset.value.toString()}>
                            {preset.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="frequency-custom">Custom Interval</Label>
                      <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
                        <Input
                          id="frequency-custom"
                          type="number"
                          min="1"
                          value={customFrequencyValue}
                          onChange={(event) => {
                            const value = parseInt(event.target.value) || 1
                            onUpdate({ frequency: frequencyUnit === 'days' ? value * 24 : value })
                          }}
                        />
                        <Select
                          value={frequencyUnit}
                          onChange={(event) => {
                            const unit = event.target.value as BackupFrequencyUnit
                            onUpdate({ frequencyUnit: unit, frequency: unit === 'days' ? customFrequencyValue * 24 : customFrequencyValue })
                          }}
                        >
                          <option value="hours">Hours</option>
                          <option value="days">Days</option>
                        </Select>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="retention-preset">Retention Period</Label>
                  <Select
                    id="retention-preset"
                    value={retentionPresetValue}
                    onChange={(event) => {
                      if (event.target.value === '-1') {
                        onUpdate({ retentionUnit: 'days' })
                        return
                      }
                      onUpdate({ retentionUnit: 'days', retentionDays: parseInt(event.target.value) })
                    }}
                  >
                    {RETENTION_PRESETS.map((preset) => (
                      <option key={preset.value} value={preset.value.toString()}>{preset.label}</option>
                    ))}
                  </Select>
                  {retentionPresetValue === '-1' && (
                    <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
                      <Input
                        id="retention-custom"
                        type="number"
                        min="1"
                        max="365"
                        value={customRetentionValue}
                        onChange={(event) => {
                          const value = parseInt(event.target.value) || 1
                          const retentionDaysValue = retentionUnit === 'months'
                            ? value * 30
                            : retentionUnit === 'weeks'
                              ? value * 7
                              : value
                          onUpdate({ retentionDays: Math.min(365, Math.max(1, retentionDaysValue)) })
                        }}
                      />
                      <Select
                        value={retentionUnit}
                        onChange={(event) => {
                          const unit = event.target.value as BackupRetentionUnit
                          const retentionDaysValue = unit === 'months'
                            ? customRetentionValue * 30
                            : unit === 'weeks'
                              ? customRetentionValue * 7
                              : customRetentionValue
                          onUpdate({ retentionUnit: unit, retentionDays: Math.min(365, Math.max(1, retentionDaysValue)) })
                        }}
                      >
                        <option value="days">Days</option>
                        <option value="weeks">Weeks</option>
                        <option value="months">Months</option>
                      </Select>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="folder-location">Local Backup Folder</Label>
                  <Input
                    id="folder-location"
                    type="text"
                    value={folderLocation}
                    onChange={(event) => onUpdate({ folderLocation: event.target.value })}
                    placeholder="backups/"
                  />
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleSkip} disabled={saving} className="flex items-center gap-2">
            <SkipForward className="h-4 w-4" />
            Skip
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save & Continue'}
          </Button>
        </div>
      </div>
    </div>
  )
}
