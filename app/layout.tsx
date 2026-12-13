import type { Metadata } from 'next'
import type { Session } from 'next-auth'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans/700.css'
import './globals.css'
import { Providers } from './providers'
import { headers } from 'next/headers'
import { getCurrentSession } from '@/lib/server/auth-session'
import { isDemoMode } from '@/lib/demo-mode'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'StockIMS - IT Operations Management Software',
  description: 'Complete IT Operations Management Software available for full acquisition.',
  icons: {
    icon: [
      { url: '/brand/stockims-mark-white-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/brand/stockims-mark-white-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/brand/stockims-mark-white-48.png', sizes: '48x48', type: 'image/png' },
      { url: '/brand/stockims-mark-white-128.png', sizes: '128x128', type: 'image/png' },
      { url: '/brand/stockims-mark-white-256.png', sizes: '256x256', type: 'image/png' },
      { url: '/brand/stockims-mark-white-512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: ['/brand/stockims-mark-white-32.png'],
    apple: [{ url: '/brand/stockims-mark-white-256.png', sizes: '256x256', type: 'image/png' }],
  },
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const requestHeaders = await headers()
  let session: Session | null = null
  try {
    session = await getCurrentSession()
  } catch (error) {
    // A transient database outage should still render the stable shell/error
    // state instead of aborting the entire Server Components response.
    console.warn('Session lookup temporarily unavailable while rendering the root layout:', error)
  }
  const nonce = requestHeaders.get('x-nonce') ?? undefined
  const deploymentEnvironment = isDemoMode()
    ? 'demo'
    : process.env.NEXT_PUBLIC_DEPLOYMENT_ENV || process.env.NEXT_PUBLIC_APP_ENV || process.env.NODE_ENV || 'development'

  return (
    <html lang="en" data-deployment-environment={deploymentEnvironment} suppressHydrationWarning>
      <body>
        <Providers nonce={nonce} session={session}>{children}</Providers>
      </body>
    </html>
  )
}
