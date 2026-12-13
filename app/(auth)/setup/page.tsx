'use client'

import Image from 'next/image'
import Link from 'next/link'
import { FormEvent, useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { LockKey, Pulse, ShieldCheck } from '@phosphor-icons/react'
import { SetupWizard } from '@/components/setup/setup-wizard'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const lightThemes = ['cool-mist', 'light']

export default function SetupPage() {
  const { theme } = useTheme()
  const [checking, setChecking] = useState(true)
  const [setupComplete, setSetupComplete] = useState(false)
  const [authorized, setAuthorized] = useState(false)
  const [bootstrapToken, setBootstrapToken] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [currentStep, setCurrentStep] = useState(1)

  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect react-doctor/nextjs-no-client-fetch-for-server-data -- The client-only setup wizard must check both public readiness and its HttpOnly bootstrap session before rendering protected steps.
  useEffect(() => {
    let active = true

    Promise.all([
      fetch('/api/setup/status', { cache: 'no-store' }).then((response) => response.json()),
      fetch('/api/setup/session', { cache: 'no-store' }).then((response) => response.json()),
    ])
      .then(([status, session]) => {
        if (!active) return
        setSetupComplete(Boolean(status.setupComplete))
        setAuthorized(Boolean(session.authorized))
      })
      .catch(() => {
        if (active) setError('Setup readiness could not be verified. Check the database and application logs.')
      })
      .finally(() => {
        if (active) setChecking(false)
      })

    return () => {
      active = false
    }
  }, [])

  const submitBootstrapToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      const response = await fetch('/api/setup/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: bootstrapToken }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        setError(body.error || 'Setup access was denied.')
        return
      }

      setBootstrapToken('')
      setAuthorized(true)
    } catch {
      setError('Setup access could not be verified.')
    } finally {
      setSubmitting(false)
    }
  }

  const isLightTheme = lightThemes.includes(theme || 'charcoal')
  const logoSrc = isLightTheme ? '/brand/stockims-mark-black.png' : '/brand/stockims-mark-white.png'

  if (checking) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-6">
        <Card className="w-full max-w-md p-8 text-center">
          <Pulse className="mx-auto mb-4 h-7 w-7 animate-pulse text-primary" />
          <h1 className="text-xl font-semibold">Checking setup security</h1>
          <p className="mt-2 text-sm text-muted-foreground">Verifying the installation state and setup session.</p>
        </Card>
      </main>
    )
  }

  if (setupComplete) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-6">
        <Card className="w-full max-w-lg p-8 text-center">
          <ShieldCheck className="mx-auto mb-4 h-9 w-9 text-primary" />
          <h1 className="text-2xl font-semibold">Initial setup is locked</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            This installation is already configured. Security, branding, integrations, and users are managed after sign-in.
          </p>
          <Button asChild className="mt-6">
            <Link href="/login">Continue to sign in</Link>
          </Button>
        </Card>
      </main>
    )
  }

  if (!authorized) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-6">
        <Card className="w-full max-w-lg p-8">
          <Image src={logoSrc} alt="StockIMS" width={128} height={128} className="mx-auto h-20 w-20 object-contain" priority />
          <div className="mt-7 text-center">
            <LockKey className="mx-auto mb-3 h-8 w-8 text-primary" />
            <h1 className="text-2xl font-semibold">Secure installation setup</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Enter the one-time bootstrap token supplied in the deployment configuration. Access expires after 15 minutes.
            </p>
          </div>

          <form className="mt-7 space-y-4" onSubmit={submitBootstrapToken}>
            <div className="space-y-2">
              <Label htmlFor="bootstrap-token">Bootstrap token</Label>
              <Input
                id="bootstrap-token"
                type="password"
                autoComplete="off"
                value={bootstrapToken}
                onChange={(event) => setBootstrapToken(event.target.value)}
                minLength={32}
                required
              />
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={submitting || bootstrapToken.length < 32}>
              {submitting ? 'Verifying...' : 'Unlock setup'}
            </Button>
          </form>
        </Card>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-background p-4 lg:p-8">
      <Card className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-[1500px] overflow-hidden lg:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.6fr)]">
        <section className="flex flex-col justify-between border-b border-border bg-muted/20 p-8 lg:border-b-0 lg:border-r lg:p-12">
          <div>
            <Image src={logoSrc} alt="StockIMS" width={128} height={128} className="h-20 w-20 object-contain" priority />
            <p className="mt-8 text-sm font-medium uppercase tracking-[0.2em] text-primary">Protected setup session</p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight">Configure your StockIMS installation</h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-muted-foreground">
              Create the first Owner, select product modules, apply branding, configure backups, and review the installation before it is permanently locked.
            </p>
          </div>
          <p className="mt-8 text-xs text-muted-foreground">Setup step {currentStep} - Copyright StockIMS</p>
        </section>
        <section className="min-w-0 overflow-x-auto p-6 lg:p-12">
          <SetupWizard onStepChange={setCurrentStep} />
        </section>
      </Card>
    </main>
  )
}
