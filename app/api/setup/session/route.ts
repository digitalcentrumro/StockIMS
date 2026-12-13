import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { checkRateLimit, getClientIp } from '@/lib/security'
import { getSetupRuntimeStatus } from '@/lib/setup-status'
import {
  SETUP_SESSION_COOKIE,
  SETUP_SESSION_MAX_AGE_SECONDS,
  createSetupSessionToken,
  setupCookieIsSecure,
  verifyBootstrapToken,
  verifySetupSessionToken,
} from '@/lib/setup-session'

export const dynamic = 'force-dynamic'

const bootstrapSchema = z.object({
  token: z.string().min(32).max(512),
})

export async function GET(request: NextRequest) {
  const status = await getSetupRuntimeStatus()
  const authorized = !status.setupComplete && verifySetupSessionToken(
    request.cookies.get(SETUP_SESSION_COOKIE)?.value,
  )

  return NextResponse.json(
    { authorized, setupComplete: status.setupComplete },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request)
  const rateLimit = checkRateLimit(`setup-bootstrap:${ip}`, 5, 15 * 60 * 1000)
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: 'Too many setup access attempts. Try again later.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil((rateLimit.resetTime - Date.now()) / 1000)) } },
    )
  }

  const status = await getSetupRuntimeStatus()
  if (status.setupComplete) {
    return NextResponse.json({ error: 'Initial setup is already complete.' }, { status: 403 })
  }

  const parsed = bootstrapSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A valid bootstrap token is required.' }, { status: 400 })
  }

  const verification = verifyBootstrapToken(parsed.data.token)
  if (verification === 'not_configured') {
    return NextResponse.json(
      { error: 'STOCKIMS_BOOTSTRAP_TOKEN must be configured with at least 32 characters.' },
      { status: 503 },
    )
  }
  if (verification !== 'valid') {
    return NextResponse.json({ error: 'Invalid bootstrap token.' }, { status: 401 })
  }

  const response = NextResponse.json({ authorized: true })
  response.cookies.set(SETUP_SESSION_COOKIE, createSetupSessionToken(), {
    httpOnly: true,
    secure: setupCookieIsSecure(),
    sameSite: 'strict',
    // The setup session must also reach /api/csrf-token so the pre-authenticated
    // wizard can obtain CSRF protection before the Owner account exists.
    path: '/',
    maxAge: SETUP_SESSION_MAX_AGE_SECONDS,
  })
  return response
}

export async function DELETE() {
  const response = NextResponse.json({ success: true })
  response.cookies.set(SETUP_SESSION_COOKIE, '', {
    httpOnly: true,
    secure: setupCookieIsSecure(),
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  })
  return response
}
