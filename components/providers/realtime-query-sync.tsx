'use client'

import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { usePathname, useRouter } from 'next/navigation'
import {
  queryMatchesRealtimeScopes,
  scopesForApiUrl,
  type RealtimeScope,
} from '@/lib/realtime-scopes'
import {
  REALTIME_CURSOR_STORAGE_KEY,
  REALTIME_FALLBACK_REFRESH_INTERVAL_MS,
  realtimeReconnectDelay,
  realtimeStreamUrl,
} from '@/lib/realtime-client'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const CHANNEL_NAME = 'stockims-data-sync'
const DASHBOARD_PATH = '/dashboard'

function shouldRefreshDashboard(pathname: string, scopes: readonly RealtimeScope[]) {
  return pathname === DASHBOARD_PATH && (scopes.includes('dashboard') || scopes.includes('all'))
}

export function RealtimeQuerySync() {
  const queryClient = useQueryClient()
  const pathname = usePathname()
  const router = useRouter()
  const invalidationTimer = useRef<number | null>(null)
  const pendingScopes = useRef(new Set<RealtimeScope>())

  // react-doctor-disable-next-line react-doctor/effect-needs-cleanup -- The returned teardown closes the channel/EventSource, removes every listener, restores fetch, and clears the pending timer.
  useEffect(() => {
    const originalFetch = window.fetch.bind(window)
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null
    let eventSource: EventSource | null = null
    let reconnectTimer: number | null = null
    let fallbackTimer: number | null = null
    let reconnectAttempts = 0
    let stopped = false
    let lastEventId: string | null = null

    try {
      lastEventId = window.sessionStorage.getItem(REALTIME_CURSOR_STORAGE_KEY)
    } catch {
      // Storage can be unavailable in hardened/private browser contexts. The
      // server still sends a full synchronization event on every connection.
    }

    const rememberCursor = (cursor: string) => {
      if (!/^\d+$/.test(cursor)) return
      lastEventId = cursor
      try {
        window.sessionStorage.setItem(REALTIME_CURSOR_STORAGE_KEY, cursor)
      } catch {
        // Keep the in-memory cursor for this page even when storage is blocked.
      }
    }

    const refreshScopes = (scopes: readonly RealtimeScope[]) => {
      for (const scope of scopes) pendingScopes.current.add(scope)
      if (invalidationTimer.current !== null) window.clearTimeout(invalidationTimer.current)
      invalidationTimer.current = window.setTimeout(() => {
        const scopesToRefresh = Array.from(pendingScopes.current)
        pendingScopes.current.clear()
        void queryClient.invalidateQueries({
          predicate: (query) => queryMatchesRealtimeScopes(query.queryKey, scopesToRefresh),
          refetchType: 'active',
        })
        if (shouldRefreshDashboard(pathname, scopesToRefresh)) router.refresh()
        invalidationTimer.current = null
      }, 80)
    }

    const handleChannelMessage = (event: MessageEvent<{ scopes?: RealtimeScope[] }>) => {
      refreshScopes(event.data?.scopes || ['all'])
    }

    const handleRealtimeMessage = (event: MessageEvent<string>) => {
      if (event.lastEventId) rememberCursor(event.lastEventId)
      try {
        const payload = JSON.parse(event.data) as { scopes?: RealtimeScope[] }
        if (Array.isArray(payload.scopes)) {
          if (payload.scopes.length > 0) refreshScopes(payload.scopes)
        } else {
          refreshScopes(['all'])
        }
      } catch {
        refreshScopes(['all'])
      }
    }

    const stopFallbackRefresh = () => {
      if (fallbackTimer !== null) window.clearInterval(fallbackTimer)
      fallbackTimer = null
    }

    const startFallbackRefresh = () => {
      if (fallbackTimer !== null) return
      fallbackTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible' && navigator.onLine) refreshScopes(['all'])
      }, REALTIME_FALLBACK_REFRESH_INTERVAL_MS)
    }

    const closeEventSource = () => {
      eventSource?.removeEventListener('change', handleRealtimeMessage as EventListener)
      eventSource?.removeEventListener('sync', handleRealtimeMessage as EventListener)
      eventSource?.close()
      eventSource = null
    }

    const connectRealtime = () => {
      if (stopped || typeof EventSource === 'undefined' || !navigator.onLine || document.visibilityState === 'hidden') return
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      reconnectTimer = null
      closeEventSource()

      const source = new EventSource(realtimeStreamUrl(lastEventId))
      eventSource = source
      source.addEventListener('change', handleRealtimeMessage as EventListener)
      source.addEventListener('sync', handleRealtimeMessage as EventListener)
      source.addEventListener('open', () => {
        reconnectAttempts = 0
        stopFallbackRefresh()
      }, { once: true })
      source.addEventListener('error', () => {
        if (source !== eventSource) return
        closeEventSource()
        reconnectAttempts += 1
        if (reconnectAttempts >= 2) startFallbackRefresh()
        const delay = realtimeReconnectDelay(reconnectAttempts)
        reconnectTimer = window.setTimeout(connectRealtime, delay)
      }, { once: true })
    }

    const refreshOnResume = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      // The EventSource cursor/replay handshake already catches up changes
      // missed while a tab was backgrounded. Avoid invalidating every active
      // query on each brief tab switch; that made large pages such as
      // Employees refetch unnecessarily and could look like a remount.
      if (!eventSource && reconnectTimer === null) connectRealtime()
    }

    channel?.addEventListener('message', handleChannelMessage)
    window.addEventListener('focus', refreshOnResume)
    window.addEventListener('online', refreshOnResume)
    document.addEventListener('visibilitychange', refreshOnResume)
    connectRealtime()

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await originalFetch(input, init)
      const requestMethod = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase()
      const requestUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (response.ok && MUTATING_METHODS.has(requestMethod) && requestUrl.includes('/api/')) {
        const scopes = scopesForApiUrl(requestUrl)
        refreshScopes(scopes)
        channel?.postMessage({ type: 'mutation', scopes, at: Date.now() })
      }
      return response
    }

    return () => {
      stopped = true
      window.fetch = originalFetch
      channel?.removeEventListener('message', handleChannelMessage)
      channel?.close()
      window.removeEventListener('focus', refreshOnResume)
      window.removeEventListener('online', refreshOnResume)
      document.removeEventListener('visibilitychange', refreshOnResume)
      closeEventSource()
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      stopFallbackRefresh()
      if (invalidationTimer.current !== null) window.clearTimeout(invalidationTimer.current)
      pendingScopes.current.clear()
    }
  }, [pathname, queryClient, router])

  return null
}
