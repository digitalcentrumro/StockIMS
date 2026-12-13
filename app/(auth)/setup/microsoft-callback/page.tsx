'use client'


import { useEffect, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQueryClient } from '@tanstack/react-query'

function MicrosoftCallbackContent() {
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const error = searchParams.get('error')
  const microsoftSuccess = searchParams.get('microsoft_success') === 'true'
  const isPopup = typeof window !== 'undefined' && Boolean(window.opener)

  const {
    mutate: completeMicrosoftLogin,
    data: callbackUser,
    error: callbackError,
    isIdle: callbackIdle,
  } = useMutation({
    mutationFn: async () => {
      if (!microsoftSuccess) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000))
      }

      const res = await fetch('/api/setup/microsoft-callback', {
        method: 'POST',
        credentials: 'include',
      })

      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.user) {
        throw new Error(data?.error || 'Failed to complete Microsoft login')
      }

      return data.user as { email?: string; username: string; name?: string | null }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['setup'] })
    },
  })

  useEffect(() => {
    if (isPopup && !error && callbackIdle) {
      completeMicrosoftLogin()
    }
  }, [callbackIdle, completeMicrosoftLogin, error, isPopup])

  useEffect(() => {
    if (!window.opener) {
      window.location.href = '/setup'
      return
    }

    const sendError = (message: string) => {
      window.opener?.postMessage(
        {
          type: 'MICROSOFT_LOGIN_ERROR',
          error: message,
        },
        window.location.origin
      )
      window.close()
    }

    const sendSuccess = (user: { email?: string; username: string; name?: string | null }) => {
      window.opener?.postMessage(
        {
          type: 'MICROSOFT_LOGIN_SUCCESS',
          email: user.email || user.username,
          username: user.username,
          name: user.name,
        },
        window.location.origin
      )
      window.close()
    }

    if (error) {
      let errorMessage = 'Microsoft login failed'

      if (error === 'AccessDenied') {
        errorMessage = 'Access denied. Please make sure Azure SSO is properly configured in step 2 and your Microsoft account has permission. You may need to refresh the page or restart the server after configuring Azure SSO.'
      } else if (error === 'Configuration') {
        errorMessage = 'Azure SSO is not properly configured. Please configure it in step 2 first, then refresh this page.'
      } else if (error === 'callback_requires_post') {
        errorMessage = 'Microsoft login callback must be completed from the setup page.'
      } else {
        errorMessage = `Login failed: ${error}. Please check your Azure SSO configuration in step 2.`
      }

      sendError(errorMessage)
      return
    }

    if (callbackUser) {
      sendSuccess(callbackUser)
    } else if (callbackError) {
      sendError(callbackError instanceof Error ? callbackError.message : 'Failed to complete Microsoft login')
    }
  }, [callbackError, callbackUser, error])

  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="text-center">
        <p className="text-muted-foreground">Completing Microsoft login...</p>
      </div>
    </div>
  )
}

export default function MicrosoftCallbackPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    }>
      <MicrosoftCallbackContent />
    </Suspense>
  )
}
