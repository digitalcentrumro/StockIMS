import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { checkRateLimit, getClientIp } from '@/lib/security'
import { verifyCsrfToken } from '@/lib/csrf'
import { getDemoMutationBlockReason } from '@/lib/demo-mode'

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  const nonce = btoa(crypto.randomUUID())

  if (pathname.startsWith('/api/')) {
    const demoBlockReason = getDemoMutationBlockReason(pathname, request.method)
    if (demoBlockReason) {
      const response = NextResponse.json({ error: demoBlockReason, demoMode: true }, { status: 403 })
      addSecurityHeaders(response, request, nonce)
      return response
    }

    const rateLimitResult = applyRateLimit(request, pathname)
    if (rateLimitResult) {
      addSecurityHeaders(rateLimitResult, request, nonce)
      return rateLimitResult
    }

    const csrfResult = await applyCsrfProtection(request, pathname)
    if (csrfResult) {
      addSecurityHeaders(csrfResult, request, nonce)
      return csrfResult
    }
  }

  const requestHeaders = new Headers(request.headers)
  // Never trust a client-supplied routing header. In isolated demo mode the
  // signed NextAuth JWT is the only source for the private overlay identity.
  requestHeaders.delete('x-stockims-demo-session')
  if (process.env.STOCKIMS_DEMO_MODE === 'true' && process.env.STOCKIMS_DEMO_SESSION_OVERLAY === 'true') {
    const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET })
    if (typeof token?.demoSessionId === 'string' && token.demoSessionId) {
      requestHeaders.set('x-stockims-demo-session', token.demoSessionId)
    }
  }
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', buildContentSecurityPolicy(nonce))
  const response = NextResponse.next({ request: { headers: requestHeaders } })
  addSecurityHeaders(response, request, nonce)
  return response
}

function fingerprintSessionToken(value: string) {
  // Non-cryptographic, one-way-enough bucket identifier. The signed session
  // token must never be retained as a process-local map key or written to logs.
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function applyRateLimit(request: NextRequest, pathname: string): NextResponse | null {
  const ip = getClientIp(request)
  const sessionCookie = request.cookies.getAll().find((cookie) => cookie.name.includes('next-auth.session-token') || cookie.name.includes('__Secure-next-auth.session-token'))
  const hasSessionCookie = Boolean(sessionCookie)
  if (pathname === '/api/auth/session' || pathname === '/api/auth/csrf' || pathname === '/api/auth/providers') return null
  let maxRequests = hasSessionCookie ? 2000 : 180
  let windowMs = 60 * 1000

  const isAuthenticationAttempt = pathname === '/api/auth/callback/credentials' || (pathname.includes('/api/auth/') && (pathname.includes('login') || pathname.includes('signin')))
  if (isAuthenticationAttempt) {
    // Direct self-hosted deployments share a single conservative client key when
    // proxy headers are not explicitly trusted. Keep perimeter throttling without
    // locking out a small office after only a handful of legitimate sign-ins;
    // per-account failed-login lockout is enforced independently in lib/auth.ts.
    maxRequests = 50
    windowMs = 5 * 60 * 1000
  } else if (pathname === '/api/setup/session') {
    maxRequests = 5
    windowMs = 15 * 60 * 1000
  } else if (pathname.includes('/documents') || pathname.includes('/invoices') || pathname.includes('/upload')) {
    maxRequests = hasSessionCookie ? 120 : 20
  } else if (pathname.includes('/api/search')) {
    maxRequests = hasSessionCookie ? 300 : 60
  }

  const bucket = pathname === '/api/auth/callback/credentials'
    ? 'credentials'
    : isAuthenticationAttempt
      ? 'authentication'
    : pathname === '/api/setup/session'
      ? 'setup-session'
      : pathname.includes('/documents') || pathname.includes('/invoices') || pathname.includes('/upload')
        ? 'uploads'
        : pathname.includes('/api/search')
          ? 'search'
          : 'general'
  // Sign-in and setup-unlock endpoints are used before a session exists, so an
  // unverified session cookie must never select their bucket: a client could
  // otherwise send a fresh fake cookie per request and bypass these limits.
  const isUnauthenticatedBucket = bucket === 'credentials' || bucket === 'authentication' || bucket === 'setup-session'
  const clientKey = sessionCookie && !isUnauthenticatedBucket
    ? `session:${fingerprintSessionToken(sessionCookie.value)}`
    : `ip:${ip}`
  const rateLimit = checkRateLimit(`api:${clientKey}:${bucket}`, maxRequests, windowMs)
  if (rateLimit.allowed) return null

  return NextResponse.json(
    { error: 'Too many requests. Please try again later.' },
    {
      status: 429,
      headers: {
        'Retry-After': String(Math.ceil((rateLimit.resetTime - Date.now()) / 1000)),
        'X-RateLimit-Limit': String(maxRequests),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(rateLimit.resetTime),
      },
    },
  )
}

async function applyCsrfProtection(request: NextRequest, pathname: string): Promise<NextResponse | null> {
  if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method.toUpperCase())) {
    return null
  }

  const separateAuthenticationPaths = [
    '/api/auth/',
    '/api/setup/session',
    '/api/backup/external',
  ]
  if (separateAuthenticationPaths.some((path) => pathname.startsWith(path))) {
    return null
  }

  const allowedOrigins = configuredOrigins(request)
  const origin = request.headers.get('origin')
  const referer = request.headers.get('referer')
  if ((origin || referer) && !originIsAllowed(origin, allowedOrigins) && !originIsAllowed(referer, allowedOrigins)) {
    return NextResponse.json({ error: 'Origin is not allowed' }, { status: 403 })
  }

  const csrfToken = request.headers.get('X-CSRF-Token')
  if (!csrfToken) {
    return NextResponse.json({ error: 'Missing CSRF token' }, { status: 403 })
  }

  if (!(await verifyCsrfToken(csrfToken))) {
    return NextResponse.json({ error: 'Invalid CSRF token' }, { status: 403 })
  }

  return null
}

export function configuredOrigins(request: NextRequest): Set<string> {
  const origins = new Set<string>([request.nextUrl.origin])

  // Next.js may canonicalize nextUrl to STOCKIMS_APP_URL even when a user
  // reaches the same instance through another legitimate host alias (for
  // example localhost instead of 127.0.0.1). The HTTP Host header represents
  // the actual destination selected by the browser, so include that exact
  // origin while retaining the explicit deployment allow-list below.
  const requestHost = request.headers.get('host')
  if (requestHost) {
    const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
    const protocol = forwardedProtocol === 'http' || forwardedProtocol === 'https'
      ? `${forwardedProtocol}:`
      : request.nextUrl.protocol
    try {
      origins.add(new URL(`${protocol}//${requestHost}`).origin)
    } catch {
      // An invalid Host header must not expand the origin allow-list.
    }
  }

  for (const value of [process.env.STOCKIMS_APP_URL, process.env.NEXTAUTH_URL]) {
    if (!value) continue
    try {
      origins.add(new URL(value).origin)
    } catch {
      // Invalid environment configuration is rejected by startup validation.
    }
  }
  return origins
}

export function originIsAllowed(value: string | null, allowedOrigins: Set<string>): boolean {
  if (!value) return false
  try {
    return allowedOrigins.has(new URL(value).origin)
  } catch {
    return false
  }
}

function buildContentSecurityPolicy(nonce: string) {
  const isProduction = process.env.NODE_ENV === 'production'
  const cspDirectives = [
    "default-src 'self'",
    isProduction
      ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`
      : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob: https://a.basemaps.cartocdn.com https://b.basemaps.cartocdn.com https://c.basemaps.cartocdn.com https://d.basemaps.cartocdn.com",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src blob:",
  ]
  return cspDirectives.join('; ')
}

function addSecurityHeaders(response: NextResponse, request: NextRequest, nonce: string) {
  const isProduction = process.env.NODE_ENV === 'production'

  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': buildContentSecurityPolicy(nonce),
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless',
  }

  for (const [key, value] of Object.entries(headers)) {
    response.headers.set(key, value)
  }

  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  if (isProduction && (request.nextUrl.protocol === 'https:' || forwardedProto === 'https')) {
    response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
