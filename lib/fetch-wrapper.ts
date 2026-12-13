/**
 * Global fetch wrapper that automatically includes CSRF tokens
 * This intercepts all fetch calls and adds CSRF tokens for state-changing requests
 */

import {
  SESSION_EXPIRY_EVENT,
  shouldRedirectAfterUnauthorizedApiResponse,
  type SessionExpiryEventDetail,
} from '@/lib/session-expiry'

// Store CSRF token in memory to avoid fetching it multiple times
let csrfTokenCache: string | null = null
let csrfTokenExpiry: number = 0
const CSRF_TOKEN_CACHE_DURATION = 50 * 60 * 1000 // 50 minutes (tokens expire in 1 hour)
let announcedUnauthorized = false

function redirectAfterUnauthorized(response: Response, requestUrl: string): void {
  if (
    typeof window === 'undefined'
    || announcedUnauthorized
    || window.location.pathname === '/login'
    || !shouldRedirectAfterUnauthorizedApiResponse(response.status, requestUrl)
  ) return

  announcedUnauthorized = true
  window.dispatchEvent(new CustomEvent<SessionExpiryEventDetail>(SESSION_EXPIRY_EVENT, {
    detail: { reason: 'unauthorized' },
  }))
}

async function announceAccessDenied(response: Response, requestUrl: string): Promise<void> {
  if (response.ok || typeof window === 'undefined' || !requestUrl.includes('/api/')) return

  let message = ''
  try {
    const payload = await response.clone().json()
    if (typeof payload?.error === 'string') message = payload.error.trim()
  } catch {
    // A non-JSON 403 still receives the contextual fallback below.
  }

  const isPermissionDenial = response.status === 403 || /^forbidden(?::|$)/i.test(message)
  if (!isPermissionDenial) return

  message = message.replace(/^forbidden:\s*/i, '')
  if (!message || /^forbidden$/i.test(message)) {
    message = 'This action is not available with your current role or office access. Ask an administrator to review your permissions.'
  }

  window.dispatchEvent(new CustomEvent('stockims:access-denied', {
    detail: { message, requestUrl },
  }))
}

/**
 * Fetch CSRF token (with caching)
 */
async function getCsrfToken(): Promise<string | null> {
  // Return cached token if still valid
  if (csrfTokenCache && Date.now() < csrfTokenExpiry) {
    return csrfTokenCache
  }

  try {
    const res = await fetch('/api/csrf-token', {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
      },
    })
    if (res.ok) {
      const data = await res.json()
      csrfTokenCache = data.token || null
      csrfTokenExpiry = Date.now() + CSRF_TOKEN_CACHE_DURATION
      return csrfTokenCache
    }
    return null
  } catch (error) {
    console.error('Failed to fetch CSRF token:', error)
    return null
  }
}

/**
 * Enhanced fetch that automatically includes CSRF tokens
 */
export async function fetchWithCsrf(
  url: string | URL | Request,
  options: RequestInit = {}
): Promise<Response> {
  const method = options.method?.toUpperCase() || 'GET'
  const needsCsrf = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)

  // For state-changing requests, fetch and include CSRF token
  if (needsCsrf) {
    const csrfToken = await getCsrfToken()
    
    // Merge headers, ensuring CSRF token is included
    const headers = new Headers(options.headers)
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken)
    }
    
    return fetch(url, {
      ...options,
      headers,
    })
  }

  // For GET requests, use regular fetch
  return fetch(url, options)
}

/**
 * Override global fetch in browser environment
 * This makes all fetch calls automatically include CSRF tokens
 */
if (typeof window !== 'undefined') {
  const originalFetch = window.fetch
  
  // Store original fetch for CSRF token requests (to avoid circular dependency)
  const getCsrfTokenOriginalFetch = originalFetch.bind(window)
  
  // Update getCsrfToken to use original fetch
  async function getCsrfTokenWithOriginalFetch(): Promise<string | null> {
    // Return cached token if still valid
    if (csrfTokenCache && Date.now() < csrfTokenExpiry) {
      return csrfTokenCache
    }

    try {
      const res = await getCsrfTokenOriginalFetch('/api/csrf-token', {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      })
      redirectAfterUnauthorized(res, '/api/csrf-token')
      if (res.ok) {
        const data = await res.json()
        csrfTokenCache = data.token || null
        csrfTokenExpiry = Date.now() + CSRF_TOKEN_CACHE_DURATION
        return csrfTokenCache
      }
      return null
    } catch (error) {
      console.error('Failed to fetch CSRF token:', error)
      return null
    }
  }
  
  window.fetch = async function(
    url: string | URL | Request,
    options: RequestInit = {}
  ): Promise<Response> {
    const method = options.method?.toUpperCase() || 'GET'
    const needsCsrf = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)
    const urlString = typeof url === 'string' ? url : url instanceof URL ? url.href : (url as Request).url

    // Only intercept state-changing requests
    if (needsCsrf) {
      // Auth callbacks and the bootstrap-token exchange use their own security protocol.
      if (urlString && (
          urlString.includes('/api/auth/') || 
          urlString.includes('/api/setup/session') ||
          urlString.includes('/api/csrf-token'))) {
        return originalFetch(url, options)
      }

      // Get CSRF token using original fetch (to avoid circular dependency)
      const csrfToken = await getCsrfTokenWithOriginalFetch()
      
      // Merge headers
      const headers = new Headers(options.headers)
      if (csrfToken) {
        headers.set('X-CSRF-Token', csrfToken)
      }
      
      const response = await originalFetch(url, {
        ...options,
        headers,
      })
      redirectAfterUnauthorized(response, urlString)
      void announceAccessDenied(response, urlString)
      return response
    }

    // For GET requests, use original fetch
    const response = await originalFetch(url, options)
    redirectAfterUnauthorized(response, urlString)
    void announceAccessDenied(response, urlString)
    return response
  }
}
