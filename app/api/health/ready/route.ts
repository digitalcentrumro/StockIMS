import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
}
const DATABASE_TIMEOUT_MS = 4_000

async function checkDatabaseReadiness() {
  let timeout: ReturnType<typeof setTimeout> | undefined

  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Database readiness check timed out')), DATABASE_TIMEOUT_MS)
      }),
    ])
    return true
  } catch {
    return false
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

/**
 * Traffic readiness probe. Keep this bounded to the one dependency required to
 * serve authenticated application data. Deep storage/setup/backup diagnostics
 * remain available from /api/health without burdening platform polling.
 */
export async function GET() {
  const databaseReady = await checkDatabaseReadiness()

  return NextResponse.json(
    {
      status: databaseReady ? 'ready' : 'unavailable',
      app: 'StockIMS',
      version: process.env.STOCKIMS_VERSION || '1.0.0',
      checks: {
        database: { status: databaseReady ? 'ok' : 'error' },
      },
      timestamp: new Date().toISOString(),
    },
    {
      status: databaseReady ? 200 : 503,
      headers: NO_STORE_HEADERS,
    },
  )
}
