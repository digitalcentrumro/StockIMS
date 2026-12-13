import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { isDemoSessionOverlayEnabled } from '@/lib/demo-mode'
import type { UserPermissions } from '@/lib/permissions'
import type { StockyConversationState } from '@/lib/stocky-tools'

const MAX_STORED_MESSAGES = 200
const MAX_RETURNED_MESSAGES = 100

export type StockyChatReference = {
  label: string
  href: string
}

export type StockyChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  references?: StockyChatReference[]
}

export type StockyConversationScope = {
  userId: string
  scopeKey: string
}

export function resolveStockyConversationScope(permissions: Pick<UserPermissions, 'userId' | 'demoSessionId'>): StockyConversationScope {
  return {
    userId: permissions.userId,
    scopeKey: isDemoSessionOverlayEnabled() && permissions.demoSessionId
      ? `demo:${permissions.demoSessionId}`
      : `user:${permissions.userId}`,
  }
}

function parseReferences(value: Prisma.JsonValue | null): StockyChatReference[] | undefined {
  if (!Array.isArray(value)) return undefined
  const references = value.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return []
    const label = typeof item.label === 'string' ? item.label : ''
    const href = typeof item.href === 'string' ? item.href : ''
    return label && href.startsWith('/') ? [{ label, href }] : []
  })
  return references.length ? references : undefined
}

function parseConversationState(value: Prisma.JsonValue | null): StockyConversationState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as StockyConversationState
}

export async function getStockyConversation(scope: StockyConversationScope) {
  const conversation = await prisma.stockyConversation.findUnique({
    where: { scopeKey: scope.scopeKey },
    include: {
      messages: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: MAX_RETURNED_MESSAGES,
      },
    },
  })

  if (!conversation) {
    return { messages: [] as StockyChatMessage[], conversationState: null }
  }

  return {
    messages: conversation.messages.reverse().flatMap((message) => {
      if (message.role !== 'user' && message.role !== 'assistant') return []
      return [{
        id: message.id,
        role: message.role,
        content: message.content,
        references: parseReferences(message.references),
      } satisfies StockyChatMessage]
    }),
    conversationState: parseConversationState(conversation.conversationState),
  }
}

export async function appendStockyExchange({
  scope,
  userMessage,
  assistantMessage,
  conversationState,
}: {
  scope: StockyConversationScope
  userMessage: string
  assistantMessage: { content: string; references?: StockyChatReference[] }
  conversationState: StockyConversationState
}) {
  await prisma.$transaction(async (transaction) => {
    const conversation = await transaction.stockyConversation.upsert({
      where: { scopeKey: scope.scopeKey },
      create: {
        userId: scope.userId,
        scopeKey: scope.scopeKey,
        conversationState: conversationState as Prisma.InputJsonValue,
      },
      update: {
        conversationState: conversationState as Prisma.InputJsonValue,
      },
    })
    const createdAt = new Date()

    await transaction.stockyMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'user',
        content: userMessage,
        createdAt,
      },
    })
    await transaction.stockyMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'assistant',
        content: assistantMessage.content,
        references: assistantMessage.references?.length
          ? assistantMessage.references as Prisma.InputJsonValue
          : Prisma.JsonNull,
        createdAt: new Date(createdAt.getTime() + 1),
      },
    })

    const retained = await transaction.stockyMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_STORED_MESSAGES,
      select: { id: true },
    })
    await transaction.stockyMessage.deleteMany({
      where: {
        conversationId: conversation.id,
        id: { notIn: retained.map((message) => message.id) },
      },
    })
  })
}

export async function clearStockyConversation(scope: StockyConversationScope) {
  await prisma.stockyConversation.deleteMany({ where: { scopeKey: scope.scopeKey } })
}
