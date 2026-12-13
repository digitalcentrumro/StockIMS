import { NextResponse } from 'next/server'

export async function GET() {
  return NextResponse.json(
    {
      error:
        'Public employee QR data access is no longer supported. Sign in to StockIMS and use the authenticated employee page.',
    },
    { status: 410 },
  )
}
