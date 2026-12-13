'use client'

import { useEffect, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'

function MicrosoftCallbackContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const error = searchParams.get('error')
  const isPopup = typeof window !== 'undefined' && Boolean(window.opener)

  const { data: callbackUser, isError: callbackUserError } = useQuery({
    queryKey: ['microsoft-login-callback-user'],
    enabled: isPopup && !error,
    retry: false,
    queryFn: async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 1000))
      const res = await fetch('/api/users/me')
      if (!res.ok) {
        throw new Error('Not authenticated')
      }
      return res.json()
    },
  })

  useEffect(() => {
    // Send message to parent window if in popup
    if (window.opener) {
      // Check if we have an error from NextAuth
      if (error) {
        // NextAuth error (like AccessDenied, Configuration, etc.)
        let errorMessage = 'Microsoft login failed'
        
        // Check if error is due to setup not being complete
        if (error === 'SetupNotComplete' || error.includes('setup')) {
          errorMessage = 'Setup is not complete. Please complete the setup wizard before logging in.'
        } else if (error === 'AccessDenied') {
          errorMessage = 'Access denied. Please make sure Azure SSO is properly configured and your Microsoft account has permission.'
        } else if (error === 'Configuration') {
          errorMessage = 'Azure SSO is not properly configured. Please contact your administrator.'
        } else if (error === 'azure-ad') {
          errorMessage = 'Azure AD provider is not configured. Please make sure Azure SSO is set up correctly.'
        } else {
          errorMessage = `Login failed: ${error}`
        }
        
        window.opener?.postMessage(
          {
            type: 'MICROSOFT_LOGIN_ERROR',
            error: errorMessage,
            setupRequired: error === 'SetupNotComplete' || error.includes('setup'),
          },
          window.location.origin
        )
        window.close()
        return
      }

      if (callbackUser) {
        window.opener?.postMessage(
          {
            type: 'MICROSOFT_LOGIN_SUCCESS',
            email: callbackUser.email || callbackUser.username,
            username: callbackUser.username,
            name: callbackUser.name,
          },
          window.location.origin
        )
        window.close()
      } else if (callbackUserError) {
        window.opener?.postMessage(
          {
            type: 'MICROSOFT_LOGIN_ERROR',
            error: 'Failed to authenticate. Please try again.',
          },
          window.location.origin
        )
        window.close()
      }
    } else {
      // Not in popup, check for errors first
      if (error) {
        // If setup not complete, redirect to login which will show the setup dialog
        if (error === 'SetupNotComplete' || error.includes('setup')) {
          // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- OAuth callback result is resolved client-side after popup/query handling.
          router.push('/login?error=SetupNotComplete')
        } else {
          // Other errors, redirect to login with error
          // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- OAuth callback result is resolved client-side after popup/query handling.
          router.push(`/login?error=${error}`)
        }
      } else {
        // No error, redirect to dashboard
        // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- OAuth callback result is resolved client-side after popup/query handling.
        router.push('/dashboard')
      }
    }
  }, [callbackUser, callbackUserError, error, router])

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
