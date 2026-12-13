import { NextRequest, NextResponse } from 'next/server'
import { enforceSetupSession } from '@/lib/setup-session'

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    await req.json().catch(() => ({}))
    const configured = Boolean(
      process.env.AZURE_AD_CLIENT_ID &&
      process.env.AZURE_AD_CLIENT_SECRET &&
      process.env.AZURE_AD_TENANT_ID
    )
    if (!configured) {
      return NextResponse.json(
        { error: 'Microsoft SSO must be configured in the deployment environment before setup starts.' },
        { status: 400 },
      )
    }
    return NextResponse.json({ success: true, configuredBy: 'environment' })
  } catch (error: any) {
    console.error('Failed to save Azure SSO config:', error)
    if (error instanceof Error && error.message.startsWith('Forbidden')) {
      return NextResponse.json({ error: error.message }, { status: 403 })
    }
    return NextResponse.json({ error: 'Failed to save Azure SSO configuration' }, { status: 500 })
  }
}
