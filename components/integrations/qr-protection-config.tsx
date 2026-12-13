'use client'

import React, { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { FloppyDisk, Lock } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { useQuery, useQueryClient } from '@tanstack/react-query'

const Save = FloppyDisk

interface QRProtectionConfig {
  enabled: boolean
  lastChanged: string | null
}

interface QRProtectionConfigProps {
  onClose?: () => void
}

function useQRProtectionConfig({ onClose }: QRProtectionConfigProps = {}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)
  const [configDraft, setConfigDraft] = useState<Partial<QRProtectionConfig>>({})
  const { data: loadedConfig, isLoading: loading } = useQuery<QRProtectionConfig>({
    queryKey: ['qr-protection-config'],
    queryFn: async () => {
      const res = await fetch('/api/integrations/qr-protection')
      if (!res.ok) {
        throw new Error('Failed to fetch QR Protection config')
      }
      return res.json()
    },
  })
  const config: QRProtectionConfig = {
    enabled: true,
    lastChanged: null,
    ...loadedConfig,
    ...configDraft,
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/integrations/qr-protection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: config.enabled,
        }),
      })

      if (res.ok) {
        toast.showSuccess('QR Protection configuration saved successfully')
        setConfigDraft({})
        await queryClient.invalidateQueries({ queryKey: ['qr-protection-config'] })
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save configuration')
      }
    } catch (error) {
      console.error('Failed to save QR Protection config:', error)
      toast.showError('Failed to save configuration')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8">
          <div className="text-center text-muted-foreground">
            <Lock className="h-8 w-8 mx-auto mb-2 opacity-50 animate-pulse" />
            <p className="text-sm">Loading QR Protection configuration...</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5" />
          <div>
            <CardTitle>QR Protection</CardTitle>
            <CardDescription>
              Control whether authenticated QR code links are available in the application
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Enable/Disable */}
        <div className="flex items-center justify-between">
          <div>
            <Label htmlFor="enabled">Enable QR Codes</Label>
            <p className="text-xs text-muted-foreground mt-1">
              When enabled, QR codes open authenticated StockIMS pages. Public PIN access is no longer exposed.
            </p>
          </div>
          <Switch
            id="enabled"
            checked={config.enabled}
            onCheckedChange={(checked) => setConfigDraft((prev) => ({ ...prev, enabled: checked }))}
          />
        </div>

        <div className="rounded-md border border-border/80 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          QR scans now require a logged-in StockIMS session and route users to the relevant employee or equipment
          page. If QR Codes are disabled, employee QR widgets and printable equipment QR labels are hidden.
        </div>

        {config.lastChanged && (
          <div className="text-xs text-muted-foreground">
            Last changed: {new Date(config.lastChanged).toLocaleString('en-US', { timeZone: 'UTC' })} UTC
          </div>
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

export function QRProtectionConfig(props: QRProtectionConfigProps = {}) {
  return useQRProtectionConfig(props)
}
