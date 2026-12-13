'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/providers/toast-context'
import { SkipForward } from '@phosphor-icons/react'

interface QRProtectionStepProps {
  data: {
    enabled: boolean
    pin: string
    configured: boolean
  }
  onUpdate: (data: Partial<QRProtectionStepProps['data']>) => void
  onNext: () => void
  onBack: () => void
}

function useQRProtectionStep({ data, onUpdate, onNext, onBack}: QRProtectionStepProps) {
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const { enabled } = data

  const handleSkip = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/setup/qr-protection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
        }),
      })

      if (res.ok) {
        onUpdate({ enabled: true, configured: true })
        onNext()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save QR Protection configuration')
      }
    } catch (error) {
      console.error('Failed to save QR Protection config:', error)
      toast.showError('Failed to save configuration')
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/setup/qr-protection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
        }),
      })

      if (res.ok) {
        onUpdate({
          enabled,
          pin: '',
          configured: true,
        })
        toast.showSuccess('QR Protection configuration saved')
        onNext()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save QR Protection configuration')
      }
    } catch (error) {
      console.error('Failed to save QR Protection config:', error)
      toast.showError('Failed to save configuration')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">QR Protection Setup</h2>
        <p className="text-muted-foreground">
          Choose whether StockIMS should show QR codes for authenticated employee and equipment access.
        </p>
      </div>

      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- Setup wizard QR protection is controlled by client step state and validation. */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!saving) {
            handleSave()
          }
        }}
      >
        <input
          type="text"
          name="username"
          autoComplete="username"
          tabIndex={-1}
          className="sr-only"
          aria-hidden="true"
        />
      <Card>
        <CardHeader>
          <CardTitle>QR Protection Configuration</CardTitle>
          <CardDescription>
            QR scans require a logged-in StockIMS session. Public PIN-based access is no longer exposed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="enable-qr">Enable QR Protection</Label>
              <p className="text-xs text-muted-foreground">
                Show QR codes that open authenticated employee and equipment pages
              </p>
            </div>
            <Switch
              id="enable-qr"
              checked={enabled}
              onCheckedChange={(checked) => onUpdate({ enabled: checked })}
            />
          </div>
          <div className="rounded-md border border-border/80 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            When disabled, QR widgets and printable QR labels are hidden. Existing scans no longer expose public data.
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
          <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleSkip}
              disabled={saving}
              className="flex items-center gap-2"
            >
            <SkipForward className="h-4 w-4" />
            Skip
          </Button>
          <Button 
              type="submit"
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Save & Continue'}
          </Button>
        </div>
      </div>
      </form>
    </div>
  )
}

export function QRProtectionStep(props: QRProtectionStepProps) {
  return useQRProtectionStep(props)
}
