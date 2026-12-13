'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { WarningCircle } from '@phosphor-icons/react'

const AlertCircle = WarningCircle

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('Dashboard error:', error)
  }, [error])

  const supportReference = error.digest

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="max-w-md space-y-4 text-center">
        <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
        <h2 className="text-2xl font-bold">This page couldn&apos;t be loaded</h2>
        <p className="text-muted-foreground">
          Something interrupted this page. Your data was not changed. Try again, or return to the dashboard.
        </p>
        {supportReference && (
          <p className="text-xs text-muted-foreground">
            Support reference: <code>{supportReference}</code>
          </p>
        )}
        <div className="flex gap-2 justify-center">
          <Button onClick={reset} variant="default">
            Try again
          </Button>
          <Button onClick={() => window.location.href = '/dashboard'} variant="outline">
            Return to dashboard
          </Button>
        </div>
      </div>
    </div>
  )
}
