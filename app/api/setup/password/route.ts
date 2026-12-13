import { NextResponse } from 'next/server'

export async function GET() {
  return NextResponse.json(
    { retired: true, configured: false, isDefault: false },
    { status: 410 },
  )
}

export async function PUT() {
  return NextResponse.json(
    { error: 'The remote setup reset password has been retired. Setup uses the deployment bootstrap token.' },
    { status: 410 },
  )
}
