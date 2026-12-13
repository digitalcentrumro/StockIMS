'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/providers/toast-context'
import { CheckCircle, SpinnerGap } from '@phosphor-icons/react'
import type { SetupData } from '../setup-wizard'

const CheckCircle2 = CheckCircle
const Loader2 = SpinnerGap

interface FinishStepProps {
  setupData: SetupData
  onComplete: () => void
}

export function FinishStep({ setupData, onComplete }: FinishStepProps) {
  const toast = useToast()
  const [completing, setCompleting] = useState(false)

  const handleComplete = async () => {
    setCompleting(true)
    try {
      const res = await fetch('/api/setup/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(setupData),
      })

      if (res.ok) {
        toast.showSuccess('Setup completed successfully!')
        // Small delay to show success message
        setTimeout(() => {
          onComplete()
        }, 1000)
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to complete setup')
        setCompleting(false)
      }
    } catch (error) {
      console.error('Failed to complete setup:', error)
      toast.showError('Failed to complete setup')
      setCompleting(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <div className="flex justify-center mb-4">
          <div className="rounded-full bg-primary/10 p-4">
            <CheckCircle2 className="h-12 w-12 text-primary" />
          </div>
        </div>
        <h2 className="text-2xl font-bold">Setup Complete!</h2>
        <p className="text-muted-foreground">
          StockIMS has been configured successfully.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>What&apos;s Next?</CardTitle>
          <CardDescription>
            You&apos;re all set! Here&apos;s what you can do next:
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-medium">Start Managing Your Inventory</p>
              <p className="text-sm text-muted-foreground">
                Add equipment, track assets, manage employees, licenses, networking, and IT operations
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-medium">Configure Microsoft SSO (Optional)</p>
              <p className="text-sm text-muted-foreground">
                Open Manage &gt; Integrations &gt; Azure SSO &gt; Instructions for the exact Microsoft Entra app-registration, redirect URI, deployment-variable, and restart steps. SSO credentials cannot be saved inside StockIMS.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-medium">Configure Additional Settings</p>
              <p className="text-sm text-muted-foreground">
                Visit Manage to customize integrations, backups, branding, and preferences
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-medium">Invite Team Members</p>
              <p className="text-sm text-muted-foreground">
                Add users and assign them appropriate roles
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-center">
        <Button
          onClick={handleComplete}
          disabled={completing}
          size="lg"
          className="flex items-center gap-2"
        >
          {completing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Completing Setup...
            </>
          ) : (
            <>
              Go to Log In
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
