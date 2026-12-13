import { prisma } from '@/lib/prisma'
import { scopesForAuditEntity } from '@/lib/realtime-scopes'
import {
  REALTIME_EVENT_CLEANUP_INTERVAL_MS,
  REALTIME_EVENT_MAX_ROWS,
  REALTIME_EVENT_RETENTION_MS,
  serializeRealtimeScopes,
} from '@/lib/realtime-events'
import { invalidateStockimsDashboardCache } from '@/lib/server/next-cache-invalidation'

interface PublishRealtimeChangeInput {
  action: string
  entity: string
  entityId?: string
}

const globalForRealtimeRetention = globalThis as typeof globalThis & {
  stockimsRealtimeLastCleanupAt?: number
}

async function cleanupRealtimeEventsIfDue() {
  const now = Date.now()
  if (
    globalForRealtimeRetention.stockimsRealtimeLastCleanupAt
    && now - globalForRealtimeRetention.stockimsRealtimeLastCleanupAt < REALTIME_EVENT_CLEANUP_INTERVAL_MS
  ) return

  globalForRealtimeRetention.stockimsRealtimeLastCleanupAt = now
  try {
    await prisma.realtimeEvent.deleteMany({
      where: { occurredAt: { lt: new Date(now - REALTIME_EVENT_RETENTION_MS) } },
    })
    const oldestRetainedByCount = await prisma.realtimeEvent.findFirst({
      orderBy: { sequence: 'desc' },
      skip: REALTIME_EVENT_MAX_ROWS - 1,
      select: { sequence: true },
    })
    if (oldestRetainedByCount) {
      await prisma.realtimeEvent.deleteMany({
        where: { sequence: { lt: oldestRetainedByCount.sequence } },
      })
    }
  } catch (error) {
    console.error('[REALTIME] Failed to prune retained domain events:', error)
  }
}

export async function publishRealtimeChange(input: PublishRealtimeChangeInput) {
  try {
    await Promise.all([
      prisma.realtimeEvent.create({
        data: {
          action: input.action,
          entity: input.entity,
          entityId: input.entityId,
          scopes: serializeRealtimeScopes(scopesForAuditEntity(input.entity)),
        },
      }),
      invalidateStockimsDashboardCache(),
    ])
    void cleanupRealtimeEventsIfDue()
  } catch (error) {
    // Realtime synchronization is best effort and must never roll back the
    // already-completed domain mutation. Clients also synchronize on connect.
    console.error('[REALTIME] Failed to publish domain change:', error)
  }
}
