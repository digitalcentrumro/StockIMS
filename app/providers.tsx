'use client'

import { SessionProvider } from 'next-auth/react'
import { ThemeProvider, useTheme } from 'next-themes'
import { ToastProvider } from '@/components/providers/toast-provider'
import { ActionDialogsProvider } from '@/components/providers/action-dialogs-provider'
import { UiScaleProvider } from '@/components/providers/ui-scale-provider'
import { ReactQueryProvider } from '@/lib/react-query'
import { useEffect } from 'react'
import type { Session } from 'next-auth'

// Initialize fetch wrapper for CSRF token support
if (typeof window !== 'undefined') {
  import('@/lib/fetch-wrapper')
}

function normalizeTheme(theme: string | undefined) {
  if (theme === 'cool-mist' || theme === 'light') return 'cool-mist'
  return 'charcoal'
}

function ThemeDomSync() {
  const { theme } = useTheme()

  useEffect(() => {
    const normalizedTheme = normalizeTheme(theme)
    const root = document.documentElement

    root.setAttribute('data-theme', normalizedTheme)
    root.classList.remove('charcoal', 'cool-mist')
    root.classList.add(normalizedTheme)
    root.classList.toggle('dark', normalizedTheme === 'charcoal')
    root.classList.toggle('light', normalizedTheme === 'cool-mist')
  }, [theme])

  return null
}

export function Providers({
  children,
  nonce,
  session,
}: {
  children: React.ReactNode
  nonce?: string
  session: Session | null
}) {
  // Ensure fetch wrapper is loaded
  useEffect(() => {
    import('@/lib/fetch-wrapper')
  }, [])

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="charcoal"
      enableSystem={false}
      themes={['dark', 'light', 'charcoal', 'cool-mist', 'system']}
      nonce={nonce}
    >
      <ThemeDomSync />
      <ReactQueryProvider>
        <SessionProvider session={session} refetchOnWindowFocus={false} refetchInterval={0}>
          <UiScaleProvider>
            <ToastProvider>
              <ActionDialogsProvider>{children}</ActionDialogsProvider>
            </ToastProvider>
          </UiScaleProvider>
        </SessionProvider>
      </ReactQueryProvider>
    </ThemeProvider>
  )
}
