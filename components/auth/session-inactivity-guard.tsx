'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { signOut, useSession } from 'next-auth/react'
import { useQueryClient } from '@tanstack/react-query'
import { SpinnerGap } from '@phosphor-icons/react'
import {
  buildExpiredSessionLoginPath,
  claimSessionExpiry,
  getSafeSessionReturnPath,
  hasSessionInactivityExpired,
  isRemoteSessionExpiryEvent,
  SESSION_EXPIRY_EVENT,
  SESSION_HEARTBEAT_INTERVAL_MS,
  SESSION_EXPIRY_REDIRECT_DEADLINE_MS,
  SESSION_EXPIRY_STORAGE_KEY,
  SESSION_INACTIVITY_TIMEOUT_MS,
  type SessionExpiryEventDetail,
  type SessionExpiryReason,
} from '@/lib/session-expiry'

const ACTIVITY_WRITE_INTERVAL_MS = 15 * 1000
const TIMER_REFRESH_INTERVAL_MS = 1000
const LAST_ACTIVITY_KEY = 'stockims:last-user-activity'

export function SessionInactivityGuard({ children }: { children: ReactNode }) {
  const { status, update } = useSession()
  const queryClient = useQueryClient()
  const [expiring, setExpiring] = useState(false)
  const lastActivityRef = useRef(0)
  const lastStoredActivityRef = useRef(0)
  const lastTimerRefreshRef = useRef(0)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const expiryClaimedRef = useRef(false)
  const validatingRef = useRef(false)
  const expiryMessageRef = useRef<HTMLDivElement>(null)

  const expireSession = useCallback(async (reason: SessionExpiryReason = 'inactive') => {
    if (!claimSessionExpiry(expiryClaimedRef)) return

    setExpiring(true)
    localStorage.removeItem(LAST_ACTIVITY_KEY)
    if (reason !== 'remote') {
      localStorage.setItem(SESSION_EXPIRY_STORAGE_KEY, String(Date.now()))
    }

    void queryClient.cancelQueries()
    queryClient.clear()

    const returnPath = getSafeSessionReturnPath(`${window.location.pathname}${window.location.search}${window.location.hash}`)
    const loginPath = buildExpiredSessionLoginPath(
      returnPath,
      reason === 'inactive' || reason === 'remote' ? 'inactive' : 'expired',
    )
    const redirectToLogin = () => {
      // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- A hard navigation guarantees authenticated client caches cannot remain visible.
      window.location.replace(loginPath)
    }
    const redirectFallback = window.setTimeout(redirectToLogin, SESSION_EXPIRY_REDIRECT_DEADLINE_MS)

    try {
      await Promise.allSettled([
        fetch('/api/auth/logout', { method: 'POST', keepalive: true }),
        signOut({ redirect: false }),
      ])
    } catch {
      // The hard redirect below still clears the authenticated application UI.
    } finally {
      window.clearTimeout(redirectFallback)
      redirectToLogin()
    }
  }, [queryClient])

  const scheduleExpiry = useCallback((activityAt: number) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)

    const remaining = SESSION_INACTIVITY_TIMEOUT_MS - (Date.now() - activityAt)
    if (remaining <= 0) {
      void expireSession()
      return
    }

    timeoutRef.current = setTimeout(() => {
      void expireSession()
    }, remaining)
  }, [expireSession])

  const recordActivity = useCallback(() => {
    if (expiryClaimedRef.current) return

    const now = Date.now()
    if (hasSessionInactivityExpired(lastActivityRef.current, now)) {
      void expireSession()
      return
    }

    lastActivityRef.current = now

    if (now - lastTimerRefreshRef.current >= TIMER_REFRESH_INTERVAL_MS) {
      lastTimerRefreshRef.current = now
      scheduleExpiry(now)
    }

    if (now - lastStoredActivityRef.current >= ACTIVITY_WRITE_INTERVAL_MS) {
      lastStoredActivityRef.current = now
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now))
    }
  }, [expireSession, scheduleExpiry])

  const validateSession = useCallback(async () => {
    if (expiryClaimedRef.current || validatingRef.current) return
    validatingRef.current = true

    try {
      const currentSession = await update()
      if (!currentSession) await expireSession()
    } catch {
      // Do not sign out for a temporary network failure. Protected API calls
      // and the next heartbeat will retry validation.
    } finally {
      validatingRef.current = false
    }
  }, [expireSession, update])

  useEffect(() => {
    const now = Date.now()
    lastActivityRef.current = now
    lastStoredActivityRef.current = now
    lastTimerRefreshRef.current = now
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now))
    scheduleExpiry(now)

    const activityEvents: Array<keyof WindowEventMap> = [
      'keydown',
      'pointerdown',
      'pointermove',
      'scroll',
      'touchstart',
    ]

    const handleResume = () => {
      if (document.visibilityState !== 'visible') return
      if (hasSessionInactivityExpired(lastActivityRef.current)) {
        void expireSession()
        return
      }

      recordActivity()
      void validateSession()
    }

    const handleStorage = (event: StorageEvent) => {
      if (isRemoteSessionExpiryEvent(event.key, event.newValue)) {
        void expireSession('remote')
        return
      }
      if (event.key !== LAST_ACTIVITY_KEY || !event.newValue) return

      const activityAt = Number(event.newValue)
      if (!Number.isFinite(activityAt) || activityAt <= lastActivityRef.current) return

      lastActivityRef.current = activityAt
      lastStoredActivityRef.current = activityAt
      lastTimerRefreshRef.current = activityAt
      scheduleExpiry(activityAt)
    }

    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, recordActivity, { passive: true })
    })
    document.addEventListener('visibilitychange', handleResume)
    window.addEventListener('focus', handleResume)
    window.addEventListener('storage', handleStorage)

    const handleExpiryRequest = (event: Event) => {
      const detail = (event as CustomEvent<SessionExpiryEventDetail>).detail
      void expireSession(detail?.reason || 'unauthorized')
    }
    window.addEventListener(SESSION_EXPIRY_EVENT, handleExpiryRequest)

    const heartbeat = window.setInterval(() => {
      const recentlyActive = Date.now() - lastActivityRef.current < SESSION_HEARTBEAT_INTERVAL_MS
      if (!recentlyActive || document.visibilityState !== 'visible' || expiryClaimedRef.current) return

      void validateSession()
    }, SESSION_HEARTBEAT_INTERVAL_MS)

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
      window.clearInterval(heartbeat)
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, recordActivity)
      })
      document.removeEventListener('visibilitychange', handleResume)
      window.removeEventListener('focus', handleResume)
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener(SESSION_EXPIRY_EVENT, handleExpiryRequest)
    }
  }, [expireSession, recordActivity, scheduleExpiry, validateSession])

  useEffect(() => {
    if (status === 'unauthenticated') void expireSession('session-missing')
  }, [expireSession, status])

  useEffect(() => {
    if (expiring) expiryMessageRef.current?.focus()
  }, [expiring])

  if (expiring) {
    return (
      <main className="flex h-screen items-center justify-center bg-background p-6">
        <div
          ref={expiryMessageRef}
          role="alert"
          aria-live="assertive"
          tabIndex={-1}
          className="w-full max-w-md rounded-lg border border-border bg-card p-6 text-center shadow-lg outline-none"
        >
          <SpinnerGap aria-hidden="true" className="mx-auto mb-4 h-8 w-8 animate-spin text-muted-foreground" />
          <h1 className="text-lg font-semibold">Session expired</h1>
          <p className="mt-2 text-sm text-muted-foreground">Redirecting you to sign in securely...</p>
        </div>
      </main>
    )
  }

  return children
}
