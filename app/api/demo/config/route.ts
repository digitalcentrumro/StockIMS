import { NextResponse } from 'next/server'
import { getDemoPassword, getDemoResetMinutes, getDemoSessionTtlMinutes, getDemoUsername, isDemoMode, isDemoSessionOverlayEnabled } from '@/lib/demo-mode'

export const dynamic = 'force-dynamic'

export async function GET() {
  const enabled = isDemoMode()
  return NextResponse.json(
    enabled
      ? {
          enabled: true,
          username: getDemoUsername(),
          password: getDemoPassword(),
          sessionOverlay: isDemoSessionOverlayEnabled(),
          sessionTtlMinutes: getDemoSessionTtlMinutes(),
          ...(!isDemoSessionOverlayEnabled() ? { resetMinutes: getDemoResetMinutes() } : {}),
        }
      : { enabled: false },
    { headers: { 'Cache-Control': 'no-store, private' } },
  )
}
