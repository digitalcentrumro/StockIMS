'use client'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ArrowRight, Gear, Lightning } from '@phosphor-icons/react'

const Settings2 = Gear
const Zap = Lightning

interface WelcomeStepProps {
  selectedPath: 'quick' | 'advanced'
  onSelectPath: (path: 'quick' | 'advanced') => void
}

export function WelcomeStep({ selectedPath, onSelectPath }: WelcomeStepProps) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">Welcome to Setup</h2>
        <p className="text-muted-foreground">
          Choose how much you want to configure now. Quick Configure gets StockIMS usable fast with safe defaults.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className={selectedPath === 'quick' ? 'border-primary' : undefined}>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Zap className="h-5 w-5 text-primary" />
              <CardTitle>Quick Configure</CardTitle>
            </div>
            <CardDescription>Recommended for first launch and most self-hosted deployments.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>Creates the owner account, optional workspace branding, roles, and default system settings.</p>
              <p>Ticketing, QR protection, and backup scheduling can be adjusted later.</p>
            </div>
            <Button onClick={() => onSelectPath('quick')} className="w-full">
              Start Quick Configure
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </CardContent>
        </Card>

        <Card className={selectedPath === 'advanced' ? 'border-primary' : undefined}>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Settings2 className="h-5 w-5 text-primary" />
              <CardTitle>Advanced Setup</CardTitle>
            </div>
            <CardDescription>Configure tickets, QR protection, and backups during setup.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>Use this when you already know the deployment policy and integrations for the organization.</p>
              <p>Every setting can still be changed later by an administrator.</p>
            </div>
            <Button variant="outline" onClick={() => onSelectPath('advanced')} className="w-full">
              Start Advanced Setup
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
