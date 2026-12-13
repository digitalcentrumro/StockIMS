'use client'

import { useState } from 'react'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { BrandingSettings } from '@/lib/branding'

interface BrandingStepProps {
  data: BrandingSettings
  onUpdate: (data: Partial<BrandingSettings>) => void
  onNext: () => void
  onBack: () => void
}

export function BrandingStep({ data, onUpdate, onNext, onBack }: BrandingStepProps) {
  const [logoError, setLogoError] = useState('')

  const handleLogoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setLogoError('Logo must be a JPEG, PNG, or WebP image.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setLogoError('Logo image must be smaller than 2 MB.')
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') return
      setLogoError('')
      onUpdate({ logoUrl: reader.result })
    }
    reader.onerror = () => setLogoError('The logo image could not be read.')
    reader.readAsDataURL(file)
  }

  const handleNext = () => {
    onUpdate({
    configured: Boolean(data.workspaceName.trim() || data.websiteUrl.trim() || data.applicationDescription.trim() || data.logoUrl.trim()),
    })
    onNext()
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">Workspace Branding</h2>
        <p className="text-muted-foreground">
          Add optional organization details. StockIMS remains visible for licensing and product identity.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Organization Details</CardTitle>
          <CardDescription>These fields can be changed later by an administrator.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="workspaceName">Workspace / Company Name</Label>
            <Input
              id="workspaceName"
              value={data.workspaceName}
              onChange={(event) => onUpdate({ workspaceName: event.target.value })}
              placeholder="Acme Logistics"
            />
          </div>

              <div className="space-y-2">
                <Label htmlFor="websiteUrl">Website URL</Label>
            <Input
              id="websiteUrl"
              value={data.websiteUrl}
              onChange={(event) => onUpdate({ websiteUrl: event.target.value })}
              placeholder="https://example.com"
            />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="applicationDescription">Application Description</Label>
                <Input
                  id="applicationDescription"
                  value={data.applicationDescription}
                  onChange={(event) => onUpdate({ applicationDescription: event.target.value })}
                  placeholder="IT Operations Management Software"
                />
              </div>

          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="brandingLogo">Company Logo</Label>
            <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-muted/20 p-3 sm:flex-row sm:items-center">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-background">
                {data.logoUrl ? (
                  <Image src={data.logoUrl} alt="Uploaded company logo" width={64} height={64} className="h-full w-full object-contain p-1" unoptimized />
                ) : (
                  <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">No logo</span>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <Input id="brandingLogo" type="file" accept="image/jpeg,image/png,image/webp" onChange={handleLogoUpload} />
                <p className="text-xs text-muted-foreground">Upload a JPEG, PNG, or WebP image up to 2 MB. If empty, the StockIMS logo is used.</p>
                {logoError ? <p className="text-xs text-destructive">{logoError}</p> : null}
              </div>
              {data.logoUrl ? (
                <Button type="button" variant="outline" size="sm" onClick={() => { setLogoError(''); onUpdate({ logoUrl: '' }) }}>
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button onClick={handleNext}>Continue</Button>
      </div>
    </div>
  )
}
