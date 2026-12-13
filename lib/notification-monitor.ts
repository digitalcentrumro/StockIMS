import { prisma } from '@/lib/prisma'
import { checkS3Connection, isS3Configured } from '@/lib/s3'
import { getEventRouting } from '@/lib/notification-routing'
import { notifyOperationalEvent, runNotificationEventScan } from '@/lib/notification-events'
import { tryAcquireBackgroundJobLease } from '@/lib/server/background-job-lease'

const globalMonitor = globalThis as typeof globalThis & {
  stockimsNotificationMonitor?: ReturnType<typeof setInterval>
  stockimsEventScanner?: ReturnType<typeof setInterval>
  stockimsHealthFailures?: number
  stockimsStorageFailures?: number
  stockimsHealthDegraded?: boolean
  stockimsStorageDegraded?: boolean
}

async function monitorHealth() {
  const route = await getEventRouting('health_degraded')
  const latencyLimit = Number(route.settings.latencyMs ?? 1500)
  const failureLimit = Math.max(1, Number(route.settings.consecutiveFailures ?? 3))
  const started = Date.now()
  try {
    await prisma.$queryRaw`SELECT 1`
    const latency = Date.now() - started
    globalMonitor.stockimsHealthFailures = latency > latencyLimit ? (globalMonitor.stockimsHealthFailures || 0) + 1 : 0
    if ((globalMonitor.stockimsHealthFailures || 0) >= failureLimit && !globalMonitor.stockimsHealthDegraded) {
      globalMonitor.stockimsHealthDegraded = true
      await notifyOperationalEvent({ type: 'health_degraded', title: 'Database health degraded', message: `Database health latency remained above ${latencyLimit} ms for ${failureLimit} consecutive checks.`, entity: 'SystemHealth', entityId: 'database', link: '/api/health' }, { dedupeHours: 6 })
    } else if (globalMonitor.stockimsHealthDegraded && latency <= latencyLimit) {
      globalMonitor.stockimsHealthDegraded = false
      await notifyOperationalEvent({ type: 'service_recovered', title: 'Database health recovered', message: 'Database health checks returned to the configured latency range.', entity: 'SystemHealth', entityId: 'database', link: '/api/health' }, { dedupeHours: 1 })
    }
  } catch (error) {
    globalMonitor.stockimsHealthFailures = (globalMonitor.stockimsHealthFailures || 0) + 1
    console.error('Database health monitor failed:', error)
  }

  if (!isS3Configured()) return
  try {
    await checkS3Connection()
    globalMonitor.stockimsStorageFailures = 0
    if (globalMonitor.stockimsStorageDegraded) {
      globalMonitor.stockimsStorageDegraded = false
      await notifyOperationalEvent({ type: 'service_recovered', title: 'Storage recovered', message: 'Object storage connectivity has recovered.', entity: 'SystemHealth', entityId: 'storage', link: '/api/health' }, { dedupeHours: 1 })
    }
  } catch (error) {
    globalMonitor.stockimsStorageFailures = (globalMonitor.stockimsStorageFailures || 0) + 1
    if ((globalMonitor.stockimsStorageFailures || 0) >= failureLimit && !globalMonitor.stockimsStorageDegraded) {
      globalMonitor.stockimsStorageDegraded = true
      await notifyOperationalEvent({ type: 'storage_unavailable', title: 'Storage unavailable', message: `Object storage failed ${failureLimit} consecutive connectivity checks.`, entity: 'SystemHealth', entityId: 'storage', link: '/api/health' }, { dedupeHours: 6 })
    }
  }
}

async function monitorHealthWithLease() {
  if (!await tryAcquireBackgroundJobLease('notification-health-monitor', 4 * 60 * 1000)) return
  await monitorHealth()
}

async function scanNotificationEventsWithLease() {
  if (!await tryAcquireBackgroundJobLease('notification-event-scan', 55 * 60 * 1000)) return
  await runNotificationEventScan()
}

export function initializeNotificationMonitor() {
  if (!globalMonitor.stockimsNotificationMonitor) {
    void monitorHealthWithLease().catch((error) => console.error('Initial health monitor failed:', error))
    globalMonitor.stockimsNotificationMonitor = setInterval(() => {
      void monitorHealthWithLease().catch((error) => console.error('Health monitor failed:', error))
    }, 5 * 60 * 1000)
  }
  if (!globalMonitor.stockimsEventScanner) {
    globalMonitor.stockimsEventScanner = setInterval(() => {
      void scanNotificationEventsWithLease().catch((error) => console.error('Notification event scan failed:', error))
    }, 60 * 60 * 1000)
  }
}
