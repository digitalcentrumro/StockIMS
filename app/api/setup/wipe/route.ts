import { NextResponse } from 'next/server'

export async function POST() {
  return NextResponse.json(
    {
      error: 'Remote factory reset is disabled. Use the infrastructure-controlled maintenance command.',
    },
    { status: 410 },
  )
}
