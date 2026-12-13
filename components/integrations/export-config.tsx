'use client'

import React, { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { FileArrowDown, FloppyDisk } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { useQuery } from '@tanstack/react-query'

const FileDown = FileArrowDown
const Save = FloppyDisk

interface ExportConfig {
  enabled: boolean
  availableExports: {
    'custom-office': boolean
    'custom-all': boolean
    'active-employees': boolean
    'inactive-employees': boolean
    'equipment-office': boolean
    'equipment-all': boolean
    'network-office': boolean
    'network-all': boolean
    'licenses': boolean
    'reports': boolean
    'audit-log': boolean
  }
}

interface ExportConfigProps {
  integrationId?: string
  onClose?: () => void
}

const EXPORT_OPTIONS = [
  { id: 'custom-office' as const, label: 'Custom Export Per Office' },
  { id: 'custom-all' as const, label: 'Custom Export for All Offices' },
  { id: 'active-employees' as const, label: 'Export Active Employees' },
  { id: 'inactive-employees' as const, label: 'Export Inactive Employees' },
  { id: 'equipment-office' as const, label: 'Export Equipment Inventory per Office' },
  { id: 'equipment-all' as const, label: 'Export Equipment Inventory for All Offices' },
  { id: 'network-office' as const, label: 'Export Network Equipment per Office' },
  { id: 'network-all' as const, label: 'Export Network Equipment for All Offices' },
  { id: 'licenses' as const, label: 'Export Licenses Inventory' },
  { id: 'reports' as const, label: 'Export Reports Data' },
  { id: 'audit-log' as const, label: 'Export Audit Log' },
]

const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  enabled: true,
  availableExports: {
    'custom-office': true,
    'custom-all': true,
    'active-employees': true,
    'inactive-employees': true,
    'equipment-office': true,
    'equipment-all': true,
    'network-office': true,
    'network-all': true,
    'licenses': true,
    'reports': true,
    'audit-log': true,
  },
}

export function ExportConfig({ integrationId, onClose }: ExportConfigProps) {
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [draft, setDraft] = useState<{
    integrationId?: string
    config: ExportConfig
  } | null>(null)

  const { data: savedConfig = DEFAULT_EXPORT_CONFIG, isLoading: loading, refetch: refetchConfig } = useQuery<ExportConfig>({
    queryKey: ['integration', integrationId, 'export-config'],
    queryFn: async () => {
      if (!integrationId) {
        return DEFAULT_EXPORT_CONFIG
      }

      const res = await fetch(`/api/integrations/${integrationId}`)
      if (!res.ok) {
        throw new Error('Failed to fetch Export config')
      }
      const data = await res.json()
      try {
        const parsedConfig = JSON.parse(data.config) as ExportConfig
        return {
          enabled: data.enabled ?? true,
          availableExports: {
            ...DEFAULT_EXPORT_CONFIG.availableExports,
            ...parsedConfig.availableExports,
          },
        }
      } catch {
        return DEFAULT_EXPORT_CONFIG
      }
    },
  })

  const config = draft && draft.integrationId === integrationId ? draft.config : savedConfig
  const updateConfig = (updater: (current: ExportConfig) => ExportConfig) => {
    setDraft({
      integrationId,
      config: updater(config),
    })
  }

  const handleSave = async () => {
    // Validation: At least one option must be enabled if export is enabled
    if (config.enabled) {
      const hasAnyEnabled = Object.values(config.availableExports).some(v => v === true)
      if (!hasAnyEnabled) {
        toast.showError('At least one export option must be enabled when export is enabled')
        return
      }
    }

    setSaving(true)
    try {
      // Find or create export integration
      const integrationsRes = await fetch('/api/integrations')
      if (!integrationsRes.ok) throw new Error('Failed to fetch integrations')
      const integrations = await integrationsRes.json()
      const exportIntegration = integrations.find((i: any) => i.name === 'export')

      const configToSave = {
        availableExports: config.availableExports,
      }

      if (exportIntegration) {
        // Update existing
        const res = await fetch(`/api/integrations/${exportIntegration.id}`, {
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
      } else {
        // Create new
        const res = await fetch('/api/integrations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'export',
            enabled: config.enabled,
            config: configToSave,
          }),
        })

        if (!res.ok) {
          const error = await res.json()
          throw new Error(error.error || 'Failed to save configuration')
        }
      }

      toast.showSuccess('Export configuration saved successfully')
      setDraft(null)
      await refetchConfig()
      if (onClose) onClose()
    } catch (error: any) {
      console.error('Failed to save Export config:', error)
      toast.showError(error.message || 'Failed to save configuration')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleExport = (exportId: keyof ExportConfig['availableExports']) => {
    updateConfig(prev => ({
      ...prev,
      availableExports: {
        ...prev.availableExports,
        [exportId]: !prev.availableExports[exportId],
      },
    }))
  }

  const handleSelectAll = () => {
    updateConfig(prev => ({
      ...prev,
      availableExports: Object.keys(prev.availableExports).reduce((acc, key) => {
        acc[key as keyof ExportConfig['availableExports']] = true
        return acc
      }, {} as ExportConfig['availableExports']),
    }))
  }

  const handleDeselectAll = () => {
    updateConfig(prev => ({
      ...prev,
      availableExports: Object.keys(prev.availableExports).reduce((acc, key) => {
        acc[key as keyof ExportConfig['availableExports']] = false
        return acc
      }, {} as ExportConfig['availableExports']),
    }))
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8">
          <div className="text-center text-muted-foreground">
            <FileDown className="h-8 w-8 mx-auto mb-2 opacity-50 animate-pulse" />
            <p className="text-sm">Loading Export configuration...</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  const enabledCount = Object.values(config.availableExports).filter(v => v).length

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <FileDown className="h-5 w-5" />
          <div>
            <CardTitle>Export Configuration</CardTitle>
            <CardDescription>
              Configure which export options are available to users
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Enable/Disable */}
        <div className="flex items-center justify-between">
          <div>
            <Label htmlFor="enabled">Enable Export Feature</Label>
            <p className="text-xs text-muted-foreground mt-1">
              Allow users to export data using the configured export options
            </p>
          </div>
          <Switch
            id="enabled"
            checked={config.enabled}
            onCheckedChange={(checked) => updateConfig(prev => ({ ...prev, enabled: checked }))}
          />
        </div>

        {config.enabled && (
          <>
            {/* Export Options */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <Label>Available Export Options</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSelectAll}
                  >
                    Select All
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDeselectAll}
                  >
                    Deselect All
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mb-4">
                {enabledCount} of {EXPORT_OPTIONS.length} options enabled
              </p>
              <div className="space-y-3 max-h-[400px] overflow-y-auto">
                {EXPORT_OPTIONS.map((option) => (
                  <label
                    key={option.id}
                    className="flex items-center space-x-3 p-2 rounded-md hover:bg-muted/50 cursor-pointer"
                  >
                    <Checkbox
                      checked={config.availableExports[option.id]}
                      onCheckedChange={() => handleToggleExport(option.id)}
                    />
                    <span className="text-sm flex-1">{option.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Save Button */}
        <div className="flex justify-end pt-4 border-t">
          <Button onClick={handleSave} disabled={saving}>
            <Save className="h-4 w-4 mr-2" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}













