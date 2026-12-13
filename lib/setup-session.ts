import { createHmac, randomBytes, timingSafeEqual } from 'crypto'
import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { getSetupRuntimeStatus } from './setup-status'

export const SETUP_SESSION_COOKIE = 'stockims-setup-session'
export const SETUP_SESSION_MAX_AGE_SECONDS = 15 * 60

type SetupSessionPayload = {
  version: 1
  expiresAt: number
  nonce: string
}

function getSigningSecret(): string | null {
  const secret = process.env.STOCKIMS_SETUP_SESSION_SECRET || process.env.NEXTAUTH_SECRET
  return secret && secret.length >= 32 ? secret : null
}

function signPayload(encodedPayload: string, secret: string): string {
  return createHmac('sha256', secret).update(encodedPayload).digest('base64url')
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

export function verifyBootstrapToken(providedToken: string): 'valid' | 'invalid' | 'not_configured' {
  const expectedToken = process.env.STOCKIMS_BOOTSTRAP_TOKEN
  if (!expectedToken || expectedToken.length < 32) {
    return 'not_configured'
  }

  const providedDigest = createHmac('sha256', expectedToken).update(providedToken).digest('hex')
  const expectedDigest = createHmac('sha256', expectedToken).update(expectedToken).digest('hex')
  return safeEqual(providedDigest, expectedDigest) ? 'valid' : 'invalid'
}

export function createSetupSessionToken(): string {
  const secret = getSigningSecret()
  if (!secret) {
    throw new Error('NEXTAUTH_SECRET or STOCKIMS_SETUP_SESSION_SECRET must be at least 32 characters')
  }

  const payload: SetupSessionPayload = {
    version: 1,
    expiresAt: Date.now() + SETUP_SESSION_MAX_AGE_SECONDS * 1000,
    nonce: randomBytes(24).toString('base64url'),
  }
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${encodedPayload}.${signPayload(encodedPayload, secret)}`
}

export function verifySetupSessionToken(token: string | null | undefined): boolean {
  if (!token) return false

  const secret = getSigningSecret()
  if (!secret) return false

  const [encodedPayload, signature] = token.split('.')
  if (!encodedPayload || !signature || !safeEqual(signature, signPayload(encodedPayload, secret))) {
    return false
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as SetupSessionPayload
    return payload.version === 1 && Number.isFinite(payload.expiresAt) && payload.expiresAt > Date.now()
  } catch {
    return false
  }
}

export function setupCookieIsSecure(): boolean {
  const appUrl = process.env.STOCKIMS_APP_URL || process.env.NEXTAUTH_URL || ''
  return appUrl.startsWith('https://')
}

export async function enforceSetupSession(request: NextRequest): Promise<NextResponse | null> {
  try {
    const status = await getSetupRuntimeStatus()
    if (status.setupComplete) {
      return NextResponse.json(
        { error: 'Initial setup is permanently locked. Use authenticated administration settings.' },
        { status: 403 },
      )
    }

    const token = request.cookies.get(SETUP_SESSION_COOKIE)?.value
    if (!verifySetupSessionToken(token)) {
      return NextResponse.json({ error: 'A valid setup session is required.' }, { status: 401 })
    }

    return null
  } catch (error) {
    console.error('[SETUP] Failed to verify setup access:', error)
    return NextResponse.json({ error: 'Setup access could not be verified.' }, { status: 503 })
  }
}
