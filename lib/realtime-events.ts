import { REALTIME_SCOPES, type RealtimeScope } from '@/lib/realtime-scopes'

const realtimeScopeSet = new Set<string>(REALTIME_SCOPES)

export const REALTIME_EVENT_BATCH_SIZE = 250
export const REALTIME_EVENT_REPLAY_LIMIT = 1_000
export const REALTIME_EVENT_RETENTION_MS = 24 * 60 * 60 * 1_000
export const REALTIME_EVENT_MAX_ROWS = 50_000
export const REALTIME_EVENT_CLEANUP_INTERVAL_MS = 15 * 60 * 1_000

export function parseRealtimeCursor(value: string | null | undefined): bigint | null {
  const normalized = value?.trim()
  if (!normalized || !/^\d+$/.test(normalized)) return null

  try {
    const cursor = BigInt(normalized)
    return cursor >= 0n ? cursor : null
  } catch {
    return null
  }
}

export function realtimeCursorPrecedesRetentionWindow(cursor: bigint, oldestSequence: bigint) {
  return cursor < oldestSequence - 1n
}

export function serializeRealtimeScopes(scopes: readonly RealtimeScope[]) {
  return JSON.stringify(Array.from(new Set(scopes)))
}

export function parseRealtimeScopes(value: string): RealtimeScope[] {
  try {
    const parsed = JSON.parse(value)
    if (!Array.isArray(parsed)) return ['all']
    const scopes = parsed.filter(
      (scope): scope is RealtimeScope => typeof scope === 'string' && realtimeScopeSet.has(scope),
    )
    return scopes.length > 0 ? Array.from(new Set(scopes)) : ['all']
  } catch {
    return ['all']
  }
}

export function combineRealtimeScopes(events: readonly { scopes: string }[]): RealtimeScope[] {
  const scopes = new Set<RealtimeScope>()
  for (const event of events) {
    for (const scope of parseRealtimeScopes(event.scopes)) scopes.add(scope)
  }
  return Array.from(scopes)
}
