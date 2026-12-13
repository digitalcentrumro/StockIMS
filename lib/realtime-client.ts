export const REALTIME_CURSOR_STORAGE_KEY = 'stockims:realtime-cursor'
export const REALTIME_FALLBACK_REFRESH_INTERVAL_MS = 15_000

export function realtimeReconnectDelay(attempt: number, jitter = Math.random()) {
  const normalizedAttempt = Math.max(1, Math.floor(attempt))
  const baseDelay = Math.min(15_000, 500 * (2 ** (normalizedAttempt - 1)))
  const normalizedJitter = Number.isFinite(jitter) ? Math.min(1, Math.max(0, jitter)) : 0.5
  return Math.round(baseDelay * (0.8 + (normalizedJitter * 0.4)))
}

export function realtimeStreamUrl(cursor: string | null | undefined) {
  if (!cursor || !/^\d+$/.test(cursor)) return '/api/realtime'
  return `/api/realtime?cursor=${encodeURIComponent(cursor)}`
}
