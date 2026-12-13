import { NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { getStockyConfig, userCanUseStocky } from '@/lib/stocky'
import { clearStockyConversation, getStockyConversation, resolveStockyConversationScope } from '@/lib/stocky-conversation'

async function requireStockyConversationAccess() {
  const permissions = await requirePermissionKey('stocky.use')
  const config = await getStockyConfig()
  if (!userCanUseStocky(config, permissions)) {
    throw new Error('Forbidden')
  }
  return { permissions, config }
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : 'Stocky conversation could not be loaded.'
  const status = message === 'Unauthorized' ? 401 : message.startsWith('Forbidden') ? 403 : 500
  return NextResponse.json({ error: message }, { status })
}

export async function GET() {
  try {
    const { permissions, config } = await requireStockyConversationAccess()
    const conversation = await getStockyConversation(resolveStockyConversationScope(permissions))
    return NextResponse.json(config.showRelatedLinks ? conversation : {
      ...conversation,
      messages: conversation.messages.map((message) => ({ ...message, references: undefined })),
    })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function DELETE() {
  try {
    const { permissions } = await requireStockyConversationAccess()
    await clearStockyConversation(resolveStockyConversationScope(permissions))
    return NextResponse.json({ success: true })
  } catch (error) {
    return errorResponse(error)
  }
}
