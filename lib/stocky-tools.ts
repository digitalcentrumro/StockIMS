import { z } from 'zod'
import {
  accessoryHref,
  componentHref,
  consumableHref,
  equipmentHref,
  employeeHref,
  licenseHref,
  type StockIMSReference,
} from '@/lib/app-links'
import { getInventoryCostStatistics, type InventoryCostCategory } from '@/lib/inventory-cost-statistics'
import { getBackupConfig, listBackups } from '@/lib/backup'
import { isLicenseExpired, isLicenseInStock } from '@/lib/license-availability'
import { summarizeConsumableRows, summarizeEquipmentRows } from '@/lib/inventory-statistics'
import { prisma } from '@/lib/prisma'
import { maskLicenseKeyForAudit } from '@/lib/license-key-mask'
import {
  getUserLicenseCategoryPermissions,
  getUserNetworkingOfficePermissions,
  officeScopeWhere,
  type UserPermissions,
} from '@/lib/permissions'

const MAX_TOOL_CALLS = 5
const DEFAULT_LIST_LIMIT = 10
const MAX_LIST_LIMIT = 25
const STOCKY_SERVER_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || process.env.TZ || 'UTC'
const STOCKY_SERVER_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'full',
  timeStyle: 'long',
  timeZone: STOCKY_SERVER_TIMEZONE,
})

const stockyToolNames = [
  'resolve_person',
  'resolve_entity',
  'equipment_count',
  'equipment_search',
  'equipment_detail',
  'equipment_history',
  'employee_profile',
  'employee_count',
  'employee_assignments',
  'employee_activity_summary',
  'user_activity_summary',
  'team_activity_summary',
  'workflow_activity_summary',
  'user_operational_impact',
  'license_count',
  'license_search',
  'license_attention',
  'networking_count',
  'networking_search',
  'component_count',
  'component_search',
  'accessory_count',
  'accessory_search',
  'consumable_stock',
  'transfer_summary',
  'recovery_summary',
  'audit_activity_summary',
  'inventory_changes_summary',
  'cost_summary',
  'backup_status',
  'system_time',
  'office_summary',
  'manage_summary',
] as const

export type StockyToolName = (typeof stockyToolNames)[number]

export type StockyConversationState = {
  topic?: string
  equipmentModels?: string[]
  equipmentTypeIds?: string[]
  equipmentStatus?: string
  officeIds?: string[]
  officeNames?: string[]
  employeeId?: string
  employeeName?: string
  userId?: string
  userName?: string
  dateRange?: StockyDateRange
}

export type StockyDateRange = {
  from: string
  to: string
  label: string
}

export type StockyToolCall = {
  tool: StockyToolName
  args: Record<string, unknown>
}

export type StockyToolResult = {
  tool: StockyToolName
  args: Record<string, unknown>
  data: unknown
  references?: StockIMSReference[]
  state?: Partial<StockyConversationState>
}

export type StockyToolRun = {
  plan: StockyToolCall[]
  results: StockyToolResult[]
  references: StockIMSReference[]
  conversationState: StockyConversationState
}

function forbiddenResult(tool: StockyToolName, args: Record<string, unknown>): StockyToolResult {
  return { tool, args, data: { forbidden: true, message: 'Your role or office scope does not allow Stocky to read this information.' } }
}

const stockyToolCallSchema = z.object({
  tool: z.enum(stockyToolNames),
  args: z.record(z.string(), z.unknown()).default({}),
})

const stockyToolPlanSchema = z.object({
  toolCalls: z.array(stockyToolCallSchema).max(MAX_TOOL_CALLS).default([]),
})

function normalizeString(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeStringArray(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const normalized = normalizeString(item)
    return normalized ? [normalized] : []
  })
}

export function normalizeStatus(value: unknown) {
  const status = normalizeString(value).toUpperCase().replace(/[\s-]+/g, '_')
  if (status === 'ASSIGNED' || status === 'IN_USE' || status === 'USED') return 'ASSIGNED'
  if (status === 'IN_STOCK' || status === 'STOCK' || status === 'AVAILABLE' || status === 'AVAILABILITY') return 'IN_STOCK'
  if (status === 'RETIRED') return 'RETIRED'
  if (status === 'RECOVERED') return 'RECOVERED'
  if (status === 'ACTIVE') return 'ACTIVE'
  if (status === 'EXPIRED') return 'EXPIRED'
  if (status === 'RENEWAL_NEEDED') return 'RENEWAL_NEEDED'
  if (status === 'INACTIVE') return 'INACTIVE'
  return status || undefined
}

function clampLimit(value: unknown) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return DEFAULT_LIST_LIMIT
  return Math.min(MAX_LIST_LIMIT, Math.max(1, Math.floor(parsed)))
}

function tokenize(value: string | null | undefined) {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 1)
    // Normalize simple English plurals without corrupting singular words such as
    // "across", "status", or "analysis". Corrupting "across" into "acros"
    // caused broad questions to be interpreted as literal search filters.
    .map((token) => (token.endsWith('s') && token.length > 3 && !/(ss|us|is)$/.test(token) ? token.slice(0, -1) : token))
}

function compact(value: string | null | undefined) {
  return (value || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
}

type StockyOfficeCandidate = { id: string; name: string }

type StockyOfficeFilter = {
  officeIds: string[]
  officeNames: string[]
  requestedOffice: string | null
  resolution: 'all_permitted' | 'matched' | 'unresolved'
  where: { in: string[] } | undefined
}

const GENERIC_OFFICE_TOKENS = new Set([
  'office', 'offices', 'headquarters', 'campus', 'studio', 'studios', 'hub', 'centre', 'center', 'site',
  'technology', 'regional', 'commercial', 'engineering', 'operations', 'compliance', 'global', 'ltd',
])

function isWithinOneEdit(left: string, right: string) {
  if (left === right) return true
  if (Math.abs(left.length - right.length) > 1) return false
  let leftIndex = 0
  let rightIndex = 0
  let edits = 0
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex += 1
      rightIndex += 1
      continue
    }
    edits += 1
    if (edits > 1) return false
    if (left.length > right.length) leftIndex += 1
    else if (right.length > left.length) rightIndex += 1
    else {
      leftIndex += 1
      rightIndex += 1
    }
  }
  return edits + Number(leftIndex < left.length || rightIndex < right.length) <= 1
}

export function matchStockyOfficeNames(value: string, offices: StockyOfficeCandidate[]) {
  const valueCompact = compact(value)
  const valueTokens = tokenize(value).filter((token) => token.length >= 4 && !COMMON_QUESTION_TOKENS.has(token) && !GENERIC_OFFICE_TOKENS.has(token))
  if (!valueCompact || valueTokens.length === 0) return []

  return offices.filter((office) => {
    const officeCompact = compact(office.name)
    if (officeCompact.length >= 4 && (valueCompact.includes(officeCompact) || officeCompact.includes(valueCompact))) return true
    const officeTokens = tokenize(office.name).filter((token) => token.length >= 4 && !GENERIC_OFFICE_TOKENS.has(token))
    return officeTokens.some((officeToken) => valueTokens.some((valueToken) => isWithinOneEdit(valueToken, officeToken)))
  })
}

function resetsOfficeScope(question: string) {
  return /\b(?:across|from|in|at)\s+all\s+(?:the\s+)?(?:offices|locations|sites)\b|\bcompany[- ]wide\b|\bwithout\s+(?:an?\s+)?office\s+filter\b/i.test(question)
}

function requestedOfficeText(args: Record<string, unknown>) {
  return normalizeString(args.office) || normalizeString(args.location) || normalizeStringArray(args.offices).join(' ')
}

async function resolveStockyOfficeFilter({
  args,
  question,
  permissions,
  previous,
  permittedOfficeIds,
}: {
  args: Record<string, unknown>
  question: string
  permissions: UserPermissions
  previous?: StockyConversationState
  permittedOfficeIds?: string[]
}): Promise<StockyOfficeFilter> {
  const permissionScope = permittedOfficeIds ?? officeScopeWhere(permissions)?.in
  const offices = await prisma.office.findMany({
    where: permissionScope ? { id: { in: permissionScope } } : undefined,
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  })
  const explicitOffice = requestedOfficeText(args)
  const reset = !explicitOffice && resetsOfficeScope(question)
  const explicitMatches = explicitOffice ? matchStockyOfficeNames(explicitOffice, offices) : []
  const questionMatches = !explicitOffice && !reset ? matchStockyOfficeNames(question, offices) : []
  const previousIds = !explicitOffice && !reset && questionMatches.length === 0 ? new Set(previous?.officeIds || []) : new Set<string>()
  const previousMatches = previousIds.size > 0 ? offices.filter((office) => previousIds.has(office.id)) : []
  const matches = explicitOffice ? explicitMatches : questionMatches.length > 0 ? questionMatches : previousMatches
  const unresolved = Boolean(explicitOffice) && matches.length === 0
  const officeIds = matches.map((office) => office.id)
  const officeNames = matches.map((office) => office.name)

  return {
    officeIds,
    officeNames,
    requestedOffice: explicitOffice || null,
    resolution: unresolved ? 'unresolved' : officeIds.length > 0 ? 'matched' : 'all_permitted',
    where: officeIds.length > 0 ? { in: officeIds } : unresolved ? { in: [] } : permissionScope ? { in: permissionScope } : undefined,
  }
}

function officeFilterData(filter: StockyOfficeFilter) {
  return {
    offices: filter.officeNames,
    requestedOffice: filter.requestedOffice,
    officeResolution: filter.resolution,
  }
}

function removeResolvedOfficeTerms(terms: string[], filter: StockyOfficeFilter) {
  if (filter.officeNames.length === 0) return terms
  const officeTokens = filter.officeNames.flatMap((name) => tokenize(name))
  return terms.filter((term) => {
    const normalized = compact(term)
    return !officeTokens.some((token) => normalized === compact(token) || (normalized.length >= 4 && isWithinOneEdit(normalized, compact(token))))
  })
}

function extractIdentifierCandidates(value: string) {
  return Array.from(new Set(
    value
      .split(/[^A-Za-z0-9_-]+/g)
      .map((item) => item.trim())
      .filter((item) => item.length >= 5 && /[A-Za-z]/.test(item) && /\d/.test(item))
      .slice(0, 12),
  ))
}

function parseDateRange(args: Record<string, unknown>, question: string, previous?: StockyConversationState): StockyDateRange {
  const from = normalizeString(args.from || args.dateFrom)
  const to = normalizeString(args.to || args.dateTo)
  const parsedFrom = from ? new Date(from) : null
  const parsedTo = to ? new Date(to) : null
  if (parsedFrom && parsedTo && !Number.isNaN(parsedFrom.getTime()) && !Number.isNaN(parsedTo.getTime())) {
    return { from: parsedFrom.toISOString(), to: parsedTo.toISOString(), label: `${from} to ${to}` }
  }

  const now = new Date()
  const lower = question.toLowerCase()
  const days = lower.includes('today')
    ? 1
    : lower.includes('yesterday')
      ? 2
      : lower.includes('week')
        ? 7
        : lower.includes('month') || lower.includes('30 day')
          ? 30
          : lower.includes('quarter')
            ? 90
            : Number(args.days) || undefined

  if (!days && previous?.dateRange) {
    return previous.dateRange
  }

  const fromDate = new Date(now)
  fromDate.setDate(now.getDate() - (days || 30))
  return {
    from: fromDate.toISOString(),
    to: now.toISOString(),
    label: days ? `last ${days} day${days === 1 ? '' : 's'}` : 'last 30 days',
  }
}

function addReference(references: StockIMSReference[], seen: Set<string>, reference: StockIMSReference | undefined) {
  if (!reference?.href || !reference.label) return
  const key = `${reference.label}::${reference.href}`
  if (seen.has(key)) return
  seen.add(key)
  references.push(reference)
}

function mergeState(current: StockyConversationState, next: Partial<StockyConversationState> | undefined) {
  if (!next) return current
  return { ...current, ...Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined && value !== null)) }
}

function getQuestionQuery(args: Record<string, unknown>, question: string) {
  return normalizeString(args.query) || normalizeString(args.search) || question
}

const COMMON_QUESTION_TOKENS = new Set([
  'what', 'which', 'where', 'when', 'who', 'how', 'many', 'much', 'show', 'list', 'give', 'tell', 'provide', 'here',
  'have', 'with', 'from', 'across', 'all', 'our', 'my', 'the', 'that', 'this', 'need', 'needs',
  'attention', 'current', 'currently', 'please', 'about', 'do', 'does', 'did', 'we', 'you', 'any',
  'each', 'every', 'item', 'items', 'record', 'records', 'total', 'overall', 'in', 'on', 'at', 'of',
  'to', 'for', 'and', 'or', 'available', 'inventory', 'is', 'are', 'was', 'were',
  'equipment', 'asset', 'office', 'location', 'license', 'subscription', 'network', 'networking',
  'device', 'component', 'accessory', 'consumable', 'employee', 'people', 'staff', 'user', 'users',
  'under', 'based', 'working', 'work', 'started', 'start', 'ended', 'end', 'date', 'today', 'yesterday',
  'entity', 'department', 'title', 'job', 'manager', 'line', 'remote', 'hybrid', 'onsite', 'active', 'former',
])

export function getDomainTerms(args: Record<string, unknown>, question: string, domainTokens: string[]) {
  const explicit = normalizeString(args.query) || normalizeString(args.search)
  // Planner-provided queries are already extracted entity/model/product names.
  // Preserve them as one phrase so "Lenovo E14" or an asset identifier does
  // not degrade into broad OR matches on a shared vendor/prefix token.
  if (explicit && compact(explicit) !== compact(question)) return [explicit]
  const raw = explicit || question
  const ignored = new Set([...COMMON_QUESTION_TOKENS, ...domainTokens.flatMap((token) => tokenize(token))])
  return tokenize(raw).filter((token) => !ignored.has(token)).slice(0, 4)
}

export function detectEquipmentStatus(question: string, previous?: StockyConversationState) {
  const lower = question.toLowerCase()
  const wantsAssigned = /\b(assigned|in use|used by|with employees)\b/.test(lower)
  const wantsStock = /\b(in stock|available|stock)\b/.test(lower)
  if (wantsAssigned && wantsStock) return undefined
  if (wantsAssigned) return 'ASSIGNED'
  if (wantsStock) return 'IN_STOCK'
  if (/\b(retired)\b/.test(lower)) return 'RETIRED'
  if (/\b(recovered)\b/.test(lower)) return 'RECOVERED'
  return previous?.equipmentStatus
}

function resetsEquipmentModelScope(question: string) {
  return /\b(all|any|every)\s+(equipment|asset|model|type)s?\b|\bacross\s+all\b|\bnot\s+(just|only|necessarily)\b|\bin\s+general\b/i.test(question)
}

function detectEntityHints(question: string) {
  const lower = question.toLowerCase()
  return {
    wantsCount: /\b(how many|count|total|number of)\b/.test(lower),
    wantsActivity: /\b(activity|did|done|performed|handled|descurcat|wasted time|lately|last week|past month)\b/.test(lower),
    wantsHistory: /\b(history|timeline|trail|movement|audit)\b/.test(lower),
    wantsEquipment: /\b(equipment|asset|assets|laptop|macbook|latitude|monitor|iphone|ipad|workstation|serial|imei|asset tag|stock)\b/.test(lower),
    wantsLicense: /\b(license|licenses|seat|seats|subscription|subscriptions|renewal|expired)\b/.test(lower),
    wantsNetwork: /\b(network|networking|router|switch|firewall|ip|mac|wifi|access point)\b/.test(lower),
    wantsComponent: /\b(component|components|cpu|ram|memory|storage|gpu|build)\b/.test(lower),
    wantsAccessory: /\b(accessory|accessories|headset|keyboard|mouse|dock)\b/.test(lower),
    wantsConsumable: /\b(consumable|consumables|battery|batteries|toner|label|stock level)\b/.test(lower),
    wantsTransfer: /\b(transfer|transferred|movement)\b/.test(lower),
    wantsRecovery: /\b(recover|recovered|recovery|retrieve|retrieval)\b/.test(lower),
    wantsOffice: /\b(office|offices|location|locations)\b/.test(lower),
    wantsCost: /\b(cost|costs|value|values|valuation|worth|spend|spending)\b/.test(lower),
    wantsBackup: /\b(backups?|snapshots?)\b/.test(lower)
      || /\b(?:database|application|app)\s+restor(?:e|ed|ation)\b/.test(lower),
    wantsTime: /\b(?:current|server|system)\s+(?:time|date and time)\b/.test(lower)
      || /\bwhat(?:'s| is)\s+(?:the\s+)?(?:time|date)\b/.test(lower)
      || /\bwhat time is it\b|\btime now\b|\btoday'?s date\b/.test(lower),
    wantsEmployee: /\b(employee|employees|people|staff|workforce|headcount)\b/.test(lower)
      || /\b(it|help\s*desk|helpdesk|department|job\s*title)\b.*\busers?\b/.test(lower),
    wantsManage: /\b(manage|integration|integrations|role|roles|team member|users|configuration|configure|instructions)\b/.test(lower),
    wantsLicenseAttention: /\b(attention|expir(?:e|es|ed|ing|ation|ations|y)?|renew(?:al|als|ing)?|overdue)\b/.test(lower) && /\b(license|licenses|subscription|subscriptions|seat|seats)\b/.test(lower),
  }
}

export function getStockyToolCatalog() {
  return [
    'resolve_person(query, includeUsers?, includeEmployees?): find matching app users/operators and employees.',
    'resolve_entity(query, entityTypes?): find exact assets, licenses, offices, network devices, components, accessories, or consumables.',
    'equipment_count(query?, models?, status?, office?, groupBy?): aggregate equipment with page-matched summary plus raw/effective status breakdowns by model/status/office/category/specs.',
    'equipment_search(query?, models?, status?, office?, limit?): list matching equipment only when details are needed; total is authoritative even when examples are limited.',
    'equipment_detail(query|id|assetTag|serialNumber|imei): one exact equipment record.',
    'equipment_history(query|id, from?, to?, limit?): timeline for one equipment item.',
    'employee_profile(query|employeeId): minimal employee profile.',
    'employee_count(query?, office?, entity?, remoteWork?, jobTitle?, department?, lineManager?, startDate?, endDate?, startDateFrom?, startDateTo?, endDateFrom?, endDateTo?, status?, limit?): filtered employee totals and matching employee list.',
    'employee_assignments(query|employeeId): current equipment, licenses, and accessories for an employee.',
    'employee_activity_summary(query|employeeId, from?, to?): inventory-related events involving an employee.',
    'user_activity_summary(query|userId, from?, to?): operator activity from audit logs.',
    'team_activity_summary(from?, to?): operator activity grouped by app user.',
    'workflow_activity_summary(workflow, from?, to?): onboarding/offboarding/assignment/transfer/recovery/import/export summary.',
    'user_operational_impact(query|userId, from?, to?): aggregate assets/licenses/employees affected by one operator.',
    'license_count(query?, status?, category?, product?, groupBy?): aggregate licenses with page-matched total/in-stock/assigned/expired summary.',
    'license_search(query?, status?, limit?): list matching licenses with an authoritative total and bounded examples.',
    'license_attention(days?: 90, limit?): expired, renewal-needed, and soon-expiring licenses.',
    'networking_count(query?, status?, office?, groupBy?): aggregate network devices with page-matched total/active/inactive summary.',
    'networking_search(query?, assetTag?, serialNumber?, ipAddress?, macAddress?, status?, office?, limit?): list matching network devices and hardware details with an authoritative total.',
    'component_count(query?, status?, office?, groupBy?): aggregate components with page-matched total/in-stock/installed summary.',
    'component_search(query?, status?, office?, limit?): list matching components with an authoritative total and bounded examples.',
    'accessory_count(query?, status?, office?): aggregate accessories with page-matched total/in-stock/assigned summary.',
    'accessory_search(query?, status?, office?, limit?): list matching accessories with an authoritative total and bounded examples.',
    'consumable_stock(query?, office?, lowStockOnly?): consumable stock with office-filtered authoritative totals and bounded examples.',
    'transfer_summary(query?, from?, to?): equipment transfer summary.',
    'recovery_summary(query?, from?, to?): equipment recovery summary from audit logs.',
    'audit_activity_summary(query?, entity?, action?, from?, to?): concise audit activity summary.',
    'inventory_changes_summary(from?, to?): create/update/delete inventory actions summary.',
    'cost_summary(office?, category?): current inventory value by asset category and office. Use for costs, value, valuation, worth, or spending questions.',
    'backup_status(): backup count, latest backup, latest successful restore, schedule, destination, and verification state. Requires backup-management access.',
    'system_time(): current StockIMS server clock, timezone, UTC offset, and process uptime.',
    'office_summary(query?): office-level people/assets/licenses/networking summary.',
    'manage_summary(section?, query?): offices, users, roles, and configured integrations without secrets.',
  ].join('\n')
}

export function buildStockyPlannerPrompt(question: string, previousState: StockyConversationState | null, history: Array<{ role: string; content: string }>) {
  return [
    'Plan read-only StockIMS tools for the user question.',
    'Return JSON only in this exact shape: {"toolCalls":[{"tool":"equipment_count","args":{"query":"..."}}]}',
    'Use at most 4 tools. Prefer aggregate tools for counts and summaries. Never request broad raw data.',
    'For inventory availability, existence, or office questions, always preserve the office, status, model/category/product, and other explicit filters. Never infer absence from a limited result list.',
    'Do not pass the full user question as query. Query is only a specific name, model, identifier, office, category, product, or person extracted from the question; omit it for broad totals.',
    'Never put natural-language ranges such as "last 30 days" in from/to. Omit from/to unless they are ISO dates; the tools parse natural-language ranges from the question.',
    'When a question asks for all equipment, all models, or all types, do not reuse previous equipmentModels.',
    'Use employee_count for employee totals/headcount and for user lists described by employee job title or department (for example, IT HelpDesk users). Use license_attention whenever the user asks which licenses expire, need renewal, or need attention.',
    'Use user_activity_summary for app/team member activity. Use employee_activity_summary only when the person is the inventory subject.',
    'If the question is a follow-up, reuse previousState filters such as equipmentModels/status/officeNames/dateRange, but a newly named model, product, category, office, or status overrides the previous value.',
    '',
    'Available tools:',
    getStockyToolCatalog(),
    '',
    `previousState: ${JSON.stringify(previousState || {})}`,
    `recentHistory: ${JSON.stringify(history.slice(-4))}`,
    `question: ${question}`,
  ].join('\n')
}

export function parseStockyToolPlan(content: string): StockyToolCall[] | null {
  const cleaned = content
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) return null

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1))
    const plan = stockyToolPlanSchema.parse(parsed)
    return plan.toolCalls.slice(0, MAX_TOOL_CALLS)
  } catch {
    return null
  }
}

export function buildFallbackStockyPlan(question: string, previousState?: StockyConversationState | null): StockyToolCall[] {
  const hints = detectEntityHints(question)
  const status = detectEquipmentStatus(question, previousState || undefined)
  const calls: StockyToolCall[] = []
  const wantsUnclassifiedInventoryCount = hints.wantsCount
    && /\b(how many|count|number of)\b.*\b(do we have|are there|inventory)\b/i.test(question)
    && !hints.wantsEmployee
    && !hints.wantsLicense
    && !hints.wantsNetwork
    && !hints.wantsComponent
    && !hints.wantsAccessory
    && !hints.wantsConsumable
    && !hints.wantsOffice
    && !hints.wantsManage

  if (hints.wantsActivity) {
    calls.push({ tool: 'resolve_person', args: { query: question, includeUsers: true, includeEmployees: true } })
    calls.push({ tool: 'user_activity_summary', args: { query: question } })
    if (/\b(employee|assigned to|has assigned|holder)\b/i.test(question)) {
      calls.push({ tool: 'employee_activity_summary', args: { query: question } })
    }
    return calls
  }

  if (hints.wantsBackup || (previousState?.topic === 'backups' && /\b(restor(?:e|ed|ation)|latest|last|schedule|destination|verification)\b/i.test(question))) {
    calls.push({ tool: 'backup_status', args: {} })
    return calls
  }

  if (hints.wantsTime) {
    calls.push({ tool: 'system_time', args: {} })
    return calls
  }

  if (hints.wantsCost) {
    calls.push({ tool: 'cost_summary', args: {} })
    return calls
  }

  if (hints.wantsCount && (hints.wantsEquipment || wantsUnclassifiedInventoryCount || previousState?.equipmentModels?.length)) {
    const reuseModels = resetsEquipmentModelScope(question) ? undefined : previousState?.equipmentModels
    calls.push({
      tool: 'equipment_count',
      args: {
        query: question,
        models: reuseModels,
        status,
      },
    })
    return calls
  }

  if (hints.wantsHistory && hints.wantsEquipment) {
    calls.push({ tool: 'equipment_detail', args: { query: question } })
    calls.push({ tool: 'equipment_history', args: { query: question } })
    return calls
  }

  if (hints.wantsEmployee) {
    calls.push({ tool: hints.wantsCount || /\b(employees|people|staff|workforce|headcount|users)\b/i.test(question) ? 'employee_count' : 'employee_profile', args: {} })
  }

  if (hints.wantsEquipment) calls.push({ tool: 'equipment_search', args: { status } })

  if (hints.wantsLicense) calls.push({ tool: hints.wantsLicenseAttention ? 'license_attention' : hints.wantsCount ? 'license_count' : 'license_search', args: {} })
  if (hints.wantsNetwork) calls.push({ tool: hints.wantsCount ? 'networking_count' : 'networking_search', args: { query: question } })
  if (hints.wantsComponent) calls.push({ tool: hints.wantsCount ? 'component_count' : 'component_search', args: { query: question } })
  if (hints.wantsAccessory) calls.push({ tool: hints.wantsCount ? 'accessory_count' : 'accessory_search', args: { query: question } })
  if (hints.wantsConsumable) calls.push({ tool: 'consumable_stock', args: { query: question } })
  if (hints.wantsTransfer) calls.push({ tool: 'transfer_summary', args: { query: question } })
  if (hints.wantsRecovery) calls.push({ tool: 'recovery_summary', args: { query: question } })
  if (hints.wantsOffice) calls.push({ tool: 'office_summary', args: { query: question } })
  if (hints.wantsManage) calls.push({ tool: 'manage_summary', args: {} })

  if (calls.length === 0 && hints.wantsEquipment) {
    calls.push({ tool: 'equipment_search', args: { query: question, status } })
  }

  if (calls.length === 0) {
    calls.push({ tool: 'resolve_entity', args: { query: question } })
    calls.push({ tool: 'audit_activity_summary', args: { query: question } })
  }

  return calls.slice(0, MAX_TOOL_CALLS)
}

async function getLicenseCategoryScope(permissions: UserPermissions) {
  return getUserLicenseCategoryPermissions(permissions.userId)
}

async function getNetworkingOfficeScope(permissions: UserPermissions) {
  return getUserNetworkingOfficePermissions(permissions.userId)
}

async function resolveEquipmentTypes(query: string, explicitModels?: string[]) {
  const phrases = [query]
  const phraseCompacts = phrases.flatMap((phrase) => {
    const value = compact(phrase)
    return value.length > 2 ? [value] : []
  })
  const phraseTokens = new Set<string>()
  for (const phrase of phrases) {
    for (const token of tokenize(phrase)) {
      if (!COMMON_QUESTION_TOKENS.has(token)) phraseTokens.add(token)
    }
  }
  const allTypes = await prisma.equipmentType.findMany({
    select: {
      id: true,
      name: true,
      category: true,
      equipmentCategory: { select: { name: true } },
    },
  })

  const scored = allTypes
    .reduce<Array<{ type: (typeof allTypes)[number]; score: number }>>((matches, type) => {
      const searchable = `${type.name} ${type.category} ${type.equipmentCategory?.name || ''}`
      const searchableCompact = compact(searchable)
      const typeTokens = new Set(tokenize(searchable))
      let score = 0

      const typeNameCompact = compact(type.name)
      for (const phrase of phraseCompacts) {
        // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- These are substring checks on normalized strings, not repeated array membership checks.
        if (searchableCompact.indexOf(phrase) >= 0 || phrase.indexOf(typeNameCompact) >= 0) score += 20
      }
      for (const token of phraseTokens) {
        if (typeTokens.has(token)) score += 2
      }
      if (score >= 2) {
        matches.push({ type, score })
      }
      return matches
    }, [])
    .sort((left, right) => right.score - left.score || left.type.name.localeCompare(right.type.name))

  if (scored.length === 0 && explicitModels?.length) {
    const explicitCompacts = new Set(explicitModels.flatMap((model) => {
      const value = compact(model)
      return value ? [value] : []
    }))
    const exactMatches = allTypes.filter((type) => explicitCompacts.has(compact(type.name)))
    if (exactMatches.length) return exactMatches
  }

  const bestScore = scored[0]?.score || 0
  const bestMatches = scored.filter((entry) => entry.score === bestScore).slice(0, 12)

  return bestMatches.map((entry) => entry.type)
}

async function resolveEmployee(query: string, employeeId?: string) {
  if (employeeId) {
    return prisma.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, name: true, jobTitle: true, office: { select: { id: true, name: true } }, endDate: true },
    })
  }

  const ignoredEmployeeTokens = new Set(['employee', 'activity', 'active', 'assigned', 'last', 'week', 'month'])
  const tokens = tokenize(query).filter((token) => !COMMON_QUESTION_TOKENS.has(token) && !ignoredEmployeeTokens.has(token))
  const tokenSet = new Set(tokens)
  const candidates = await prisma.employee.findMany({
    where: tokens.length
      ? { OR: tokens.slice(0, 4).map((token) => ({ name: { contains: token, mode: 'insensitive' as const } })) }
      : { name: { contains: query.slice(0, 40), mode: 'insensitive' as const } },
    select: { id: true, name: true, jobTitle: true, office: { select: { id: true, name: true } }, endDate: true },
    orderBy: { name: 'asc' },
    take: 5,
  })
  const normalizedQuery = query.toLowerCase()
  return candidates
    .map((candidate) => {
      const candidateName = candidate.name.toLowerCase()
      const candidateTokens = tokenize(candidate.name)
      const score = (compact(query) === compact(candidate.name) ? 100 : 0)
        + (normalizedQuery.includes(candidateName) ? 50 : 0)
        + candidateTokens.filter((token) => tokenSet.has(token)).length
      return { candidate, score }
    })
    .sort((left, right) => right.score - left.score || left.candidate.name.localeCompare(right.candidate.name))[0]?.candidate || null
}

async function resolveUser(query: string, userId?: string) {
  if (userId) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, username: true, role: { select: { name: true } } },
    })
  }

  const ignoredUserTokens = new Set(['user', 'member', 'team', 'activity', 'active', 'last', 'week', 'month'])
  const tokens = tokenize(query).filter((token) => !COMMON_QUESTION_TOKENS.has(token) && !ignoredUserTokens.has(token))
  const tokenSet = new Set(tokens)
  const candidates = await prisma.user.findMany({
    where: tokens.length
      ? {
          OR: tokens.slice(0, 4).flatMap((token) => [
            { name: { contains: token, mode: 'insensitive' as const } },
            { username: { contains: token, mode: 'insensitive' as const } },
          ]),
        }
      : { name: { contains: query.slice(0, 40), mode: 'insensitive' as const } },
    select: { id: true, name: true, username: true, role: { select: { name: true } } },
    orderBy: { name: 'asc' },
    take: 5,
  })
  const normalizedQuery = query.toLowerCase()
  return candidates
    .map((candidate) => {
      const displayName = candidate.name || candidate.username
      const candidateName = displayName.toLowerCase()
      const candidateTokens = tokenize(displayName)
      const score = (compact(query) === compact(displayName) ? 100 : 0)
        + (normalizedQuery.includes(candidateName) ? 50 : 0)
        + candidateTokens.filter((token) => tokenSet.has(token)).length
      return { candidate, score }
    })
    .sort((left, right) => right.score - left.score || (left.candidate.name || left.candidate.username).localeCompare(right.candidate.name || right.candidate.username))[0]?.candidate || null
}

async function findEquipmentByQuery(args: Record<string, unknown>, question: string) {
  const id = normalizeString(args.id)
  if (id) return prisma.equipment.findUnique({ where: { id }, include: equipmentDetailInclude })

  const assetTag = normalizeString(args.assetTag)
  const serialNumber = normalizeString(args.serialNumber)
  const imei = normalizeString(args.imei)
  const query = getQuestionQuery(args, question)
  const queryCompact = compact(query)

  const allIdentifiers = Array.from(new Set([assetTag, serialNumber, imei, ...extractIdentifierCandidates(query)].filter(Boolean)))
  const identifierWhere = allIdentifiers.length
    ? allIdentifiers.map((value) => ({
        OR: [
          { assetTag: { equals: value, mode: 'insensitive' as const } },
          { assetTag: { contains: value, mode: 'insensitive' as const } },
          { serialNumber: { equals: value, mode: 'insensitive' as const } },
          { serialNumber: { contains: value, mode: 'insensitive' as const } },
          { imei: { equals: value, mode: 'insensitive' as const } },
          { imei: { contains: value, mode: 'insensitive' as const } },
        ],
      }))
    : []

  const equipment = await prisma.equipment.findMany({
    where: {
      OR: [
        ...identifierWhere,
        { assetTag: { contains: query, mode: 'insensitive' as const } },
        { serialNumber: { contains: query, mode: 'insensitive' as const } },
        { imei: { contains: query, mode: 'insensitive' as const } },
      ],
    },
    include: equipmentDetailInclude,
    take: 10,
  })

  return equipment.find((item) => {
    return [item.id, item.assetTag, item.serialNumber, item.imei].some((value) => {
      const compactValue = compact(value)
      // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- This is a substring check against one compact identifier string.
      return compactValue.length > 4 && queryCompact.indexOf(compactValue) >= 0
    })
  }) || equipment[0] || null
}

const equipmentDetailInclude = {
  equipmentType: { include: { equipmentCategory: true } },
  office: true,
  assignments: {
    include: { employee: { select: { id: true, name: true, jobTitle: true, office: { select: { name: true } } } } },
    orderBy: { assignedDate: 'desc' as const },
    take: 1,
  },
  officeAssignment: { include: { office: true } },
}

function serializeEquipment(item: any) {
  const assignment = item.assignments?.[0]
  return {
    id: item.id,
    href: equipmentHref(item),
    assetTag: item.assetTag,
    serialNumber: item.serialNumber,
    imei: item.imei,
    model: item.equipmentType?.name,
    category: item.equipmentType?.equipmentCategory?.name || item.equipmentType?.category,
    status: item.status,
    lifecycleStage: item.lifecycleStage,
    office: item.office?.name,
    specs: {
      cpu: item.customCpu || item.cpu || null,
      ram: item.customRam || item.ram || null,
      storage: item.customStorage || item.storage || null,
      gpu: item.customGpu || item.gpu || null,
    },
    assignedEmployee: assignment?.employee
      ? {
          id: assignment.employee.id,
          name: assignment.employee.name,
          jobTitle: assignment.employee.jobTitle,
          office: assignment.employee.office?.name,
          assignedDate: assignment.assignedDate?.toISOString?.() || null,
        }
      : null,
    assignedOffice: item.officeAssignment?.office?.name || null,
  }
}

async function executeResolvePerson(args: Record<string, unknown>, question: string): Promise<StockyToolResult> {
  const query = getQuestionQuery(args, question)
  const tokens = tokenize(query).slice(0, 5)
  const fallbackQuery = query.slice(0, 60)
  const includeUsers = args.includeUsers !== false
  const includeEmployees = args.includeEmployees !== false
  const [users, employees] = await Promise.all([
    includeUsers
      ? prisma.user.findMany({
          where: tokens.length
            ? {
                OR: tokens.flatMap((token) => [
                  { name: { contains: token, mode: 'insensitive' as const } },
                  { username: { contains: token, mode: 'insensitive' as const } },
                ]),
              }
            : {
                OR: [
                  { name: { contains: fallbackQuery, mode: 'insensitive' as const } },
                  { username: { contains: fallbackQuery, mode: 'insensitive' as const } },
                ],
              },
          select: { id: true, name: true, username: true, role: { select: { name: true } } },
          take: 5,
        })
      : Promise.resolve([]),
    includeEmployees
      ? prisma.employee.findMany({
          where: tokens.length
            ? { OR: tokens.map((token) => ({ name: { contains: token, mode: 'insensitive' as const } })) }
            : { name: { contains: fallbackQuery, mode: 'insensitive' as const } },
          select: { id: true, name: true, jobTitle: true, office: { select: { name: true } }, endDate: true },
          take: 5,
        })
      : Promise.resolve([]),
  ])

  const references = [
    ...employees.map((employee) => ({ label: `Employee: ${employee.name}`, href: employeeHref(employee.id) })),
    { label: 'Audit log', href: '/audit' },
  ]

  return {
    tool: 'resolve_person',
    args,
    data: {
      users,
      employees: employees.map((employee) => ({ ...employee, href: employeeHref(employee.id) })),
      ambiguous: users.length + employees.length > 1,
    },
    references,
    state: {
      userId: users[0]?.id,
      userName: users[0]?.name || users[0]?.username,
      employeeId: employees[0]?.id,
      employeeName: employees[0]?.name,
    },
  }
}

async function executeResolveEntity(args: Record<string, unknown>, question: string, permissions: UserPermissions): Promise<StockyToolResult> {
  const query = getQuestionQuery(args, question)
  const identifierCandidates = extractIdentifierCandidates(query)
  const [allowedCategoryIds, allowedNetworkingOfficeIds] = await Promise.all([
    getLicenseCategoryScope(permissions),
    getNetworkingOfficeScope(permissions),
  ])
  const [equipment, licenses, offices, networking, components, accessories, consumables] = await Promise.all([
    prisma.equipment.findMany({
      where: {
        OR: [
          { assetTag: { contains: query, mode: 'insensitive' as const } },
          { serialNumber: { contains: query, mode: 'insensitive' as const } },
          { imei: { contains: query, mode: 'insensitive' as const } },
          ...identifierCandidates.flatMap((value) => [
            { assetTag: { contains: value, mode: 'insensitive' as const } },
            { serialNumber: { contains: value, mode: 'insensitive' as const } },
            { imei: { contains: value, mode: 'insensitive' as const } },
          ]),
          { equipmentType: { name: { contains: query, mode: 'insensitive' as const } } },
        ],
      },
      select: { id: true, assetTag: true, serialNumber: true, imei: true, equipmentType: { select: { name: true } }, status: true },
      take: 5,
    }),
    prisma.license.findMany({
      where: {
        categoryId: { in: allowedCategoryIds },
        OR: [{ name: { contains: query, mode: 'insensitive' as const } }, { product: { name: { contains: query, mode: 'insensitive' as const } } }],
      },
      select: { id: true, name: true, status: true, product: { select: { name: true } } },
      take: 5,
    }),
    prisma.office.findMany({ where: { name: { contains: query, mode: 'insensitive' as const } }, select: { id: true, name: true }, take: 5 }),
    prisma.networkingEquipment.findMany({
      where: { officeId: { in: allowedNetworkingOfficeIds }, name: { contains: query, mode: 'insensitive' as const } },
      select: { id: true, name: true, status: true },
      take: 5,
    }),
    prisma.inventoryComponent.findMany({ where: { officeId: officeScopeWhere(permissions), OR: [{ name: { contains: query, mode: 'insensitive' as const } }, { assetTag: { contains: query, mode: 'insensitive' as const } }, { serialNumber: { contains: query, mode: 'insensitive' as const } }, ...identifierCandidates.flatMap((value) => [{ assetTag: { contains: value, mode: 'insensitive' as const } }, { serialNumber: { contains: value, mode: 'insensitive' as const } }])] }, select: { id: true, name: true, assetTag: true, serialNumber: true, status: true }, take: 5 }),
    prisma.inventoryAccessory.findMany({ where: { officeId: officeScopeWhere(permissions), OR: [{ name: { contains: query, mode: 'insensitive' as const } }, { assetTag: { contains: query, mode: 'insensitive' as const } }, { serialNumber: { contains: query, mode: 'insensitive' as const } }, ...identifierCandidates.flatMap((value) => [{ assetTag: { contains: value, mode: 'insensitive' as const } }, { serialNumber: { contains: value, mode: 'insensitive' as const } }])] }, select: { id: true, name: true, assetTag: true, serialNumber: true, status: true }, take: 5 }),
    prisma.inventoryConsumable.findMany({ where: { officeId: officeScopeWhere(permissions), OR: [{ name: { contains: query, mode: 'insensitive' as const } }, { assetTag: { contains: query, mode: 'insensitive' as const } }, ...identifierCandidates.map((value) => ({ assetTag: { contains: value, mode: 'insensitive' as const } }))] }, select: { id: true, name: true, assetTag: true, quantity: true }, take: 5 }),
  ])

  const references: StockIMSReference[] = [
    ...equipment.map((item) => ({ label: item.equipmentType.name, href: equipmentHref(item), entity: 'Equipment', entityId: item.id })),
    ...equipment.map((item) => ({ label: `Equipment: ${item.assetTag || item.serialNumber || item.equipmentType.name}`, href: equipmentHref(item) })),
    ...licenses.map((item) => ({ label: `License: ${item.product?.name || item.name}`, href: licenseHref(item.id) })),
    ...components.map((item) => ({ label: `Component: ${item.name}`, href: componentHref(item), entity: 'Component', entityId: item.id })),
    ...accessories.map((item) => ({ label: `Accessory: ${item.name}`, href: accessoryHref(item), entity: 'Accessory', entityId: item.id })),
    ...consumables.map((item) => ({ label: `Consumable: ${item.name}`, href: consumableHref(item), entity: 'Consumable', entityId: item.id })),
    { label: 'Equipment inventory', href: '/inventory/equipment' },
  ]

  return {
    tool: 'resolve_entity',
    args,
    data: {
      equipment: equipment.map((item) => ({ ...item, href: equipmentHref(item) })),
      licenses: licenses.map((item) => ({ ...item, href: licenseHref(item.id) })),
      offices,
      networking,
      components: components.map((item) => ({ ...item, href: componentHref(item) })),
      accessories: accessories.map((item) => ({ ...item, href: accessoryHref(item) })),
      consumables: consumables.map((item) => ({ ...item, href: consumableHref(item) })),
    },
    references,
  }
}

export function isCasualStockyMessage(question: string) {
  const normalized = question.trim().toLocaleLowerCase().replace(/[!?.,]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!normalized) return false
  return /^(?:(?:hi|hello|hey|good morning|good afternoon|good evening)(?: stocky)?(?: how are you| how is it going| what s up)?|(?:stocky )?how are you|thanks|thank you|cheers|goodbye|bye)$/.test(normalized)
}

async function executeEquipmentCount(args: Record<string, unknown>, question: string, permissions: UserPermissions, previous?: StockyConversationState): Promise<StockyToolResult> {
  const query = getQuestionQuery(args, question)
  const resetModelScope = resetsEquipmentModelScope(question)
  const models = resetModelScope ? [] : normalizeStringArray(args.models)
  const previousModels = resetModelScope ? undefined : previous?.equipmentModels
  const resolvedTypes = await resolveEquipmentTypes(models.length ? models.join(' ') : query, models.length ? undefined : previousModels)
  const status = detectEquipmentStatus(question, previous) || normalizeStatus(args.status)
  const officeFilter = await resolveStockyOfficeFilter({ args, question, permissions, previous })
  const where: any = {}
  if (officeFilter.where) where.officeId = officeFilter.where
  if (resolvedTypes.length > 0) where.equipmentTypeId = { in: resolvedTypes.map((type) => type.id) }

  // The Equipment page uses effective statuses: an assigned asset held by an
  // offboarded employee is Needs Retrieval, and office-assigned equipment is
  // Office Equipment. Fetch the small status/relationship projection once so
  // Stocky and the page use the same rules instead of grouping raw statuses.
  const candidateRows = await prisma.equipment.findMany({
    where,
    select: {
      status: true,
      equipmentTypeId: true,
      officeId: true,
      officeAssignment: { select: { id: true } },
      assignments: { select: { employee: { select: { endDate: true } } } },
    },
  })
  const candidateStatistics = summarizeEquipmentRows(candidateRows)
  const statusRows = status
    ? candidateStatistics.effectiveRows.filter((row) => row.effectiveStatus === status)
    : candidateRows
  const statistics = status ? summarizeEquipmentRows(statusRows) : candidateStatistics
  const byType = new Map<string, { status: string; count: number }>()
  const byOffice = new Map<string, number>()
  for (const row of statistics.effectiveRows) {
    const effectiveStatus = row.effectiveStatus
    const typeKey = `${row.equipmentTypeId}\u0000${row.status || 'UNKNOWN'}\u0000${effectiveStatus}`
    const typeEntry = byType.get(typeKey) || { status: row.status || 'UNKNOWN', count: 0 }
    typeEntry.count += 1
    byType.set(typeKey, typeEntry)
    byOffice.set(row.officeId, (byOffice.get(row.officeId) || 0) + 1)
  }
  const [typeRows, officeRows] = await Promise.all([
    prisma.equipmentType.findMany({ where: { id: { in: Array.from(new Set(statusRows.map((row) => row.equipmentTypeId))) } }, select: { id: true, name: true, category: true } }),
    prisma.office.findMany({ where: { id: { in: Array.from(byOffice.keys()) } }, select: { id: true, name: true } }),
  ])
  const typeNames = new Map(typeRows.map((type) => [type.id, type]))
  const officeNames = new Map(officeRows.map((office) => [office.id, office.name]))

  return {
    tool: 'equipment_count',
    args,
    data: {
      total: statistics.summary.total,
      filters: { models: resolvedTypes.map((type) => type.name), status: status || null, ...officeFilterData(officeFilter) },
      summary: statistics.summary,
      byStatus: statistics.rawByStatus,
      effectiveByStatus: statistics.effectiveByStatus,
      byModel: Array.from(byType.entries()).map(([key, row]) => {
        const [equipmentTypeId, rawStatus, effectiveStatus] = key.split('\u0000')
        return {
          model: typeNames.get(equipmentTypeId)?.name || equipmentTypeId,
          category: typeNames.get(equipmentTypeId)?.category,
          status: rawStatus,
          effectiveStatus,
          count: row.count,
        }
      }),
      byOffice: Array.from(byOffice.entries()).map(([officeId, count]) => ({ office: officeNames.get(officeId) || officeId, count })),
      partialMatch: resolvedTypes.length === 0,
    },
    references: [{ label: 'Equipment inventory', href: '/inventory/equipment' }],
    state: {
      topic: 'equipment',
      equipmentModels: resolvedTypes.map((type) => type.name),
      equipmentTypeIds: resolvedTypes.map((type) => type.id),
      equipmentStatus: status,
      officeIds: officeFilter.officeIds,
      officeNames: officeFilter.officeNames,
    },
  }
}

async function executeEquipmentSearch(args: Record<string, unknown>, question: string, permissions: UserPermissions, previous?: StockyConversationState): Promise<StockyToolResult> {
  const query = getQuestionQuery(args, question)
  const officeFilter = await resolveStockyOfficeFilter({ args, question, permissions, previous })
  const terms = removeResolvedOfficeTerms(getDomainTerms(args, question, ['equipment', 'asset', 'assets', 'stock', 'available', 'office', 'offices']), officeFilter)
  const status = detectEquipmentStatus(question, previous) || normalizeStatus(args.status)
  const previousModels = resetsEquipmentModelScope(question) ? undefined : previous?.equipmentModels
  const models = resetsEquipmentModelScope(question) ? [] : normalizeStringArray(args.models)
  const resolvedTypes = await resolveEquipmentTypes(models.length ? models.join(' ') : query, models.length ? undefined : previousModels)
  const identifierCandidates = extractIdentifierCandidates(query)
  const orFilters: any[] = [
      ...identifierCandidates.flatMap((value) => [
        { assetTag: { contains: value, mode: 'insensitive' as const } },
        { serialNumber: { contains: value, mode: 'insensitive' as const } },
        { imei: { contains: value, mode: 'insensitive' as const } },
      ]),
      ...terms.flatMap((term) => [
        { assetTag: { contains: term, mode: 'insensitive' as const } },
        { serialNumber: { contains: term, mode: 'insensitive' as const } },
        { imei: { contains: term, mode: 'insensitive' as const } },
      ]),
      ...(resolvedTypes.length ? [{ equipmentTypeId: { in: resolvedTypes.map((type) => type.id) } }] : []),
  ]
  const where: any = {}
  if (orFilters.length) where.OR = orFilters
  if (officeFilter.where) where.officeId = officeFilter.where
  if (status) where.status = status
  const [total, byStatus, rows] = await Promise.all([
    prisma.equipment.count({ where }),
    prisma.equipment.groupBy({ by: ['status'], where, _count: { _all: true } }),
    prisma.equipment.findMany({ where, include: equipmentDetailInclude, take: clampLimit(args.limit), orderBy: { assetTag: 'asc' } }),
  ])
  return {
    tool: 'equipment_search',
    args,
    data: {
      total,
      returned: rows.length,
      hasMore: rows.length < total,
      filters: { models: resolvedTypes.map((type) => type.name), status: status || null, ...officeFilterData(officeFilter) },
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      equipment: rows.map(serializeEquipment),
    },
    references: rows.flatMap((item) => [
      { label: item.equipmentType.name, href: `/inventory/equipment?search=${encodeURIComponent(item.equipmentType.name)}`, entity: 'EquipmentType', entityId: item.equipmentType.id },
      ...(item.assetTag || item.serialNumber ? [{ label: item.assetTag || item.serialNumber || item.equipmentType.name, href: equipmentHref(item), entity: 'Equipment', entityId: item.id }] : []),
    ]),
    state: {
      topic: 'equipment',
      equipmentModels: resolvedTypes.map((type) => type.name),
      equipmentTypeIds: resolvedTypes.map((type) => type.id),
      equipmentStatus: status,
      officeIds: officeFilter.officeIds,
      officeNames: officeFilter.officeNames,
    },
  }
}

async function executeEquipmentDetail(args: Record<string, unknown>, question: string): Promise<StockyToolResult> {
  const item = await findEquipmentByQuery(args, question)
  return {
    tool: 'equipment_detail',
    args,
    data: item ? serializeEquipment(item) : { found: false },
    references: item ? [
      { label: `Equipment history: ${item.assetTag || item.serialNumber || item.equipmentType.name}`, href: `/inventory/equipment/${encodeURIComponent(item.id)}/history` },
      { label: `Open equipment: ${item.assetTag || item.serialNumber || item.equipmentType.name}`, href: equipmentHref(item) },
      item.assignments?.[0]?.employee ? { label: `Employee: ${item.assignments[0].employee.name}`, href: employeeHref(item.assignments[0].employee.id) } : undefined,
    ].filter(Boolean) as StockIMSReference[] : [{ label: 'Equipment inventory', href: '/inventory/equipment' }],
    state: item ? { topic: 'equipment', equipmentModels: [item.equipmentType.name], equipmentTypeIds: [item.equipmentTypeId], equipmentStatus: item.status } : undefined,
  }
}

async function executeEquipmentHistory(args: Record<string, unknown>, question: string): Promise<StockyToolResult> {
  const item = await findEquipmentByQuery(args, question)
  if (!item) {
    return { tool: 'equipment_history', args, data: { found: false }, references: [{ label: 'Equipment history', href: '/reports/equipment-history' }] }
  }
  const range = parseDateRange(args, question)
  const [statusHistory, assignments, transfers, notes] = await Promise.all([
    prisma.equipmentStatusHistory.findMany({
      where: { equipmentId: item.id, changedAt: { gte: new Date(range.from), lte: new Date(range.to) } },
      select: { fromStatus: true, toStatus: true, reason: true, changedAt: true, user: { select: { name: true, username: true } } },
      orderBy: { changedAt: 'desc' },
      take: clampLimit(args.limit),
    }),
    prisma.equipmentAssignment.findMany({
      where: { equipmentId: item.id, assignedDate: { gte: new Date(range.from), lte: new Date(range.to) } },
      select: { assignedDate: true, employee: { select: { id: true, name: true } }, requestTicket: true, purchaseTicket: true },
      orderBy: { assignedDate: 'desc' },
      take: 10,
    }),
    prisma.equipmentTransfer.findMany({
      where: { equipmentId: item.id, transferDate: { gte: new Date(range.from), lte: new Date(range.to) } },
      select: { transferDate: true, fromEmployee: { select: { id: true, name: true } }, toEmployee: { select: { id: true, name: true } }, notes: true },
      orderBy: { transferDate: 'desc' },
      take: 10,
    }),
    prisma.equipmentNote.findMany({
      where: { equipmentId: item.id, createdAt: { gte: new Date(range.from), lte: new Date(range.to) } },
      select: { createdAt: true, note: true, user: { select: { name: true, username: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
  ])
  return {
    tool: 'equipment_history',
    args,
    data: {
      equipment: serializeEquipment(item),
      dateRange: range,
      counts: { statusChanges: statusHistory.length, assignments: assignments.length, transfers: transfers.length, notes: notes.length },
      statusHistory,
      assignments,
      transfers,
      notes,
    },
    references: [
      { label: `Equipment history: ${item.assetTag || item.serialNumber || item.equipmentType.name}`, href: `/inventory/equipment/${encodeURIComponent(item.id)}/history` },
      { label: `Open equipment: ${item.assetTag || item.serialNumber || item.equipmentType.name}`, href: equipmentHref(item) },
    ],
    state: { topic: 'equipment', equipmentModels: [item.equipmentType.name], equipmentStatus: item.status, dateRange: range },
  }
}

async function executeEmployeeProfile(args: Record<string, unknown>, question: string, permissions: UserPermissions): Promise<StockyToolResult> {
  if (!permissions.hasFullAccess && !permissions.permissions['employees.view']) return forbiddenResult('employee_profile', args)
  const employee = await resolveEmployee(getQuestionQuery(args, question), normalizeString(args.employeeId))
  const profile = employee ? await prisma.employee.findUnique({
    where: { id: employee.id, officeId: officeScopeWhere(permissions) },
    include: {
      office: true,
      equipmentAssignments: { include: { equipment: { include: { equipmentType: true, office: true } } }, orderBy: { assignedDate: 'desc' } },
      licenseAssignments: { include: { license: { include: { product: true, category: true } } }, orderBy: { assignedAt: 'desc' } },
      notes: { include: { user: { select: { name: true, username: true } } }, orderBy: { createdAt: 'desc' }, take: 10 },
      documents: { select: { id: true, fileName: true, documentType: true, fileSize: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 10 },
      _count: { select: { equipmentAssignments: true, licenseAssignments: true, notes: true, documents: true, transferHistoryFrom: true, transferHistoryTo: true } },
    },
  }) : null
  return {
    tool: 'employee_profile',
    args,
    data: profile ? {
      id: profile.id, name: profile.name, jobTitle: profile.jobTitle, department: profile.department, office: profile.office.name, entity: profile.entity,
      remoteWork: profile.remoteWork, lineManager: profile.lineManager, startDate: profile.startDate, endDate: profile.endDate,
      onboardingTicket: profile.requestTicket, offboardingTicket: profile.offboardingTicket, counts: profile._count,
      equipment: profile.equipmentAssignments.map((assignment) => ({ href: equipmentHref(assignment.equipment), assignedDate: assignment.assignedDate, purchaseTicket: assignment.purchaseTicket, requestTicket: assignment.requestTicket, assetTag: assignment.equipment.assetTag, equipment: assignment.equipment.equipmentType.name, category: assignment.equipment.equipmentType.category, serialNumber: assignment.equipment.serialNumber, imei: assignment.equipment.imei, status: assignment.equipment.status, office: assignment.equipment.office.name, specs: { cpu: assignment.equipment.customCpu || assignment.equipment.cpu, ram: assignment.equipment.customRam || assignment.equipment.ram, storage: assignment.equipment.customStorage || assignment.equipment.storage, gpu: assignment.equipment.customGpu || assignment.equipment.gpu } })),
      licenses: profile.licenseAssignments.map((assignment) => ({ href: licenseHref(assignment.license.id), assignedAt: assignment.assignedAt, requestTicket: assignment.requestTicket, product: assignment.license.product?.name || assignment.license.name, category: assignment.license.category.name, status: assignment.license.status, expirationDate: assignment.license.expirationDate })),
      notes: profile.notes.map((note) => ({ note: note.note, createdAt: note.createdAt, addedBy: note.user.name || note.user.username })),
      documents: profile.documents,
    } : { found: false },
    references: employee ? [
      { label: `Employee: ${employee.name}`, href: employeeHref(employee.id) },
      ...(profile?.equipmentAssignments || []).map((assignment) => ({ label: assignment.equipment.equipmentType.name, href: equipmentHref(assignment.equipment), entity: 'Equipment', entityId: assignment.equipment.id })),
      ...(profile?.licenseAssignments || []).map((assignment) => ({ label: assignment.license.product?.name || assignment.license.name, href: licenseHref(assignment.license.id), entity: 'License', entityId: assignment.license.id })),
    ] : [{ label: 'Employees', href: '/employees' }],
    state: employee ? { topic: 'employee', employeeId: employee.id, employeeName: employee.name } : undefined,
  }
}

async function executeEmployeeCount(args: Record<string, unknown>, question: string, permissions: UserPermissions): Promise<StockyToolResult> {
  if (!permissions.hasFullAccess && !permissions.permissions['employees.view']) return forbiddenResult('employee_count', args)
  const employeeLimit = args.limit === undefined && /\b(all|list|provide|show)\b/i.test(question)
    ? MAX_LIST_LIMIT
    : clampLimit(args.limit)
  const terms = getDomainTerms(args, question, ['employee', 'employees', 'people', 'staff', 'workforce', 'headcount', 'office', 'offices'])
  const office = normalizeString(args.office)
  const entity = normalizeString(args.entity)
  const jobTitle = normalizeString(args.jobTitle || args.title)
  const department = normalizeString(args.department)
  const lineManager = normalizeString(args.lineManager || args.manager)
  const explicitStatus = normalizeString(args.status).toLowerCase()
  const status = explicitStatus || (/\b(former|inactive|offboarded)\s+(employee|employees|people|staff)\b/i.test(question)
    ? 'former'
    : /\bactive\s+(employee|employees|people|staff)\b/i.test(question) ? 'active' : '')
  const explicitRemoteWork = normalizeString(args.remoteWork || args.remoteStatus)
  const remoteWork = explicitRemoteWork
    ? (/hybrid/i.test(explicitRemoteWork) ? 'Hybrid' : /^(no|not remote|onsite|on-site)$/i.test(explicitRemoteWork) ? 'No' : /^(yes|remote)$/i.test(explicitRemoteWork) ? 'Yes' : explicitRemoteWork)
    : /\bhybrid\b/i.test(question) ? 'Hybrid'
      : /\b(not remote|non-remote|onsite|on-site)\b/i.test(question) ? 'No'
        : /\bremote\b/i.test(question) ? 'Yes' : ''

  const exactDateRange = (value: string) => {
    const parsed = new Date(value)
    if (!value || Number.isNaN(parsed.getTime())) return undefined
    const start = new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()))
    const end = new Date(start)
    end.setUTCDate(end.getUTCDate() + 1)
    return { gte: start, lt: end }
  }
  const relativeDate = /\btoday\b/i.test(question)
    ? new Date()
    : /\byesterday\b/i.test(question)
      ? new Date(Date.now() - 24 * 60 * 60 * 1000)
      : null
  const startDate = normalizeString(args.startDate) || (relativeDate && /\b(start|started|joining|joined)\b/i.test(question) ? relativeDate.toISOString() : '')
  const endDate = normalizeString(args.endDate) || (relativeDate && /\b(end|ended|leaving|left|offboard)\b/i.test(question) ? relativeDate.toISOString() : '')
  const dateWindow = (field: 'startDate' | 'endDate') => {
    const exact = field === 'startDate' ? startDate : endDate
    if (exact) return exactDateRange(exact)
    const from = normalizeString(args[`${field}From`])
    const to = normalizeString(args[`${field}To`])
    const range: Record<string, Date> = {}
    if (from && !Number.isNaN(new Date(from).getTime())) range.gte = new Date(from)
    if (to && !Number.isNaN(new Date(to).getTime())) {
      const upper = new Date(to)
      upper.setUTCDate(upper.getUTCDate() + 1)
      range.lt = upper
    }
    return Object.keys(range).length ? range : undefined
  }

  const where: any = {}
  const scopedOffices = officeScopeWhere(permissions)
  if (scopedOffices) where.officeId = scopedOffices
  if (office) where.office = { name: { contains: office, mode: 'insensitive' as const } }
  if (entity) where.entity = { contains: entity, mode: 'insensitive' as const }
  if (jobTitle) where.jobTitle = { contains: jobTitle, mode: 'insensitive' as const }
  if (department) where.department = { contains: department, mode: 'insensitive' as const }
  if (lineManager) where.lineManager = { contains: lineManager, mode: 'insensitive' as const }
  if (remoteWork) where.remoteWork = { equals: remoteWork, mode: 'insensitive' as const }
  if (status === 'active') where.endDate = null
  if (status === 'former' || status === 'inactive' || status === 'offboarded') where.endDate = { not: null }
  const startDateWhere = dateWindow('startDate')
  const endDateWhere = dateWindow('endDate')
  if (startDateWhere) where.startDate = startDateWhere
  if (endDateWhere) where.endDate = endDateWhere
  const hasStructuredFilter = Boolean(office || entity || jobTitle || department || lineManager || remoteWork || startDateWhere || endDateWhere || status)
  if (!hasStructuredFilter && terms.length) {
    where.AND = terms.map((term) => ({
      OR: [
        { name: { contains: term, mode: 'insensitive' as const } },
        { jobTitle: { contains: term, mode: 'insensitive' as const } },
        { department: { contains: term, mode: 'insensitive' as const } },
        { entity: { contains: term, mode: 'insensitive' as const } },
        { lineManager: { contains: term, mode: 'insensitive' as const } },
        { office: { name: { contains: term, mode: 'insensitive' as const } } },
      ],
    }))
  }

  const [total, active, former, rows, officeGroups] = await Promise.all([
    prisma.employee.count({ where }),
    prisma.employee.count({ where: { AND: [where, { endDate: null }] } }),
    prisma.employee.count({ where: { AND: [where, { endDate: { not: null } }] } }),
    prisma.employee.findMany({
      where,
      include: { office: { select: { name: true } } },
      orderBy: { name: 'asc' },
      take: employeeLimit,
    }),
    prisma.employee.groupBy({ by: ['officeId'], where, _count: { _all: true } }),
  ])
  const officeNames = await prisma.office.findMany({
    where: { id: { in: officeGroups.map((group) => group.officeId) } },
    select: { id: true, name: true },
  })
  const officeNameById = new Map(officeNames.map((item) => [item.id, item.name]))
  return {
    tool: 'employee_count',
    args,
    data: {
      filters: { office: office || null, entity: entity || null, jobTitle: jobTitle || null, department: department || null, lineManager: lineManager || null, remoteWork: remoteWork || null, status: status || null, startDate: startDate || null, endDate: endDate || null },
      total,
      active,
      former,
      returned: rows.length,
      employees: rows.map((employee) => ({ id: employee.id, href: employeeHref(employee.id), name: employee.name, jobTitle: employee.jobTitle, department: employee.department, office: employee.office.name, entity: employee.entity, remoteWork: employee.remoteWork, lineManager: employee.lineManager, startDate: employee.startDate, endDate: employee.endDate })),
      byOffice: officeGroups.map((group) => ({ office: officeNameById.get(group.officeId) || group.officeId, count: group._count._all })),
    },
    references: [{ label: 'Employees', href: '/employees' }, ...rows.map((employee) => ({ label: employee.name, href: employeeHref(employee.id), entity: 'Employee', entityId: employee.id }))],
    state: { topic: 'employees' },
  }
}

async function executeEmployeeAssignments(args: Record<string, unknown>, question: string, permissions: UserPermissions): Promise<StockyToolResult> {
  if (!permissions.hasFullAccess && !permissions.permissions['employees.view']) return forbiddenResult('employee_assignments', args)
  const employee = await resolveEmployee(getQuestionQuery(args, question), normalizeString(args.employeeId))
  if (!employee) return { tool: 'employee_assignments', args, data: { found: false }, references: [{ label: 'Employees', href: '/employees' }] }
  const detail = await prisma.employee.findUnique({
    where: { id: employee.id, officeId: officeScopeWhere(permissions) },
    select: {
      id: true,
      name: true,
      jobTitle: true,
      office: { select: { name: true } },
      equipmentAssignments: { include: { equipment: { include: { equipmentType: true, office: true } } }, orderBy: { assignedDate: 'desc' }, take: 25 },
      licenseAssignments: { include: { license: { include: { product: true, category: true } } }, orderBy: { assignedAt: 'desc' }, take: 25 },
      accessoryAssignments: { where: { returnedAt: null }, include: { accessory: true }, take: 25 },
    },
  })
  return {
    tool: 'employee_assignments',
    args,
    data: detail ? {
      employee: { id: detail.id, name: detail.name, jobTitle: detail.jobTitle, office: detail.office.name },
      equipment: detail.equipmentAssignments.map((assignment) => ({
        href: equipmentHref(assignment.equipment),
        model: assignment.equipment.equipmentType.name,
        assetTag: assignment.equipment.assetTag,
        serialNumber: assignment.equipment.serialNumber,
        status: assignment.equipment.status,
        office: assignment.equipment.office.name,
        assignedDate: assignment.assignedDate,
      })),
      licenses: detail.licenseAssignments.map((assignment) => ({
        href: licenseHref(assignment.license.id),
        product: assignment.license.product?.name || assignment.license.name,
        category: assignment.license.category.name,
        status: assignment.license.status,
        assignedAt: assignment.assignedAt,
      })),
      accessories: detail.accessoryAssignments.map((assignment) => ({
        href: accessoryHref(assignment.accessory),
        name: assignment.accessory.name,
        status: assignment.accessory.status,
        assignedAt: assignment.assignedAt,
      })),
    } : { found: false },
    references: [
      { label: `Employee: ${employee.name}`, href: employeeHref(employee.id) },
      ...(detail?.equipmentAssignments || []).map((assignment) => ({ label: assignment.equipment.equipmentType.name, href: equipmentHref(assignment.equipment), entity: 'Equipment', entityId: assignment.equipment.id })),
      ...(detail?.licenseAssignments || []).map((assignment) => ({ label: assignment.license.product?.name || assignment.license.name, href: licenseHref(assignment.license.id), entity: 'License', entityId: assignment.license.id })),
      ...(detail?.accessoryAssignments || []).map((assignment) => ({ label: assignment.accessory.name, href: accessoryHref(assignment.accessory), entity: 'Accessory', entityId: assignment.accessory.id })),
    ],
    state: { topic: 'employee', employeeId: employee.id, employeeName: employee.name },
  }
}

async function executeUserActivitySummary(args: Record<string, unknown>, question: string, previous?: StockyConversationState): Promise<StockyToolResult> {
  const user = await resolveUser(getQuestionQuery(args, question), normalizeString(args.userId) || previous?.userId)
  const range = parseDateRange(args, question, previous)
  if (!user) return { tool: 'user_activity_summary', args, data: { found: false, dateRange: range }, references: [{ label: 'Audit log', href: '/audit' }] }
  const where = { userId: user.id, createdAt: { gte: new Date(range.from), lte: new Date(range.to) } }
  const [total, byAction, byEntity, notable] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ['action'], where, _count: { _all: true } }),
    prisma.auditLog.groupBy({ by: ['entity'], where, _count: { _all: true } }),
    prisma.auditLog.findMany({
      where,
      select: { action: true, entity: true, entityId: true, details: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 8,
    }),
  ])
  return {
    tool: 'user_activity_summary',
    args,
    data: {
      user: { id: user.id, name: user.name || user.username, username: user.username, role: user.role?.name },
      dateRange: range,
      totalActions: total,
      byAction: byAction.map((row) => ({ action: row.action, count: row._count._all })),
      byEntity: byEntity.map((row) => ({ entity: row.entity, count: row._count._all })),
      notableEvents: notable.map((log) => ({ action: log.action, entity: log.entity, entityId: log.entityId, createdAt: log.createdAt, details: safeDetails(log.details) })),
      privacyNote: 'This is a factual summary of recorded StockIMS inventory activity only, not a productivity or performance judgment.',
    },
    references: [{ label: 'Audit log', href: `/audit?userId=${encodeURIComponent(user.id)}` }],
    state: { topic: 'user_activity', userId: user.id, userName: user.name || user.username, dateRange: range },
  }
}

async function executeEmployeeActivitySummary(args: Record<string, unknown>, question: string, previous?: StockyConversationState): Promise<StockyToolResult> {
  const employee = await resolveEmployee(getQuestionQuery(args, question), normalizeString(args.employeeId) || previous?.employeeId)
  const range = parseDateRange(args, question, previous)
  if (!employee) return { tool: 'employee_activity_summary', args, data: { found: false, dateRange: range }, references: [{ label: 'Employees', href: '/employees' }] }
  const [assignments, transfersFrom, transfersTo, licenses, auditLogs] = await Promise.all([
    prisma.equipmentAssignment.count({ where: { employeeId: employee.id, assignedDate: { gte: new Date(range.from), lte: new Date(range.to) } } }),
    prisma.equipmentTransfer.count({ where: { fromEmployeeId: employee.id, transferDate: { gte: new Date(range.from), lte: new Date(range.to) } } }),
    prisma.equipmentTransfer.count({ where: { toEmployeeId: employee.id, transferDate: { gte: new Date(range.from), lte: new Date(range.to) } } }),
    prisma.licenseAssignment.count({ where: { employeeId: employee.id, assignedAt: { gte: new Date(range.from), lte: new Date(range.to) } } }),
    prisma.auditLog.findMany({
      where: {
        createdAt: { gte: new Date(range.from), lte: new Date(range.to) },
        OR: [
          { entityId: employee.id },
          { details: { contains: employee.id } },
          { details: { contains: employee.name } },
        ],
      },
      select: { action: true, entity: true, createdAt: true, details: true },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
  ])
  return {
    tool: 'employee_activity_summary',
    args,
    data: {
      employee: { id: employee.id, name: employee.name, jobTitle: employee.jobTitle, office: employee.office.name },
      dateRange: range,
      counts: { equipmentAssignments: assignments, transfersFrom, transfersTo, licenseAssignments: licenses, auditMatches: auditLogs.length },
      notableEvents: auditLogs.map((log) => ({ action: log.action, entity: log.entity, createdAt: log.createdAt, details: safeDetails(log.details) })),
      privacyNote: 'This is inventory activity involving the employee, not an HR or productivity judgment.',
    },
    references: [{ label: `Employee: ${employee.name}`, href: employeeHref(employee.id) }],
    state: { topic: 'employee_activity', employeeId: employee.id, employeeName: employee.name, dateRange: range },
  }
}

function safeDetails(details: string | null) {
  if (!details) return null
  try {
    const parsed = JSON.parse(details)
    return Object.fromEntries(Object.entries(parsed).slice(0, 8))
  } catch {
    return details.slice(0, 300)
  }
}

async function executeTeamActivitySummary(args: Record<string, unknown>, question: string, previous?: StockyConversationState): Promise<StockyToolResult> {
  const range = parseDateRange(args, question, previous)
  const where = { createdAt: { gte: new Date(range.from), lte: new Date(range.to) } }
  const [total, byUserRaw] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ['userId'], where, _count: { _all: true } }),
  ])
  const byUser = byUserRaw
    .sort((left, right) => right._count._all - left._count._all)
    .slice(0, 10)
  const users = await prisma.user.findMany({
    where: { id: { in: byUser.map((row) => row.userId).filter((userId): userId is string => Boolean(userId)) } },
    select: { id: true, name: true, username: true },
  })
  const userMap = new Map(users.map((user) => [user.id, user]))
  return {
    tool: 'team_activity_summary',
    args,
    data: {
      dateRange: range,
      totalActions: total,
      byUser: byUser.map((row) => {
        const user = row.userId ? userMap.get(row.userId) : null
        return { userId: row.userId, name: row.userId === null ? 'System' : user?.name || user?.username || 'Unknown user', count: row._count._all }
      }),
    },
    references: [{ label: 'Audit log', href: '/audit' }],
    state: { topic: 'team_activity', dateRange: range },
  }
}

async function executeLicenseCount(args: Record<string, unknown>, question: string, permissions: UserPermissions): Promise<StockyToolResult> {
  const terms = getDomainTerms(args, question, ['license', 'licenses', 'seat', 'seats', 'subscription', 'subscriptions'])
  const allowedCategoryIds = await getLicenseCategoryScope(permissions)
  const status = normalizeStatus(args.status)
  const where: any = { categoryId: { in: allowedCategoryIds } }
  if (status) where.status = status
  if (terms.length) where.OR = terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { product: { name: { contains: term, mode: 'insensitive' as const } } }, { category: { name: { contains: term, mode: 'insensitive' as const } } }])
  const now = new Date()
  const [total, byStatus, assigned, inStock, expired] = await Promise.all([
    prisma.license.count({ where }),
    prisma.license.groupBy({ by: ['status'], where, _count: { _all: true } }),
    prisma.licenseAssignment.count({ where: { license: where } }),
    prisma.license.count({
      where: {
        AND: [
          where,
          { assignedEmployees: { none: {} } },
          { status: { not: 'EXPIRED' } },
          { OR: [{ expirationDate: null }, { expirationDate: { gte: now } }] },
        ],
      },
    }),
    prisma.license.count({
      where: {
        AND: [where, { OR: [{ status: 'EXPIRED' }, { expirationDate: { lt: now } }] }],
      },
    }),
  ])
  return {
    tool: 'license_count',
    args,
    data: {
      total,
      summary: { total, inStock, assigned, expired },
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      categoryScoped: true,
    },
    references: [{ label: 'Licenses', href: '/inventory/licenses' }],
    state: { topic: 'licenses' },
  }
}

async function executeLicenseSearch(args: Record<string, unknown>, question: string, permissions: UserPermissions): Promise<StockyToolResult> {
  const terms = getDomainTerms(args, question, ['license', 'licenses', 'seat', 'seats', 'subscription', 'subscriptions'])
  const allowedCategoryIds = await getLicenseCategoryScope(permissions)
  const where: any = {
    categoryId: { in: allowedCategoryIds },
    ...(terms.length ? { OR: terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { product: { name: { contains: term, mode: 'insensitive' as const } } }, { category: { name: { contains: term, mode: 'insensitive' as const } } }]) } : {}),
  }
  const [total, rows] = await Promise.all([
    prisma.license.count({ where }),
    prisma.license.findMany({
      where,
      include: { product: true, category: true, assignedEmployees: { include: { employee: { select: { id: true, name: true } } } } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: clampLimit(args.limit),
    }),
  ])
  return {
    tool: 'license_search',
    args,
    data: {
      total,
      returned: rows.length,
      hasMore: rows.length < total,
      licenses: rows.map((license) => ({
        id: license.id,
        href: licenseHref(license.id),
        product: license.product?.name || license.name,
        category: license.category.name,
        status: license.status,
        licenseType: license.licenseType,
        period: license.period,
        // Never send full license keys to the external AI provider.
        key: maskLicenseKeyForAudit(license.licenseKey),
        expires: license.expirationDate,
        assignedEmployees: license.assignedEmployees.map((assignment) => ({
          id: assignment.employee.id,
          name: assignment.employee.name,
          href: employeeHref(assignment.employee.id),
        })),
      })),
    },
    references: rows.flatMap((license) => [
      { label: license.product?.name || license.name, href: licenseHref(license.id), entity: 'License', entityId: license.id },
      ...license.assignedEmployees.map((assignment) => ({ label: assignment.employee.name, href: employeeHref(assignment.employee.id), entity: 'Employee', entityId: assignment.employee.id })),
    ]),
    state: { topic: 'licenses' },
  }
}

async function executeLicenseAttention(args: Record<string, unknown>, permissions: UserPermissions): Promise<StockyToolResult> {
  const allowedCategoryIds = await getLicenseCategoryScope(permissions)
  const days = Math.min(365, Math.max(1, Number(args.days) || 90))
  const now = new Date()
  const deadline = new Date(now)
  deadline.setDate(deadline.getDate() + days)
  const where = {
    categoryId: { in: allowedCategoryIds },
    OR: [
      { status: { in: ['EXPIRED', 'RENEWAL_NEEDED'] } },
      { expirationDate: { lte: deadline } },
    ],
  }
  const [total, rows] = await Promise.all([
    prisma.license.count({ where }),
    prisma.license.findMany({ where, include: { product: true, category: true, assignedEmployees: { select: { employeeId: true } } }, orderBy: [{ expirationDate: 'asc' }, { name: 'asc' }], take: clampLimit(args.limit) }),
  ])
  return { tool: 'license_attention', args, data: { totalNeedingAttention: total, windowDays: days, licenses: rows.map((license) => ({ id: license.id, product: license.product?.name || license.name, category: license.category.name, status: license.status, expirationDate: license.expirationDate, assignedSeats: license.assignedEmployees.length })) }, references: [{ label: 'Licenses needing attention', href: '/inventory/licenses' }, ...rows.slice(0, 3).map((license) => ({ label: license.product?.name || license.name, href: licenseHref(license.id) }))], state: { topic: 'license_attention' } }
}

async function executeNetworkingCount(args: Record<string, unknown>, question: string, permissions: UserPermissions, previous?: StockyConversationState): Promise<StockyToolResult> {
  const allowedOfficeIds = await getNetworkingOfficeScope(permissions)
  const officeFilter = await resolveStockyOfficeFilter({ args, question, permissions, previous, permittedOfficeIds: allowedOfficeIds })
  const terms = removeResolvedOfficeTerms(getDomainTerms(args, question, ['network', 'networking', 'device', 'devices', 'router', 'switch', 'firewall']), officeFilter)
  const status = normalizeStatus(args.status)
  const where: any = { officeId: officeFilter.where ?? { in: allowedOfficeIds } }
  if (status) where.status = status
  if (terms.length) where.OR = terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { model: { contains: term, mode: 'insensitive' as const } }, { type: { name: { contains: term, mode: 'insensitive' as const } } }, { ipAddress: { contains: term, mode: 'insensitive' as const } }, { macAddress: { contains: term, mode: 'insensitive' as const } }])
  const networkingOfficeScope = { officeId: officeFilter.where ?? { in: allowedOfficeIds } }
  const [total, byStatus, oneEndpointConnections, bothEndpointConnections] = await Promise.all([
    prisma.networkingEquipment.count({ where }),
    prisma.networkingEquipment.groupBy({ by: ['status'], where, _count: { _all: true } }),
    prisma.networkingConnection.count({ where: { OR: [{ fromEquipment: networkingOfficeScope }, { toEquipment: networkingOfficeScope }] } }),
    prisma.networkingConnection.count({ where: { fromEquipment: networkingOfficeScope, toEquipment: networkingOfficeScope } }),
  ])
  const active = byStatus.find((row) => row.status === 'ACTIVE')?._count._all || 0
  return {
    tool: 'networking_count',
    args,
    data: {
      total,
      filters: { status: status || null, ...officeFilterData(officeFilter) },
      summary: { total, active, inactive: total - active, connections: oneEndpointConnections + bothEndpointConnections },
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
    },
    references: [{ label: 'Networking', href: '/inventory/networking' }],
    state: { topic: 'networking', officeIds: officeFilter.officeIds, officeNames: officeFilter.officeNames },
  }
}

async function executeNetworkingSearch(args: Record<string, unknown>, question: string, permissions: UserPermissions, previous?: StockyConversationState): Promise<StockyToolResult> {
  const allowedOfficeIds = await getNetworkingOfficeScope(permissions)
  const officeFilter = await resolveStockyOfficeFilter({ args, question, permissions, previous, permittedOfficeIds: allowedOfficeIds })
  const terms = removeResolvedOfficeTerms(getDomainTerms(args, question, ['network', 'networking', 'device', 'devices', 'router', 'switch', 'firewall']), officeFilter)
  const status = normalizeStatus(args.status) || (/\binactive|disconnected\b/i.test(question) ? 'INACTIVE' : /\bactive\b/i.test(question) ? 'ACTIVE' : undefined)
  const where: any = {
    officeId: officeFilter.where ?? { in: allowedOfficeIds },
    ...(terms.length ? { OR: terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { assetTag: { contains: term, mode: 'insensitive' as const } }, { model: { contains: term, mode: 'insensitive' as const } }, { serialNumber: { contains: term, mode: 'insensitive' as const } }, { ipAddress: { contains: term, mode: 'insensitive' as const } }, { macAddress: { contains: term, mode: 'insensitive' as const } }]) } : {}),
  }
  const questionIp = question.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/)?.[0] || ''
  const questionMac = question.match(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/i)?.[0] || ''
  const questionSerial = question.match(/\bserial(?:\s+number)?\s*(?:is|:|#)?\s*([a-z0-9_-]{4,})\b/i)?.[1] || ''
  const exactFilters = [
    ['assetTag', normalizeString(args.assetTag)],
    ['serialNumber', normalizeString(args.serialNumber) || questionSerial],
    ['ipAddress', normalizeString(args.ipAddress || args.ip) || questionIp],
    ['macAddress', normalizeString(args.macAddress || args.mac) || questionMac],
  ] as const
  if (exactFilters.some(([, value]) => Boolean(value))) delete where.OR
  for (const [field, value] of exactFilters) if (value) where[field] = { contains: value, mode: 'insensitive' as const }
  if (status) where.status = status
  const [total, rows] = await Promise.all([
    prisma.networkingEquipment.count({ where }),
    prisma.networkingEquipment.findMany({
      where,
      include: {
        office: true,
        type: true,
        connectionsFrom: { include: { toEquipment: { select: { id: true, name: true } } }, take: 10 },
        connectionsTo: { include: { fromEquipment: { select: { id: true, name: true } } }, take: 10 },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: clampLimit(args.limit),
    }),
  ])
  return {
    tool: 'networking_search',
    args,
    data: {
      total,
      returned: rows.length,
      hasMore: rows.length < total,
      filters: { status: status || null, ...officeFilterData(officeFilter) },
      networking: rows.map((item) => ({
        id: item.id, name: item.name, assetTag: item.assetTag, type: item.type.name, model: item.model, serialNumber: item.serialNumber,
        office: item.office.name, room: item.room, rack: item.rack, port: item.port, status: item.status,
        ipAddress: item.ipAddress, macAddress: item.macAddress, hardwareInfo: item.model, notes: item.notes,
        connections: [
          ...item.connectionsFrom.map((connection) => ({ direction: 'outbound', equipment: connection.toEquipment, type: connection.connectionType, fromPort: connection.fromPort, toPort: connection.toPort })),
          ...item.connectionsTo.map((connection) => ({ direction: 'inbound', equipment: connection.fromEquipment, type: connection.connectionType, fromPort: connection.fromPort, toPort: connection.toPort })),
        ],
      })),
    },
    references: [{ label: 'Networking', href: '/inventory/networking' }],
    state: { topic: 'networking', officeIds: officeFilter.officeIds, officeNames: officeFilter.officeNames },
  }
}

async function executeInventoryCount(tool: StockyToolName, args: Record<string, unknown>, question: string, permissions: UserPermissions, previous?: StockyConversationState): Promise<StockyToolResult> {
  const permission: 'components.manage' | 'accessories.manage' = tool === 'component_count' ? 'components.manage' : 'accessories.manage'
  if (!permissions.hasFullAccess && !permissions.permissions[permission]) return forbiddenResult(tool, args)
  const officeFilter = await resolveStockyOfficeFilter({ args, question, permissions, previous })
  const terms = removeResolvedOfficeTerms(getDomainTerms(args, question, tool === 'component_count' ? ['component', 'components'] : ['accessory', 'accessories']), officeFilter)
  const status = normalizeStatus(args.status)
  const baseWhere: any = {}
  if (officeFilter.where) baseWhere.officeId = officeFilter.where
  if (status) baseWhere.status = status

  if (tool === 'component_count') {
    if (terms.length) baseWhere.OR = terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { componentType: { contains: term, mode: 'insensitive' as const } }, { specs: { contains: term, mode: 'insensitive' as const } }, { assetTag: { contains: term, mode: 'insensitive' as const } }, { serialNumber: { contains: term, mode: 'insensitive' as const } }])
    const [total, byStatus, summaryTotal, summaryInStock, summaryInstalled] = await Promise.all([
      prisma.inventoryComponent.count({ where: baseWhere }),
      prisma.inventoryComponent.groupBy({ by: ['status'], where: baseWhere, _count: { _all: true } }),
      prisma.inventoryComponent.count({ where: officeFilter.where ? { officeId: officeFilter.where } : undefined }),
      prisma.inventoryComponent.count({ where: { ...(officeFilter.where ? { officeId: officeFilter.where } : {}), status: 'IN_STOCK' } }),
      prisma.inventoryComponent.count({ where: { ...(officeFilter.where ? { officeId: officeFilter.where } : {}), status: 'INSTALLED' } }),
    ])
    return {
      tool,
      args,
      data: {
        total,
        filters: { status: status || null, ...officeFilterData(officeFilter) },
        summary: { total: summaryTotal, inStock: summaryInStock, installed: summaryInstalled },
        byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      },
      references: [{ label: 'Components', href: '/inventory/components' }],
      state: { topic: 'components', officeIds: officeFilter.officeIds, officeNames: officeFilter.officeNames },
    }
  }

  if (tool === 'accessory_count') {
    if (terms.length) baseWhere.OR = terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { category: { contains: term, mode: 'insensitive' as const } }, { assetTag: { contains: term, mode: 'insensitive' as const } }, { serialNumber: { contains: term, mode: 'insensitive' as const } }])
    const summaryWhere = officeFilter.where ? { officeId: officeFilter.where } : {}
    const [total, byStatus, summaryTotal, summaryInStock, summaryAssigned] = await Promise.all([
      prisma.inventoryAccessory.count({ where: baseWhere }),
      prisma.inventoryAccessory.groupBy({ by: ['status'], where: baseWhere, _count: { _all: true } }),
      prisma.inventoryAccessory.count({ where: summaryWhere }),
      prisma.inventoryAccessory.count({ where: { ...summaryWhere, status: 'IN_STOCK' } }),
      prisma.inventoryAccessory.count({ where: { ...summaryWhere, assignments: { some: { returnedAt: null } } } }),
    ])
    return {
      tool,
      args,
      data: {
        total,
        filters: { status: status || null, ...officeFilterData(officeFilter) },
        summary: { total: summaryTotal, inStock: summaryInStock, assigned: summaryAssigned },
        byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      },
      references: [{ label: 'Accessories', href: '/inventory/accessories' }],
      state: { topic: 'accessories', officeIds: officeFilter.officeIds, officeNames: officeFilter.officeNames },
    }
  }

  return { tool, args, data: { total: 0 }, references: [] }
}

async function executeInventorySearch(tool: StockyToolName, args: Record<string, unknown>, question: string, permissions: UserPermissions, previous?: StockyConversationState): Promise<StockyToolResult> {
  const permission: 'components.manage' | 'accessories.manage' = tool === 'component_search' ? 'components.manage' : 'accessories.manage'
  if (!permissions.hasFullAccess && !permissions.permissions[permission]) return forbiddenResult(tool, args)
  const officeFilter = await resolveStockyOfficeFilter({ args, question, permissions, previous })
  const terms = removeResolvedOfficeTerms(getDomainTerms(args, question, tool === 'component_search' ? ['component', 'components'] : ['accessory', 'accessories']), officeFilter)
  const status = normalizeStatus(args.status)
  const where: any = {}
  if (officeFilter.where) where.officeId = officeFilter.where
  if (status) where.status = status

  if (tool === 'component_search') {
    if (terms.length) where.OR = terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { componentType: { contains: term, mode: 'insensitive' as const } }, { specs: { contains: term, mode: 'insensitive' as const } }, { assetTag: { contains: term, mode: 'insensitive' as const } }, { serialNumber: { contains: term, mode: 'insensitive' as const } }])
    const [total, rows] = await Promise.all([
      prisma.inventoryComponent.count({ where }),
      prisma.inventoryComponent.findMany({ where, include: { office: true, installedEquipment: { include: { equipmentType: true } } }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: clampLimit(args.limit) }),
    ])
    return {
      tool,
      args,
      data: {
        total,
        returned: rows.length,
        hasMore: rows.length < total,
        filters: { status: status || null, ...officeFilterData(officeFilter) },
        components: rows.map((component) => ({
          id: component.id,
          href: componentHref(component),
          name: component.name,
          componentType: component.componentType,
          assetTag: component.assetTag,
          serialNumber: component.serialNumber,
          specs: component.specs,
          status: component.status,
          office: component.office.name,
          installedOn: component.installedEquipment ? {
            name: component.installedEquipment.equipmentType.name,
            assetTag: component.installedEquipment.assetTag,
            href: equipmentHref(component.installedEquipment),
          } : null,
        })),
      },
      references: [
        { label: 'Components', href: '/inventory/components' },
        ...rows.map((component) => ({ label: component.name, href: componentHref(component), entity: 'Component', entityId: component.id })),
        ...rows.flatMap((component) => component.installedEquipment ? [{ label: component.installedEquipment.equipmentType.name, href: equipmentHref(component.installedEquipment), entity: 'Equipment', entityId: component.installedEquipment.id }] : []),
      ],
      state: { topic: 'components', officeIds: officeFilter.officeIds, officeNames: officeFilter.officeNames },
    }
  }

  if (tool === 'accessory_search') {
    if (terms.length) where.OR = terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { category: { contains: term, mode: 'insensitive' as const } }, { assetTag: { contains: term, mode: 'insensitive' as const } }, { serialNumber: { contains: term, mode: 'insensitive' as const } }])
    const [total, rows] = await Promise.all([
      prisma.inventoryAccessory.count({ where }),
      prisma.inventoryAccessory.findMany({ where, include: { office: true, accessoryCategory: true, assignments: { where: { returnedAt: null }, include: { employee: { include: { office: true } } }, take: 1 } }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: clampLimit(args.limit) }),
    ])
    return {
      tool,
      args,
      data: {
        total,
        returned: rows.length,
        hasMore: rows.length < total,
        filters: { status: status || null, ...officeFilterData(officeFilter) },
        accessories: rows.map((accessory) => ({
          id: accessory.id,
          href: accessoryHref(accessory),
          name: accessory.name,
          category: accessory.accessoryCategory?.name || accessory.category,
          assetTag: accessory.assetTag,
          serialNumber: accessory.serialNumber,
          status: accessory.status,
          office: accessory.office.name,
          assignedTo: accessory.assignments[0]?.employee ? {
            id: accessory.assignments[0].employee.id,
            href: employeeHref(accessory.assignments[0].employee.id),
            name: accessory.assignments[0].employee.name,
            jobTitle: accessory.assignments[0].employee.jobTitle,
            department: accessory.assignments[0].employee.department,
            office: accessory.assignments[0].employee.office.name,
          } : null,
        })),
      },
      references: [
        { label: 'Accessories', href: '/inventory/accessories' },
        ...rows.map((accessory) => ({ label: accessory.name, href: accessoryHref(accessory), entity: 'Accessory', entityId: accessory.id })),
        ...rows.flatMap((accessory) => accessory.assignments[0]?.employee ? [{ label: accessory.assignments[0].employee.name, href: employeeHref(accessory.assignments[0].employee.id), entity: 'Employee', entityId: accessory.assignments[0].employee.id }] : []),
      ],
      state: { topic: 'accessories', officeIds: officeFilter.officeIds, officeNames: officeFilter.officeNames },
    }
  }

  return { tool, args, data: [] }
}

async function executeConsumableStock(args: Record<string, unknown>, question: string, permissions: UserPermissions, previous?: StockyConversationState): Promise<StockyToolResult> {
  if (!permissions.hasFullAccess && !permissions.permissions['consumables.manage']) return forbiddenResult('consumable_stock', args)
  const officeFilter = await resolveStockyOfficeFilter({ args, question, permissions, previous })
  const terms = removeResolvedOfficeTerms(getDomainTerms(args, question, ['consumable', 'consumables', 'stock', 'level', 'levels']), officeFilter)
  const lowStockOnly = Boolean(args.lowStockOnly) || /low stock|minimum|below/i.test(question)
  const where: any = { ...(officeFilter.where ? { officeId: officeFilter.where } : {}), ...(terms.length ? { OR: terms.flatMap((term) => [{ name: { contains: term, mode: 'insensitive' as const } }, { category: { contains: term, mode: 'insensitive' as const } }, { assetTag: { contains: term, mode: 'insensitive' as const } }]) } : {}) }
  const matchingRows = await prisma.inventoryConsumable.findMany({
    where,
    include: { office: true },
    orderBy: { name: 'asc' },
  })
  const summary = summarizeConsumableRows(matchingRows)
  const filtered = lowStockOnly ? matchingRows.filter((row) => row.isLowStock) : matchingRows
  const rows = filtered.slice(0, clampLimit(args.limit))
  return {
    tool: 'consumable_stock',
    args,
    data: {
      lowStockOnly,
      filters: officeFilterData(officeFilter),
      summary,
      totalMatches: filtered.length,
      returned: rows.length,
      hasMore: rows.length < filtered.length,
      consumables: rows.map((row) => ({ id: row.id, href: consumableHref(row), name: row.name, category: row.category, assetTag: row.assetTag, office: row.office.name, quantity: row.quantity, minimumStock: row.minimumStock, unit: row.unit })),
    },
    references: [{ label: 'Consumables', href: '/inventory/consumables' }, ...rows.map((row) => ({ label: row.name, href: consumableHref(row), entity: 'Consumable', entityId: row.id }))],
    state: { topic: 'consumables', officeIds: officeFilter.officeIds, officeNames: officeFilter.officeNames },
  }
}

async function executeAuditSummary(tool: StockyToolName, args: Record<string, unknown>, question: string, previous?: StockyConversationState): Promise<StockyToolResult> {
  const range = parseDateRange(args, question, previous)
  const entity = normalizeString(args.entity)
  const action = normalizeString(args.action).toUpperCase()
  const where: any = { createdAt: { gte: new Date(range.from), lte: new Date(range.to) } }
  if (entity) where.entity = entity
  if (action) where.action = action
  if (tool === 'inventory_changes_summary') {
    where.entity = { in: ['Equipment', 'InventoryAccessory', 'InventoryConsumable', 'InventoryComponent', 'License'] }
  }
  const [total, byAction, byEntity] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ['action'], where, _count: { _all: true } }),
    prisma.auditLog.groupBy({ by: ['entity'], where, _count: { _all: true } }),
  ])
  return {
    tool,
    args,
    data: {
      dateRange: range,
      totalActions: total,
      byAction: byAction.map((row) => ({ action: row.action, count: row._count._all })),
      byEntity: byEntity.map((row) => ({ entity: row.entity, count: row._count._all })),
    },
    references: [{ label: tool === 'inventory_changes_summary' ? 'Inventory changes' : 'Audit log', href: tool === 'inventory_changes_summary' ? '/inventory-changes' : '/audit' }],
    state: { topic: tool, dateRange: range },
  }
}

async function executeTransferSummary(args: Record<string, unknown>, question: string, previous?: StockyConversationState): Promise<StockyToolResult> {
  const range = parseDateRange(args, question, previous)
  const where = { transferDate: { gte: new Date(range.from), lte: new Date(range.to) } }
  const [total, recent] = await Promise.all([
    prisma.equipmentTransfer.count({ where }),
    prisma.equipmentTransfer.findMany({
      where,
      include: { equipment: { include: { equipmentType: true } }, fromEmployee: true, toEmployee: true },
      orderBy: { transferDate: 'desc' },
      take: 8,
    }),
  ])
  return {
    tool: 'transfer_summary',
    args,
    data: { dateRange: range, totalTransfers: total, recent: recent.map((row) => ({ equipment: row.equipment.equipmentType.name, from: row.fromEmployee.name, to: row.toEmployee.name, date: row.transferDate })) },
    references: [{ label: 'Transfer history', href: '/transfer-history' }],
    state: { topic: 'transfers', dateRange: range },
  }
}

async function executeRecoverySummary(args: Record<string, unknown>, question: string, previous?: StockyConversationState): Promise<StockyToolResult> {
  const range = parseDateRange(args, question, previous)
  const where = {
    action: 'RECOVER',
    createdAt: { gte: new Date(range.from), lte: new Date(range.to) },
  }
  const [total, recent] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, select: { entity: true, entityId: true, details: true, createdAt: true, user: { select: { name: true, username: true } } }, orderBy: { createdAt: 'desc' }, take: 8 }),
  ])
  return {
    tool: 'recovery_summary',
    args,
    data: { dateRange: range, totalRecoveries: total, recent: recent.map((row) => ({ ...row, details: safeDetails(row.details) })) },
    references: [{ label: 'Recovery history', href: '/recovery-history' }],
    state: { topic: 'recoveries', dateRange: range },
  }
}

async function executeWorkflowActivitySummary(args: Record<string, unknown>, question: string, previous?: StockyConversationState): Promise<StockyToolResult> {
  const workflow = normalizeString(args.workflow).toLowerCase()
  const range = parseDateRange(args, question, previous)
  const actionMap: Record<string, { entities?: string[]; actions?: string[]; href: string; label: string }> = {
    onboarding: { entities: ['Employee'], actions: ['CREATE'], href: '/reports/onboards-history', label: 'Onboards history' },
    offboarding: { entities: ['Employee'], actions: ['UPDATE'], href: '/reports/offboards-history', label: 'Offboards history' },
    assignment: { entities: ['Assignment', 'LicenseAssignment'], actions: ['ASSIGN'], href: '/assignments', label: 'Assignments history' },
    transfer: { actions: ['TRANSFER'], href: '/transfer-history', label: 'Transfer history' },
    recovery: { actions: ['RECOVER'], href: '/recovery-history', label: 'Recovery history' },
    import: { actions: ['IMPORT'], href: '/audit', label: 'Audit log' },
    export: { actions: ['EXPORT'], href: '/audit', label: 'Audit log' },
  }
  const selected = actionMap[workflow] || actionMap.assignment
  const where: any = { createdAt: { gte: new Date(range.from), lte: new Date(range.to) } }
  if (selected.entities) where.entity = { in: selected.entities }
  if (selected.actions) where.action = { in: selected.actions }
  const total = await prisma.auditLog.count({ where })
  return { tool: 'workflow_activity_summary', args, data: { workflow: workflow || 'assignment', dateRange: range, totalActions: total }, references: [{ label: selected.label, href: selected.href }], state: { topic: 'workflow_activity', dateRange: range } }
}

async function executeUserOperationalImpact(args: Record<string, unknown>, question: string, previous?: StockyConversationState): Promise<StockyToolResult> {
  const activity = await executeUserActivitySummary(args, question, previous)
  const data = activity.data as any
  return {
    ...activity,
    tool: 'user_operational_impact',
    data: {
      ...data,
      impactNote: 'Counts are based on audit records and represent recorded operational actions, not business performance.',
    },
  }
}

const costCategoryLinks: Record<InventoryCostCategory, string> = {
  Equipment: '/inventory/equipment',
  Accessories: '/inventory/accessories',
  Consumables: '/inventory/consumables',
  Components: '/inventory/components',
  Licenses: '/inventory/licenses',
}

function requestedCostCategory(args: Record<string, unknown>, question: string): InventoryCostCategory | null {
  const value = `${normalizeString(args.category)} ${question}`.toLowerCase()
  if (/\bequipment\b|\bassets?\b/.test(value)) return 'Equipment'
  if (/\baccessor(?:y|ies)\b/.test(value)) return 'Accessories'
  if (/\bconsumables?\b/.test(value)) return 'Consumables'
  if (/\bcomponents?\b/.test(value)) return 'Components'
  if (/\blicen[cs]es?\b|\bsubscriptions?\b/.test(value)) return 'Licenses'
  return null
}

async function executeCostSummary(args: Record<string, unknown>, question: string, permissions: UserPermissions): Promise<StockyToolResult> {
  const allowedCategoryIds = await getLicenseCategoryScope(permissions)
  const statistics = await getInventoryCostStatistics({
    officeIds: permissions.hasFullAccess ? undefined : permissions.offices,
    licenseCategoryIds: allowedCategoryIds,
  })

  if (!statistics.enabled) {
    return {
      tool: 'cost_summary',
      args,
      data: { enabled: false, message: 'Inventory cost tracking is disabled.' },
      references: [{ label: 'Cost settings', href: '/manage/integrations' }],
      state: { topic: 'costs' },
    }
  }

  const explicitOffice = normalizeString(args.office)
  const lowerQuestion = question.toLowerCase()
  const matchedOffice = statistics.officeCosts.find((office) => lowerQuestion.includes(office.label.toLowerCase()))
  const officeQuery = explicitOffice || matchedOffice?.label || ''
  const selectedOffices = officeQuery
    ? statistics.officeCosts.filter((office) => office.label.toLowerCase().includes(officeQuery.toLowerCase()))
    : statistics.officeCosts
  const category = requestedCostCategory(args, question)

  const byCategory = statistics.stockValues.reduce<Array<{
    category: InventoryCostCategory
    value: number
    href: string
  }>>((items, item) => {
    if (category && item.label !== category) return items
    items.push({
      category: item.label,
      value: officeQuery
        ? selectedOffices.reduce((sum, office) => sum + office.breakdown[item.label], 0)
        : item.value,
      href: costCategoryLinks[item.label],
    })
    return items
  }, [])
  const byOffice = selectedOffices.map((office) => ({
    officeId: office.officeId,
    office: office.label,
    value: category ? office.breakdown[category] : office.value,
    breakdown: office.breakdown,
    href: '/dashboard?chartTab=office-costs',
  }))
  const totalValue = officeQuery || category
    ? (officeQuery
        ? byOffice.reduce((sum, office) => sum + office.value, 0)
        : byCategory.reduce((sum, item) => sum + item.value, 0))
    : statistics.totalValue

  return {
    tool: 'cost_summary',
    args,
    data: {
      enabled: true,
      currency: statistics.currency,
      filters: { office: officeQuery || null, category },
      totalValue,
      byCategory,
      byOffice,
      unallocatedLicenseValue: officeQuery ? 0 : statistics.unallocatedLicenseValue,
      valuationRules: {
        equipment: 'In stock and assigned',
        accessories: 'In stock and assigned',
        consumables: 'Current quantity multiplied by unit cost',
        components: 'In stock and installed',
        licenses: 'Active and renewal needed; shared licenses are divided evenly across assigned offices',
      },
    },
    references: [
      { label: 'Office Costs', href: '/dashboard?chartTab=office-costs' },
      ...byCategory.map((item) => ({ label: item.category, href: item.href })),
    ],
    state: { topic: 'costs' },
  }
}

async function executeBackupStatus(args: Record<string, unknown>, permissions: UserPermissions): Promise<StockyToolResult> {
  if (!permissions.hasFullAccess && !permissions.permissions['manage.backups']) {
    return forbiddenResult('backup_status', args)
  }

  const [backups, config, lastRestore] = await Promise.all([
    listBackups(),
    getBackupConfig(),
    prisma.auditLog.findFirst({
      where: { entity: 'Backup', action: 'RESTORE' },
      orderBy: { createdAt: 'desc' },
      select: {
        createdAt: true,
        details: true,
        user: { select: { name: true, username: true } },
      },
    }),
  ])
  const restoreDetails = safeDetails(lastRestore?.details || null)
  const restoreRecord = restoreDetails && typeof restoreDetails === 'object' && !Array.isArray(restoreDetails)
    ? restoreDetails as Record<string, unknown>
    : null

  return {
    tool: 'backup_status',
    args,
    data: {
      totalBackups: backups.length,
      totalSizeBytes: backups.reduce((total, backup) => total + backup.size, 0),
      lastBackup: backups[0] ? {
        filename: backups[0].filename,
        createdAt: backups[0].createdAt.toISOString(),
        sizeBytes: backups[0].size,
        storage: backups[0].storage,
      } : null,
      lastSuccessfulRestore: lastRestore ? {
        restoredAt: lastRestore.createdAt.toISOString(),
        backupFilename: typeof restoreRecord?.backupFilename === 'string' ? restoreRecord.backupFilename : null,
        restoredBy: lastRestore.user?.name || lastRestore.user?.username || 'System',
      } : null,
      configuration: config ? {
        enabled: config.enabled,
        destination: config.destinationType,
        triggerMode: config.triggerMode,
        frequency: config.frequency,
        frequencyUnit: config.frequencyUnit,
        retentionDays: config.retentionDays,
        retentionUnit: config.retentionUnit,
        verificationStatus: config.verificationStatus,
        lastVerifiedAt: config.lastVerifiedAt,
      } : null,
      checkedAt: new Date().toISOString(),
    },
    references: [{ label: 'Backups', href: '/manage/backups' }],
    state: { topic: 'backups' },
  }
}

function executeSystemTime(args: Record<string, unknown>): StockyToolResult {
  const now = new Date()

  return {
    tool: 'system_time',
    args,
    data: {
      serverTime: now.toISOString(),
      displayTime: STOCKY_SERVER_TIME_FORMATTER.format(now),
      timezone: STOCKY_SERVER_TIMEZONE,
      utcOffsetMinutes: -now.getTimezoneOffset(),
      uptimeSeconds: Math.floor(process.uptime()),
    },
    state: { topic: 'system_time' },
  }
}

async function executeOfficeSummary(args: Record<string, unknown>, question: string, permissions: UserPermissions): Promise<StockyToolResult> {
  const requestsAllOffices = /\b(all|every)\s+(office|offices|location|locations)\b|\bacross\s+(all|the)\s+(office|offices|location|locations)\b/i.test(question)
  const explicitOffice = requestsAllOffices ? '' : normalizeString(args.office)
  const officeTerms = getDomainTerms(args, question, ['office', 'offices', 'location', 'locations', 'equipment', 'asset', 'assets', 'license', 'licenses', 'network', 'networking', 'employee', 'employees'])
  const query = requestsAllOffices ? '' : explicitOffice || (officeTerms.length <= 2 ? officeTerms.join(' ') : '')
  const offices = await prisma.office.findMany({
    where: { id: officeScopeWhere(permissions), ...(query ? { name: { contains: query, mode: 'insensitive' as const } } : {}) },
    select: { id: true, name: true, country: true, address: true, geocodedAddress: true, officeManager: true, contactNumber: true },
    take: 50,
  })
  const summaries = await Promise.all(offices.map(async (office) => {
    const [employees, equipment, assignedEquipment, licenses, networking] = await Promise.all([
      prisma.employee.count({ where: { officeId: office.id, endDate: null } }),
      prisma.equipment.count({ where: { officeId: office.id } }),
      prisma.equipment.count({ where: { officeId: office.id, status: 'ASSIGNED' } }),
      prisma.licenseAssignment.count({ where: { employee: { officeId: office.id } } }),
      prisma.networkingEquipment.count({ where: { officeId: office.id } }),
    ])
    return { office, employees, equipment, assignedEquipment, assignedLicenses: licenses, networking }
  }))
  return { tool: 'office_summary', args, data: { total: summaries.length, offices: summaries }, references: [{ label: 'Offices', href: '/manage?tab=offices' }], state: { topic: 'offices' } }
}

async function executeManageSummary(args: Record<string, unknown>, permissions: UserPermissions): Promise<StockyToolResult> {
  const canReadManage = permissions.hasFullAccess || ['manage.offices', 'manage.users', 'manage.roles', 'manage.integrations'].some((key) => permissions.permissions[key as keyof typeof permissions.permissions])
  if (!canReadManage) return forbiddenResult('manage_summary', args)
  const section = normalizeString(args.section).toLowerCase()
  const [offices, users, roles, integrations] = await Promise.all([
    prisma.office.findMany({ select: { id: true, name: true, country: true, address: true, geocodedAddress: true, officeManager: true, contactNumber: true, _count: { select: { employees: true, equipment: true } } }, orderBy: { name: 'asc' }, take: 25 }),
    prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, name: true, username: true, authProvider: true, isActive: true, role: { select: { name: true } }, assignedOffices: { select: { office: { select: { name: true } } } } }, orderBy: { name: 'asc' }, take: 25 }),
    prisma.role.findMany({ select: { id: true, name: true, isSystem: true, hasFullAccess: true, _count: { select: { users: true } } }, orderBy: { name: 'asc' } }),
    prisma.integration.findMany({ select: { name: true, enabled: true, updatedAt: true }, orderBy: { name: 'asc' } }),
  ])
  const readableIntegrationName = (name: string) => name
    .split('_')
    .filter(Boolean)
    .map((word) => word.toLowerCase() === 'ai' ? 'AI' : word.toLowerCase() === 'qr' ? 'QR' : word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
  const integrationSummary = integrations.map((integration) => ({
    ...integration,
    displayName: readableIntegrationName(integration.name),
    status: integration.enabled ? 'Configured and Active' : 'Configured but Inactive',
  }))
  const integrationStatus = integrationSummary.reduce<{
    configuredAndActive: string[]
    configuredButInactive: string[]
  }>((groups, integration) => {
    if (integration.enabled) groups.configuredAndActive.push(integration.displayName)
    else groups.configuredButInactive.push(integration.displayName)
    return groups
  }, { configuredAndActive: [], configuredButInactive: [] })
  const data = {
    section: section || 'overview',
    offices: permissions.hasFullAccess || permissions.permissions['manage.offices'] ? offices : [],
    users: permissions.hasFullAccess || permissions.permissions['manage.users'] ? users.map((user) => ({ ...user, offices: user.assignedOffices.map((item) => item.office.name), assignedOffices: undefined })) : [],
    roles: permissions.hasFullAccess || permissions.permissions['manage.roles'] ? roles : [],
    integrations: permissions.hasFullAccess || permissions.permissions['manage.integrations'] ? integrationSummary : [],
    integrationStatus: permissions.hasFullAccess || permissions.permissions['manage.integrations'] ? {
      total: integrationSummary.length,
      ...integrationStatus,
    } : null,
  }
  return { tool: 'manage_summary', args, data, references: [{ label: 'Manage', href: '/manage' }, { label: 'Integrations', href: '/manage/integrations' }], state: { topic: 'manage' } }
}

export async function executeStockyToolCalls({
  toolCalls,
  question,
  permissions,
  previousState,
}: {
  toolCalls: StockyToolCall[]
  question: string
  permissions: UserPermissions
  previousState?: StockyConversationState | null
}): Promise<StockyToolRun> {
  // An empty tool list is intentional for casual conversation. The chat route
  // uses it to answer greetings without looking up inventory or attaching
  // unrelated navigation references. Callers that need fallback planning must
  // build that plan before invoking the runner.
  const calls = toolCalls.slice(0, MAX_TOOL_CALLS)
  const results: StockyToolResult[] = []
  const references: StockIMSReference[] = []
  const seenReferences = new Set<string>()
  let conversationState: StockyConversationState = previousState || {}

  for (const call of calls) {
    const args = call.args || {}
    let result: StockyToolResult
    switch (call.tool) {
      case 'resolve_person':
        result = await executeResolvePerson(args, question)
        break
      case 'resolve_entity':
        result = await executeResolveEntity(args, question, permissions)
        break
      case 'equipment_count':
        result = await executeEquipmentCount(args, question, permissions, conversationState)
        break
      case 'equipment_search':
        result = await executeEquipmentSearch(args, question, permissions, conversationState)
        break
      case 'equipment_detail':
        result = await executeEquipmentDetail(args, question)
        break
      case 'equipment_history':
        result = await executeEquipmentHistory(args, question)
        break
      case 'employee_profile':
        result = await executeEmployeeProfile(args, question, permissions)
        break
      case 'employee_count':
        result = await executeEmployeeCount(args, question, permissions)
        break
      case 'employee_assignments':
        result = await executeEmployeeAssignments(args, question, permissions)
        break
      case 'employee_activity_summary':
        result = await executeEmployeeActivitySummary(args, question, conversationState)
        break
      case 'user_activity_summary':
        result = await executeUserActivitySummary(args, question, conversationState)
        break
      case 'team_activity_summary':
        result = await executeTeamActivitySummary(args, question, conversationState)
        break
      case 'workflow_activity_summary':
        result = await executeWorkflowActivitySummary(args, question, conversationState)
        break
      case 'user_operational_impact':
        result = await executeUserOperationalImpact(args, question, conversationState)
        break
      case 'license_count':
        result = await executeLicenseCount(args, question, permissions)
        break
      case 'license_search':
        result = await executeLicenseSearch(args, question, permissions)
        break
      case 'license_attention':
        result = await executeLicenseAttention(args, permissions)
        break
      case 'networking_count':
        result = await executeNetworkingCount(args, question, permissions, conversationState)
        break
      case 'networking_search':
        result = await executeNetworkingSearch(args, question, permissions, conversationState)
        break
      case 'component_count':
      case 'accessory_count':
        result = await executeInventoryCount(call.tool, args, question, permissions, conversationState)
        break
      case 'component_search':
      case 'accessory_search':
        result = await executeInventorySearch(call.tool, args, question, permissions, conversationState)
        break
      case 'consumable_stock':
        result = await executeConsumableStock(args, question, permissions, conversationState)
        break
      case 'transfer_summary':
        result = await executeTransferSummary(args, question, conversationState)
        break
      case 'recovery_summary':
        result = await executeRecoverySummary(args, question, conversationState)
        break
      case 'audit_activity_summary':
      case 'inventory_changes_summary':
        result = await executeAuditSummary(call.tool, args, question, conversationState)
        break
      case 'cost_summary':
        result = await executeCostSummary(args, question, permissions)
        break
      case 'backup_status':
        result = await executeBackupStatus(args, permissions)
        break
      case 'system_time':
        result = executeSystemTime(args)
        break
      case 'office_summary':
        result = await executeOfficeSummary(args, question, permissions)
        break
      case 'manage_summary':
        result = await executeManageSummary(args, permissions)
        break
      default:
        result = { tool: call.tool, args, data: { unsupported: true } }
    }

    results.push(result)
    conversationState = mergeState(conversationState, result.state)
    result.references?.forEach((reference) => addReference(references, seenReferences, reference))
  }

  if (references.length === 0 && !calls.every((call) => call.tool === 'system_time')) {
    addReference(references, seenReferences, { label: 'Audit log', href: '/audit' })
  }

  return {
    plan: calls,
    results,
    references: references.slice(0, 40),
    conversationState,
  }
}
