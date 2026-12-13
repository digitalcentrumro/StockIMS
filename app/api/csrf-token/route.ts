import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { createCsrfToken } from '@/lib/csrf'
import { getSetupRuntimeStatus } from '@/lib/setup-status'
import { SETUP_SESSION_COOKIE, verifySetupSessionToken } from '@/lib/setup-session'

/**
 * Get CSRF token for authenticated users
 * This endpoint should be called by the frontend to get a CSRF token
 * Token should be included in X-CSRF-Token header for POST/PUT/DELETE requests
 */
export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    let setupAuthorized = false

    if (!session?.user) {
      const setup = await getSetupRuntimeStatus()
      setupAuthorized = !setup.setupComplete && verifySetupSessionToken(
        request.cookies.get(SETUP_SESSION_COOKIE)?.value,
      )
    }

    if (!session?.user && !setupAuthorized) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }
    
    const { signedToken } = await createCsrfToken()
    
    return NextResponse.json({ token: signedToken })
  } catch {
    return NextResponse.json(
      { error: 'Failed to generate CSRF token' },
      { status: 500 }
    )
  }
}
