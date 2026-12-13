import { NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { getStockyConfig, isStockyConfigured, userCanUseStocky } from '@/lib/stocky'
import { resolveStockyConversationScope } from '@/lib/stocky-conversation'

export async function GET() {
  try {
    const permissions = await requirePermissionKey('stocky.use')
    const config = await getStockyConfig()
    const { scopeKey } = resolveStockyConversationScope(permissions)

    return NextResponse.json({
      enabled: config.enabled,
      configured: isStockyConfigured(config),
      allowed: userCanUseStocky(config, permissions),
      scopeKey,
      userId: permissions.userId,
      assistantSubtitle: config.assistantSubtitle,
      headerMessages: config.headerMessages,
      workingMessages: config.workingMessages,
      showRelatedLinks: config.showRelatedLinks,
    })
  } catch (error) {
    return NextResponse.json(
      { enabled: false, configured: false, allowed: false, assistantSubtitle: 'IT Assistant', headerMessages: [], workingMessages: [] },
      { status: error instanceof Error && error.message === 'Unauthorized' ? 401 : 500 },
    )
  }
}
