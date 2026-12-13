import { NextRequest, NextResponse } from 'next/server'
import { createAuditLog } from '@/lib/audit'
import { requireOwner } from '@/lib/permissions'
import { createRouteErrorResponse } from '@/lib/error-handler'
import {
  DEFAULT_STOCKY_CONFIG,
  getStockyConfig,
  maskStockyConfig,
  normalizeStockyConfig,
  saveStockyConfig,
} from '@/lib/stocky'
import { z } from 'zod'

const stockyConfigSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(['openai', 'openrouter', 'opencode', 'custom']),
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(),
  model: z.string().min(1),
  rules: z.string().optional(),
  assistantSubtitle: z.string().trim().min(1).max(80).optional(),
  headerMessages: z.array(z.string().trim().min(1).max(160)).min(1).max(30).optional(),
  workingMessages: z.array(z.string().trim().min(1).max(160)).min(1).max(30).optional(),
  showRelatedLinks: z.boolean().optional(),
})

export async function GET() {
  try {
    await requireOwner()

    const config = await getStockyConfig()
    return NextResponse.json(maskStockyConfig(config))
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to fetch Stocky config')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const permissions = await requireOwner()

    const body = await request.json()
    const data = stockyConfigSchema.parse(body)
    const existing = await getStockyConfig()
    const apiKey = data.apiKey && !data.apiKey.startsWith('*')
      ? data.apiKey.trim()
      : existing.apiKey

    const nextConfig = normalizeStockyConfig({
      ...DEFAULT_STOCKY_CONFIG,
      ...existing,
      ...data,
      apiKey,
      allowedUserIds: existing.allowedUserIds,
    }, data.enabled)

    const saved = await saveStockyConfig(nextConfig)

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Integration',
      entityId: 'stocky_ai',
      details: {
        name: 'stocky_ai',
        enabled: saved.enabled,
        provider: saved.provider,
        model: saved.model,
        hasApiKey: Boolean(saved.apiKey),
        rulesConfigured: Boolean(saved.rules.trim()),
        headerMessageCount: saved.headerMessages.length,
        workingMessageCount: saved.workingMessages.length,
        showRelatedLinks: saved.showRelatedLinks,
      },
    })

    return NextResponse.json(maskStockyConfig(saved))
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return createRouteErrorResponse(error, 'Failed to save Stocky config')
  }
}
