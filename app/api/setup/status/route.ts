import { NextResponse } from 'next/server'
import { getSetupRuntimeStatus, publicSetupStatusPayload } from '@/lib/setup-status'

export async function GET() {
  try {
    const status = await getSetupRuntimeStatus()
    return NextResponse.json(
      publicSetupStatusPayload(status),
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
        },
      }
    )
  } catch (error: any) {
    console.error('Error checking setup status:', error)
    // On error, assume setup is needed to be safe
    return NextResponse.json(
      {
        state: 'not_configured',
        setupNeeded: true,
        setupStarted: false,
        setupComplete: false,
        minimalSetupComplete: false,
        needsAttention: true,
        checks: {
          ownerAccount: { ok: false, message: 'Setup status is unavailable.' },
          roles: { ok: false, message: 'Setup status is unavailable.' },
          coreIntegrations: { ok: false, message: 'Setup status is unavailable.' },
          equipmentCategories: { ok: false, message: 'Setup status is unavailable.' },
        },
        configurationIssues: ['Setup status is unavailable.'],
        infrastructureSetupManaged: false,
        runtime: {
          deploymentMode: 'self_hosted',
          appUrl: process.env.STOCKIMS_APP_URL || process.env.NEXTAUTH_URL || null,
        },
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
        },
      }
    )
  }
}
