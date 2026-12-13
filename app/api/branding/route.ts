import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  BRANDING_INTEGRATION_NAME,
  DEFAULT_BRANDING_SETTINGS,
  normalizeBrandingSettings,
} from '@/lib/branding'
import { requireOwner } from '@/lib/permissions'
import { publishRealtimeChange } from '@/lib/server/realtime-events'

export async function GET() {
  try {
    // Branding is intentionally public: it is rendered on the unauthenticated
    // login page as well as inside the authenticated shell. Saving remains owner-only below.
    const integration = await prisma.integration.findUnique({
      where: { name: BRANDING_INTEGRATION_NAME },
    })

    if (!integration) {
      return NextResponse.json({ settings: DEFAULT_BRANDING_SETTINGS })
    }

    let settings = DEFAULT_BRANDING_SETTINGS
    try {
      settings = normalizeBrandingSettings(JSON.parse(integration.config))
    } catch {
      settings = DEFAULT_BRANDING_SETTINGS
    }

    return NextResponse.json({
      settings,
    })
  } catch (error) {
    // Branding is presentation-only. A short database interruption must not
    // turn the shell/login page into a failed request; keep the default brand
    // visible while the health endpoint continues to report the outage.
    console.warn('Branding settings temporarily unavailable; using defaults:', error)
    return NextResponse.json(
      { settings: DEFAULT_BRANDING_SETTINGS },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

export async function PUT(request: NextRequest) {
  try {
    await requireOwner()
    const body = await request.json().catch(() => ({}))
    const settings = normalizeBrandingSettings(body)

    await prisma.integration.upsert({
      where: { name: BRANDING_INTEGRATION_NAME },
      update: {
        enabled: settings.configured,
        config: JSON.stringify(settings),
      },
      create: {
        name: BRANDING_INTEGRATION_NAME,
        enabled: settings.configured,
        config: JSON.stringify(settings),
      },
    })
    await publishRealtimeChange({ action: 'UPDATE', entity: 'Settings', entityId: BRANDING_INTEGRATION_NAME })

    return NextResponse.json({ settings })
  } catch (error) {
    console.error('Failed to save branding settings:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to save branding settings' },
      { status: 500 },
    )
  }
}
