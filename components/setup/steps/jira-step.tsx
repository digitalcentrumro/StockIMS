'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/providers/toast-context'
import { SkipForward } from '@phosphor-icons/react'
import {
  TICKET_PLATFORM_OPTIONS,
  getPlatformUrlTemplate,
  type TicketSettingsConfig,
} from '@/lib/ticket-settings'

interface JiraStepProps {
  data: TicketSettingsConfig & {
    configured: boolean
  }
  onUpdate: (data: Partial<JiraStepProps['data']>) => void
  onNext: () => void
  onBack: () => void
}

export function JiraStep({ data, onUpdate, onNext, onBack }: JiraStepProps) {
  const toast = useToast()
  const [saving, setSaving] = useState(false)

  const getPayload = () => ({
    platform: data.platform,
    urlTemplate: data.urlTemplate,
    onboardingFormat: data.onboardingFormat,
    offboardingFormat: data.offboardingFormat,
    requestFormat: data.requestFormat,
    purchaseFormat: data.purchaseFormat,
    fieldUsage: data.fieldUsage,
  })

  const handlePlatformChange = (platform: string) => {
    const selectedPlatform = platform as TicketSettingsConfig['platform']
    onUpdate({
      platform: selectedPlatform,
      urlTemplate: getPlatformUrlTemplate(selectedPlatform),
    })
  }

  const handleSkip = async () => {
    // Save defaults
    setSaving(true)
    try {
      const res = await fetch('/api/setup/ticket-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(getPayload()),
      })

      if (res.ok) {
        onUpdate({ configured: true })
        onNext()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save ticketing configuration')
      }
    } catch (error) {
      console.error('Failed to save ticketing config:', error)
      toast.showError('Failed to save configuration')
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const payload = getPayload()
      const res = await fetch('/api/setup/ticket-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (res.ok) {
        onUpdate({
          ...payload,
          configured: true,
        })
        toast.showSuccess('Ticketing configuration saved')
        onNext()
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save ticketing configuration')
      }
    } catch (error) {
      console.error('Failed to save ticketing config:', error)
      toast.showError('Failed to save configuration')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">Ticketing Setup</h2>
        <p className="text-muted-foreground">
          Configure ticket formats and the URL structure for optional external ticket linking. Defaults are pre-filled.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ticket Configuration</CardTitle>
          <CardDescription>
            Set up ticket formats and base URL. You can modify these or use the defaults.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ticket-platform">Ticket Platform</Label>
              <Select
                id="ticket-platform"
                value={data.platform}
                onChange={(e) => handlePlatformChange(e.target.value)}
              >
                {TICKET_PLATFORM_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="url-template">URL Structure</Label>
              <Input
                id="url-template"
                type="text"
                value={data.urlTemplate}
                onChange={(e) => onUpdate({ urlTemplate: e.target.value })}
                placeholder="https://example.com/tickets/{ticket}"
              />
              <p className="text-xs text-muted-foreground">Use {'{ticket}'} where the ticket ID should be inserted.</p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="onboarding-format">Onboarding Ticket Format</Label>
            <Input
              id="onboarding-format"
              type="text"
              value={data.onboardingFormat}
              onChange={(e) => onUpdate({ onboardingFormat: e.target.value })}
              placeholder="REQ-XXXX"
            />
            <p className="text-xs text-muted-foreground">
              Format for onboarding tickets (e.g., REQ-XXXX)
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="offboarding-format">Offboarding Ticket Format</Label>
            <Input
              id="offboarding-format"
              type="text"
              value={data.offboardingFormat}
              onChange={(e) => onUpdate({ offboardingFormat: e.target.value })}
              placeholder="REQ-XXXX"
            />
            <p className="text-xs text-muted-foreground">
              Format for offboarding tickets (e.g., REQ-XXXX)
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="request-format">Request Ticket Format</Label>
            <Input
              id="request-format"
              type="text"
              value={data.requestFormat}
              onChange={(e) => onUpdate({ requestFormat: e.target.value })}
              placeholder="REQ-XXXX"
            />
            <p className="text-xs text-muted-foreground">
              Format for assignment, recovery, and transfer request tickets (e.g., REQ-XXXX)
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="purchase-format">Purchase Ticket Format</Label>
            <Input
              id="purchase-format"
              type="text"
              value={data.purchaseFormat}
              onChange={(e) => onUpdate({ purchaseFormat: e.target.value })}
              placeholder="PUR-XXXX"
            />
            <p className="text-xs text-muted-foreground">
              Format for purchase tickets (e.g., PUR-XXXX)
            </p>
          </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleSkip} disabled={saving} className="flex items-center gap-2">
            <SkipForward className="h-4 w-4" />
            Skip (Use Defaults)
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save & Continue'}
          </Button>
        </div>
      </div>
    </div>
  )
}
