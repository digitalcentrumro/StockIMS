export const SESSION_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000
// Active sessions refresh through the heartbeat. This longer absolute ceiling
// prevents the authentication cookie itself from expiring at the same moment
// as the inactivity policy.
export const SESSION_ABSOLUTE_MAX_AGE_SECONDS = 12 * 60 * 60
export const SESSION_HEARTBEAT_INTERVAL_MS = 2 * 60 * 1000
export const SESSION_EXPIRY_REDIRECT_DEADLINE_MS = 500
export const SESSION_EXPIRY_EVENT = 'stockims:session-expired'
export const SESSION_EXPIRY_STORAGE_KEY = 'stockims:session-expired-at'

export type SessionExpiryReason = 'inactive' | 'unauthorized' | 'session-missing' | 'remote'

export type SessionExpiryEventDetail = {
  reason: SessionExpiryReason
}

const DISALLOWED_RETURN_PATHS = ['/api', '/login', '/setup']

export function hasSessionInactivityExpired(activityAt: number, now = Date.now()) {
  return Number.isFinite(activityAt)
    && activityAt > 0
    && now - activityAt >= SESSION_INACTIVITY_TIMEOUT_MS
}

export function shouldRedirectAfterUnauthorizedApiResponse(status: number, requestUrl: string) {
  if (status !== 401 || !requestUrl.includes('/api/')) return false

  return !requestUrl.includes('/api/auth/')
    && !requestUrl.includes('/api/setup/')
}

export function getSafeSessionReturnPath(value: string | null | undefined, fallback = '/dashboard') {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback

  try {
    const url = new URL(value, 'https://stockims.local')
    if (url.origin !== 'https://stockims.local') return fallback
    if (DISALLOWED_RETURN_PATHS.some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`))) {
      return fallback
    }
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}

export function buildExpiredSessionLoginPath(
  returnPath: string | null | undefined,
  reason: 'inactive' | 'expired' = 'inactive',
) {
  const params = new URLSearchParams({
    reason,
    returnTo: getSafeSessionReturnPath(returnPath),
  })
  return `/login?${params.toString()}`
}

export function claimSessionExpiry(state: { current: boolean }) {
  if (state.current) return false
  state.current = true
  return true
}

export function isRemoteSessionExpiryEvent(key: string | null, newValue: string | null) {
  return key === SESSION_EXPIRY_STORAGE_KEY && Boolean(newValue)
}
