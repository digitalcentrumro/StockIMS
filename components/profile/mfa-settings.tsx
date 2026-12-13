'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/components/providers/toast-context'
import { signOutToLogin } from '@/lib/client-sign-out'
import { fetchWithCsrf } from '@/lib/utils'

type MfaStatus = {
  mfaEnabled: boolean
  mfaEnabledAt: string | null
}

export function MfaSettings({ authProvider, readOnly = false }: { authProvider: string | null; readOnly?: boolean }) {
  const toast = useToast()
  const { data: status = null } = useQuery<MfaStatus>({
    queryKey: ['current-user-mfa-status'],
    enabled: authProvider !== 'microsoft',
    queryFn: async () => {
      const response = await fetch('/api/users/me/mfa', { cache: 'no-store' })
      if (!response.ok) throw new Error('Failed to load MFA status')
      return response.json()
    },
    retry: false,
    staleTime: 30_000,
  })
  const [secret, setSecret] = useState('')
  const [otpauthUri, setOtpauthUri] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)

  if (authProvider === 'microsoft') {
    return (
      <div className="space-y-2 rounded-lg border bg-muted/50 p-3">
        <Label className="text-xs text-muted-foreground">Multi-factor authentication</Label>
        <p className="text-xs text-muted-foreground">
          MFA is managed by your organization&apos;s Microsoft Entra policy.
        </p>
      </div>
    )
  }

  const beginEnrollment = async () => {
    setBusy(true)
    try {
      const response = await fetchWithCsrf('/api/users/me/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'begin' }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to start MFA enrollment')
      setSecret(result.secret)
      setOtpauthUri(result.otpauthUri)
      setCode('')
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Unable to start MFA enrollment')
    } finally {
      setBusy(false)
    }
  }

  const enableMfa = async () => {
    setBusy(true)
    try {
      const response = await fetchWithCsrf('/api/users/me/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enable', secret, code }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to enable MFA')
      toast.showSuccess('MFA enabled. Sign in again using your authenticator code.')
      await signOutToLogin()
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Unable to enable MFA')
    } finally {
      setBusy(false)
    }
  }

  const disableMfa = async () => {
    setBusy(true)
    try {
      const response = await fetchWithCsrf('/api/users/me/mfa', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to disable MFA')
      toast.showSuccess('MFA disabled. Sign in again to continue.')
      await signOutToLogin()
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Unable to disable MFA')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
      <div>
        <Label className="text-xs">Multi-factor authentication</Label>
        <p className="mt-1 text-xs text-muted-foreground">
          {status?.mfaEnabled ? 'Enabled for this local account.' : 'Protect this local account with an authenticator app.'}
        </p>
        {readOnly ? <p className="mt-1 text-xs text-muted-foreground">MFA changes are disabled in the public demo.</p> : null}
      </div>

      {!readOnly && !status?.mfaEnabled && !secret ? (
        <Button type="button" variant="outline" size="sm" onClick={beginEnrollment} disabled={busy}>
          Set up authenticator
        </Button>
      ) : null}

      {!readOnly && !status?.mfaEnabled && otpauthUri ? (
        <div className="space-y-3">
          <div className="inline-flex rounded-md bg-white p-3">
            <QRCodeSVG value={otpauthUri} size={160} />
          </div>
          <p className="break-all font-mono text-[11px] text-muted-foreground">{secret}</p>
          <div className="space-y-1">
            <Label htmlFor="mfa-confirm-code" className="text-xs">Six-digit code</Label>
            <Input id="mfa-confirm-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
          </div>
          <Button type="button" size="sm" onClick={enableMfa} disabled={busy || code.length !== 6}>
            Confirm and enable
          </Button>
        </div>
      ) : null}

      {!readOnly && status?.mfaEnabled ? (
        <div className="space-y-2">
          <Label htmlFor="mfa-disable-code" className="text-xs">Current authenticator code</Label>
          <Input id="mfa-disable-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
          <Button type="button" variant="destructive" size="sm" onClick={disableMfa} disabled={busy || code.length !== 6}>
            Disable MFA
          </Button>
        </div>
      ) : null}
    </div>
  )
}
