import { NextResponse } from 'next/server'

export async function GET() {
  return NextResponse.json(
    {
      error:
        'Public equipment QR data access is no longer supported. Sign in to StockIMS and use the authenticated inventory page.',
    },
    { status: 410 },
  )
}
