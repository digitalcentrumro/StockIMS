import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
}

/**
 * Process liveness probe. This intentionally avoids database, session, storage,
 * backup, and setup work so orchestrators can call it frequently and cheaply.
 */
export async function GET() {
  return NextResponse.json(
    {
      status: 'alive',
      app: 'StockIMS',
      version: process.env.STOCKIMS_VERSION || '1.0.0',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
    { headers: NO_STORE_HEADERS },
  )
}
