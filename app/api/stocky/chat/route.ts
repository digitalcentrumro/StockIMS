import { NextRequest, NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import {
  buildStockySystemPrompt,
  callStockyProvider,
  getStockyConfig,
  userCanUseStocky,
} from '@/lib/stocky'
import {
  buildFallbackStockyPlan,
  buildStockyPlannerPrompt,
  executeStockyToolCalls,
  isCasualStockyMessage,
  parseStockyToolPlan,
  type StockyConversationState,
  type StockyToolRun,
} from '@/lib/stocky-tools'
import { appendStockyExchange } from '@/lib/stocky-conversation'
import { resolveStockyConversationScope } from '@/lib/stocky-conversation'
import { z } from 'zod'

const STOCKY_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'medium',
})

const chatSchema = z.object({
  message: z.string().min(1).max(2000),
  history: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().max(4000),
  })).optional(),
  conversationState: z.record(z.string(), z.unknown()).nullable().optional(),
})

function normalizeConversationState(value: Record<string, unknown> | null | undefined): StockyConversationState | null {
  if (!value) return null
  return {
    topic: typeof value.topic === 'string' ? value.topic : undefined,
    equipmentModels: Array.isArray(value.equipmentModels) ? value.equipmentModels.filter((item): item is string => typeof item === 'string') : undefined,
    equipmentTypeIds: Array.isArray(value.equipmentTypeIds) ? value.equipmentTypeIds.filter((item): item is string => typeof item === 'string') : undefined,
    equipmentStatus: typeof value.equipmentStatus === 'string' ? value.equipmentStatus : undefined,
    officeIds: Array.isArray(value.officeIds) ? value.officeIds.filter((item): item is string => typeof item === 'string') : undefined,
    officeNames: Array.isArray(value.officeNames) ? value.officeNames.filter((item): item is string => typeof item === 'string') : undefined,
    employeeId: typeof value.employeeId === 'string' ? value.employeeId : undefined,
    employeeName: typeof value.employeeName === 'string' ? value.employeeName : undefined,
    userId: typeof value.userId === 'string' ? value.userId : undefined,
    userName: typeof value.userName === 'string' ? value.userName : undefined,
    dateRange: typeof value.dateRange === 'object' && value.dateRange !== null
      ? {
          from: typeof (value.dateRange as Record<string, unknown>).from === 'string' ? (value.dateRange as Record<string, unknown>).from as string : '',
          to: typeof (value.dateRange as Record<string, unknown>).to === 'string' ? (value.dateRange as Record<string, unknown>).to as string : '',
          label: typeof (value.dateRange as Record<string, unknown>).label === 'string' ? (value.dateRange as Record<string, unknown>).label as string : '',
        }
      : undefined,
  }
}

function buildStockyAnswerPrompt({
  question,
  toolRun,
}: {
  question: string
  toolRun: Awaited<ReturnType<typeof executeStockyToolCalls>>
}) {
  return [
    'Answer the user using only the verified StockIMS tool results below.',
    'Do not invent counts, records, links, names, statuses, dates, or explanations that are not supported by tool results.',
    'If the tool results are ambiguous or empty, say exactly what could not be verified and ask one short clarifying question when useful.',
    'For app user/team activity questions, summarize recorded StockIMS operational activity only. Do not judge productivity, performance, effort, or intent.',
    'For follow-up count questions, reuse the filters represented in conversationState when they are relevant.',
    'Treat explicit total, returned, and byStatus values in tool results as authoritative. Never recalculate them from a truncated item list.',
    'If returned is smaller than total, say that the list is partial and never describe it as the complete list.',
    'For office-specific inventory questions, state that an item is unavailable only when the tool result has officeResolution "matched" and an authoritative total of 0 for that exact office and inventory filter.',
    'An example list, first page, returned array, or missing example is never proof that inventory is unavailable. Use total/summary for existence and counts, and use examples only to illustrate verified matches.',
    'If officeResolution is "unresolved", do not claim availability or absence. Say the office could not be matched and ask the user to clarify its name.',
    'When listing employees, equipment, accessories, components, consumables, or licenses, preserve each exact display name from the tool result. The StockIMS client turns verified reference names into clickable internal links.',
    'For cost questions, use only cost_summary totals and its currency. Mention an office or category filter when one is present, and do not confuse current inventory value with historical purchase spending.',
    'Never include a different category or model merely because it shares a manufacturer name with the requested product.',
    'Keep the answer concise and practical. Mention relevant filters/date range when they affect the result.',
    'For integration status summaries, use a readable grouped format: state the total on its own line, then separate "Configured and Active" and "Configured but Inactive" groups with counts and human-friendly integration names. Use title case, spaces instead of underscores, and blank lines between groups.',
    'Never print raw application paths or URLs in the answer. Navigation is rendered separately from the verified references.',
    '',
    `Question: ${question}`,
    `Tool plan: ${JSON.stringify(toolRun.plan)}`,
    `Tool results: ${JSON.stringify(toolRun.results)}`,
    `Conversation state: ${JSON.stringify(toolRun.conversationState)}`,
  ].join('\n')
}

function formatIntegrationStatusAnswer(question: string, toolRun: StockyToolRun): string | null {
  if (!/\bintegrations?\b/i.test(question)) return null

  const manageResult = toolRun.results.find((result) => result.tool === 'manage_summary')
  if (!manageResult || typeof manageResult.data !== 'object' || manageResult.data === null) return null

  const status = (manageResult.data as Record<string, unknown>).integrationStatus
  if (typeof status !== 'object' || status === null) return null

  const record = status as Record<string, unknown>
  const total = typeof record.total === 'number' ? record.total : null
  const active = Array.isArray(record.configuredAndActive)
    ? record.configuredAndActive.filter((name): name is string => typeof name === 'string')
    : []
  const inactive = Array.isArray(record.configuredButInactive)
    ? record.configuredButInactive.filter((name): name is string => typeof name === 'string')
    : []

  if (total === null) return null

  return [
    `There are ${total} integrations total.`,
    '',
    `${active.length} — Configured and Active:`,
    active.length > 0 ? active.join(', ') : 'None',
    '',
    `${inactive.length} — Configured but Inactive:`,
    inactive.length > 0 ? inactive.join(', ') : 'None',
  ].join('\n')
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function formatBytes(value: unknown) {
  const bytes = typeof value === 'number' ? value : 0
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

function formatTimestamp(value: unknown) {
  if (typeof value !== 'string') return 'Never'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return STOCKY_TIMESTAMP_FORMATTER.format(date)
}

function formatOperationalStatusAnswer(toolRun: StockyToolRun): string | null {
  const timeData = asRecord(toolRun.results.find((result) => result.tool === 'system_time')?.data)
  if (timeData) {
    const displayTime = typeof timeData.displayTime === 'string'
      ? timeData.displayTime
      : formatTimestamp(timeData.serverTime)
    const timezone = typeof timeData.timezone === 'string' ? timeData.timezone : 'server timezone'
    return `The current StockIMS server time is ${displayTime} (${timezone}).`
  }

  const backupData = asRecord(toolRun.results.find((result) => result.tool === 'backup_status')?.data)
  if (!backupData) return null
  if (backupData.forbidden === true) {
    return 'Your account does not have permission to view application backup information.'
  }

  const total = typeof backupData.totalBackups === 'number' ? backupData.totalBackups : 0
  const lastBackup = asRecord(backupData.lastBackup)
  const lastRestore = asRecord(backupData.lastSuccessfulRestore)
  const configuration = asRecord(backupData.configuration)
  const serviceState = configuration?.enabled === true ? 'Enabled' : 'Disabled'
  const destination = typeof configuration?.destination === 'string' ? configuration.destination.toUpperCase() : 'Not configured'
  const verification = typeof configuration?.verificationStatus === 'string'
    ? configuration.verificationStatus.replace(/_/g, ' ')
    : 'unknown'

  return [
    `StockIMS currently has ${total} backup${total === 1 ? '' : 's'} (${formatBytes(backupData.totalSizeBytes)} total).`,
    `Last backup: ${lastBackup ? `${formatTimestamp(lastBackup.createdAt)} (${formatBytes(lastBackup.sizeBytes)}, ${String(lastBackup.storage || 'unknown').toUpperCase()})` : 'No backup has been created yet.'}`,
    `Last successful restore: ${lastRestore ? `${formatTimestamp(lastRestore.restoredAt)}${lastRestore.restoredBy ? ` by ${lastRestore.restoredBy}` : ''}` : 'No successful restore is recorded.'}`,
    `Backup service: ${serviceState}; destination: ${destination}; verification: ${verification}.`,
  ].join('\n')
}

export async function POST(request: NextRequest) {
  try {
    const permissions = await requirePermissionKey('stocky.use')
    const body = await request.json()
    const data = chatSchema.parse(body)
    const config = await getStockyConfig()

    if (!userCanUseStocky(config, permissions)) {
      return NextResponse.json(
        { error: 'Stocky is not configured or your user does not have access.' },
        { status: 403 },
      )
    }

    const recentHistory = (data.history || []).slice(-6)
    const previousState = normalizeConversationState(data.conversationState)
    const casualConversation = isCasualStockyMessage(data.message)
    const fallbackToolCalls = casualConversation ? [] : buildFallbackStockyPlan(data.message, previousState)
    let toolCalls = fallbackToolCalls
    const useVerifiedOperationalPlan = fallbackToolCalls.some((call) => (
      call.tool === 'backup_status' || call.tool === 'system_time'
    ))

    if (!casualConversation && !useVerifiedOperationalPlan) {
      try {
        const planAnswer = await callStockyProvider(config, [
          {
            role: 'system',
            content: 'You are a strict StockIMS tool planner. Return JSON only. No prose, no Markdown.',
          },
          {
            role: 'user',
            content: buildStockyPlannerPrompt(data.message, previousState, recentHistory),
          },
        ])
        const parsedPlan = parseStockyToolPlan(planAnswer)
        if (parsedPlan?.length) {
          toolCalls = parsedPlan
        }
      } catch (plannerError) {
        console.warn('Stocky planner failed; using fallback plan:', plannerError)
      }
    }

    const toolRun = await executeStockyToolCalls({
      toolCalls,
      question: data.message,
      permissions,
      previousState,
    })

    const deterministicIntegrationAnswer = formatIntegrationStatusAnswer(data.message, toolRun)
    const deterministicOperationalAnswer = formatOperationalStatusAnswer(toolRun)
    const answer = casualConversation
      ? await callStockyProvider(config, [
          {
            role: 'system',
            content: 'You are Stocky, the friendly StockIMS assistant. Reply naturally and briefly to this casual message. Do not look up or claim application data, and do not include links.',
          },
          ...recentHistory.slice(-4),
          { role: 'user', content: data.message },
        ])
      : deterministicIntegrationAnswer || deterministicOperationalAnswer || await callStockyProvider(config, [
        {
          role: 'system',
          content: buildStockySystemPrompt(config.rules),
        },
        ...recentHistory.slice(-4),
        {
          role: 'user',
          content: buildStockyAnswerPrompt({ question: data.message, toolRun }),
        },
      ])

    // Casual conversation is deliberately link-free. This remains explicit at
    // the response boundary so a planner/tool regression cannot leak unrelated
    // inventory links into a greeting or other small-talk reply.
    const references = !casualConversation && config.showRelatedLinks ? toolRun.references : []

    await appendStockyExchange({
      scope: resolveStockyConversationScope(permissions),
      userMessage: data.message,
      assistantMessage: { content: answer, references },
      conversationState: toolRun.conversationState,
    })

    return NextResponse.json({
      answer,
      references,
      conversationState: toolRun.conversationState,
    })
  } catch (error) {
    console.error('Stocky chat failed:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Validation error', errors: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Stocky could not answer right now.' },
      { status: 500 },
    )
  }
}
