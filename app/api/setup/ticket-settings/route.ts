import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import {
  DEFAULT_TICKET_FIELD_USAGE,
  TICKET_SETTINGS_INTEGRATION_NAME,
  TICKET_PLATFORM_OPTIONS,
  normalizeTicketSettingsConfig,
} from '@/lib/ticket-settings'
import { enforceSetupSession } from '@/lib/setup-session'

const ticketSettingsSchema = z.object({
  platform: z.enum(TICKET_PLATFORM_OPTIONS.map((option) => option.value) as [string, ...string[]]).optional(),
  urlTemplate: z.string().min(1).optional(),
  ticketNumberLength: z.coerce.number().int().min(1).max(20).optional(),
  onboardingFormat: z.string().min(1),
  offboardingFormat: z.string().min(1),
  requestFormat: z.string().min(1).optional(),
  purchaseFormat: z.string().min(1),
  baseUrl: z.string().min(1).optional(),
  fieldUsage: z.record(z.string(), z.boolean()).optional(),
})

export async function POST(req: NextRequest) {
  const setupAccess = await enforceSetupSession(req)
  if (setupAccess) return setupAccess

  try {
    const body = await req.json()
    const validated = ticketSettingsSchema.parse(body)

    const config = normalizeTicketSettingsConfig({
      platform: validated.platform as any,
      urlTemplate: validated.urlTemplate,
      ticketNumberLength: validated.ticketNumberLength,
      onboardingFormat: validated.onboardingFormat,
      offboardingFormat: validated.offboardingFormat,
      requestFormat: validated.requestFormat,
      purchaseFormat: validated.purchaseFormat,
      baseUrl: validated.baseUrl,
      fieldUsage: {
        ...DEFAULT_TICKET_FIELD_USAGE,
        ...(validated.fieldUsage || {}),
      } as any,
    })

    await prisma.integration.upsert({
      where: { name: TICKET_SETTINGS_INTEGRATION_NAME },
      update: {
        enabled: true,
        config: JSON.stringify(config),
      },
      create: {
        name: TICKET_SETTINGS_INTEGRATION_NAME,
        enabled: true,
        config: JSON.stringify(config),
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Failed to save ticket settings:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid input data' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Failed to save ticket settings' }, { status: 500 })
  }
}
