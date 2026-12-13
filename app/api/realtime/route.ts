import { requireAuth } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import {
  canUseProcessWideRealtimeHub,
  realtimeSyncScopes,
  subscribeToRealtimeChanges,
  type RealtimeDomainEvent,
} from '@/lib/server/realtime-event-hub'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const encoder = new TextEncoder()
const HEARTBEAT_INTERVAL_MS = 15_000
const DEMO_OVERLAY_LOCAL_REASON = 'demo-overlay-local'

function createDemoOverlayRealtimeResponse(request: Request) {
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let closed = false

  const cleanup = () => {
    if (closed) return
    closed = true
    if (heartbeat) clearInterval(heartbeat)
    heartbeat = undefined
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      request.signal.addEventListener('abort', () => {
        cleanup()
        try {
          controller.close()
        } catch {
          // The stream may already be closed by the runtime.
        }
      }, { once: true })

      const send = (value: string) => {
        if (closed) return false
        try {
          controller.enqueue(encoder.encode(value))
          return true
        } catch {
          cleanup()
          return false
        }
      }

      if (!send(': connected\n\n')) return
      if (!send(`event: sync\ndata: ${JSON.stringify({
        scopes: ['all'],
        reason: DEMO_OVERLAY_LOCAL_REASON,
        occurredAt: new Date().toISOString(),
      })}\n\n`)) return
      heartbeat = setInterval(() => {
        send(`: heartbeat ${Date.now()}\n\n`)
      }, HEARTBEAT_INTERVAL_MS)
    },
    cancel() {
      cleanup()
    },
  })

  return createRealtimeResponse(stream)
}

function createRealtimeResponse(stream: ReadableStream<Uint8Array>) {
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}

export async function GET(request: Request) {
  try {
    await requireAuth()
  } catch (error) {
    return createErrorResponse(error, 401)
  }

  // A process-wide timer captures the AsyncLocalStorage context in which it
  // was first created. Isolated demo sessions therefore use only same-session
  // fetch/BroadcastChannel invalidation plus the client's bounded fallback
  // refresh instead of sharing a hub tied to another visitor's overlay.
  if (!canUseProcessWideRealtimeHub()) return createDemoOverlayRealtimeResponse(request)

  let unsubscribe: (() => void) | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let closed = false

  const cleanup = () => {
    if (closed) return
    closed = true
    if (heartbeat) clearInterval(heartbeat)
    heartbeat = undefined
    unsubscribe?.()
    unsubscribe = undefined
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      request.signal.addEventListener('abort', () => {
        cleanup()
        try {
          controller.close()
        } catch {
          // The stream may already be closed by the runtime.
        }
      }, { once: true })

      const send = (value: string) => {
        if (closed) return false
        try {
          controller.enqueue(encoder.encode(value))
          return true
        } catch {
          // Some runtimes close the response body before propagating an abort
          // signal. Treat the failed write as the authoritative disconnect.
          cleanup()
          return false
        }
      }
      send(': connected\n\n')

      let synchronized = false
      const pendingEvents: RealtimeDomainEvent[] = []
      const subscription = await subscribeToRealtimeChanges((event) => {
        if (!synchronized) {
          pendingEvents.push(event)
          return
        }
        send(`id: ${event.id}\nevent: change\ndata: ${JSON.stringify(event)}\n\n`)
      })
      if (closed) {
        subscription.unsubscribe()
        return
      }
      unsubscribe = subscription.unsubscribe

      const requestUrl = new URL(request.url)
      const requestedCursor = request.headers.get('last-event-id') || requestUrl.searchParams.get('cursor')
      const sync = await realtimeSyncScopes(requestedCursor, subscription.cursor)
      if (!send(`id: ${subscription.cursor.toString()}\nevent: sync\ndata: ${JSON.stringify({
        scopes: sync.scopes,
        reason: sync.reason,
        occurredAt: new Date().toISOString(),
      })}\n\n`)) return

      synchronized = true
      for (const event of pendingEvents) {
        if (BigInt(event.id) <= subscription.cursor) continue
        if (!send(`id: ${event.id}\nevent: change\ndata: ${JSON.stringify(event)}\n\n`)) return
      }
      pendingEvents.length = 0

      heartbeat = setInterval(() => {
        send(`: heartbeat ${Date.now()}\n\n`)
      }, HEARTBEAT_INTERVAL_MS)
    },
    cancel() {
      cleanup()
    },
  })

  return createRealtimeResponse(stream)
}
