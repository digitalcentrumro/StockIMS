import { prisma } from '@/lib/prisma'
import { isDemoSessionOverlayEnabled } from '@/lib/demo-mode'
import { invalidateStockimsDashboardCache } from '@/lib/server/next-cache-invalidation'
import {
  combineRealtimeScopes,
  parseRealtimeCursor,
  parseRealtimeScopes,
  REALTIME_EVENT_BATCH_SIZE,
  REALTIME_EVENT_REPLAY_LIMIT,
  realtimeCursorPrecedesRetentionWindow,
} from '@/lib/realtime-events'
import type { RealtimeScope } from '@/lib/realtime-scopes'

export interface RealtimeDomainEvent {
  id: string
  scopes: RealtimeScope[]
  occurredAt: string
}

type Subscriber = (event: RealtimeDomainEvent) => void
type RealtimeHubState = {
  subscribers: Set<Subscriber>
  cursor: bigint | null
  timer: ReturnType<typeof setInterval> | null
  polling: boolean
}

const globalForRealtime = globalThis as typeof globalThis & {
  stockimsRealtimeEventHub?: RealtimeHubState
}

const hub = globalForRealtime.stockimsRealtimeEventHub ?? {
  subscribers: new Set<Subscriber>(),
  cursor: null,
  timer: null,
  polling: false,
}

globalForRealtime.stockimsRealtimeEventHub = hub

export function canUseProcessWideRealtimeHub(demoOverlayEnabled = isDemoSessionOverlayEnabled()) {
  return !demoOverlayEnabled
}

async function initializeCursor() {
  if (hub.cursor !== null) return
  const latest = await prisma.realtimeEvent.findFirst({
    orderBy: { sequence: 'desc' },
    select: { sequence: true },
  })
  hub.cursor = latest?.sequence ?? 0n
}

async function pollRealtimeEvents() {
  if (hub.polling || hub.subscribers.size === 0) return
  hub.polling = true

  try {
    await initializeCursor()
    let hasMore = true
    let batchesDrained = 0
    let dashboardCacheInvalidated = false
    while (hasMore && batchesDrained < 8 && hub.subscribers.size > 0) {
      const events = await prisma.realtimeEvent.findMany({
        where: { sequence: { gt: hub.cursor ?? 0n } },
        orderBy: { sequence: 'asc' },
        take: REALTIME_EVENT_BATCH_SIZE,
        select: { sequence: true, scopes: true, occurredAt: true },
      })

      if (events.length > 0 && !dashboardCacheInvalidated) {
        await invalidateStockimsDashboardCache()
        dashboardCacheInvalidated = true
      }

      for (const event of events) {
        const payload: RealtimeDomainEvent = {
          id: event.sequence.toString(),
          scopes: parseRealtimeScopes(event.scopes),
          occurredAt: event.occurredAt.toISOString(),
        }
        for (const subscriber of hub.subscribers) subscriber(payload)
        hub.cursor = event.sequence
      }
      hasMore = events.length === REALTIME_EVENT_BATCH_SIZE
      batchesDrained += 1
    }
  } catch (error) {
    console.error('[REALTIME] Failed to read domain events:', error)
  } finally {
    hub.polling = false
  }
}

function ensurePolling() {
  if (hub.timer) return
  hub.timer = setInterval(() => void pollRealtimeEvents(), 500)
  void pollRealtimeEvents()
}

function stopPollingIfIdle() {
  if (hub.subscribers.size > 0 || !hub.timer) return
  clearInterval(hub.timer)
  hub.timer = null
}

export async function subscribeToRealtimeChanges(subscriber: Subscriber) {
  await initializeCursor()
  hub.subscribers.add(subscriber)
  ensurePolling()

  const cursor = hub.cursor ?? 0n
  return {
    cursor,
    unsubscribe() {
      hub.subscribers.delete(subscriber)
      stopPollingIfIdle()
    },
  }
}

export async function realtimeSyncScopes(rawCursor: string | null, currentCursor: bigint) {
  const cursor = parseRealtimeCursor(rawCursor)
  if (cursor === null || cursor > currentCursor) {
    return { scopes: ['all'] as RealtimeScope[], reason: cursor === null ? 'initial' : 'cursor-reset' }
  }
  if (cursor === currentCursor) {
    return { scopes: [] as RealtimeScope[], reason: 'current' }
  }

  const oldestRetained = await prisma.realtimeEvent.findFirst({
    where: { sequence: { lte: currentCursor } },
    orderBy: { sequence: 'asc' },
    select: { sequence: true },
  })
  if (!oldestRetained || realtimeCursorPrecedesRetentionWindow(cursor, oldestRetained.sequence)) {
    return { scopes: ['all'] as RealtimeScope[], reason: 'replay-window-pruned' }
  }

  const events = await prisma.realtimeEvent.findMany({
    where: { sequence: { gt: cursor, lte: currentCursor } },
    orderBy: { sequence: 'asc' },
    take: REALTIME_EVENT_REPLAY_LIMIT + 1,
    select: { scopes: true },
  })
  if (events.length === 0 || events.length > REALTIME_EVENT_REPLAY_LIMIT) {
    return { scopes: ['all'] as RealtimeScope[], reason: 'replay-window-exceeded' }
  }
  return { scopes: combineRealtimeScopes(events), reason: 'catch-up' }
}
