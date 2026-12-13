import { startOfWeek } from 'date-fns'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAuditLog } from '@/lib/audit'
import { getBoardSettings } from '@/lib/board-settings'
import { createErrorResponse } from '@/lib/error-handler'
import { requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

const SCOPES = ['PERSONAL', 'TEAM'] as const
const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const
const ITEM_TYPES = ['NOTE', 'TASK'] as const

const kanbanItemInclude = {
  createdBy: { select: { id: true, name: true, username: true, avatar: true } },
  assignee: { select: { id: true, name: true, username: true, avatar: true } },
} as const

const createSchema = z.object({
  scope: z.enum(SCOPES).default('PERSONAL'),
  itemType: z.enum(ITEM_TYPES).default('NOTE'),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).optional().nullable(),
  status: z.enum(STATUSES).default('TODO'),
  assigneeId: z.string().trim().optional().nullable(),
  dueDate: z.string().datetime().optional().nullable(),
})

function normalizeScope(value: string | null) {
  return value === 'TEAM' ? 'TEAM' : 'PERSONAL'
}

async function validateTeamAssignee(assigneeId: string | null | undefined) {
  if (!assigneeId) return null
  const user = await prisma.user.findFirst({
    where: { id: assigneeId, isActive: true, deletedAt: null },
    select: { id: true },
  })
  if (!user) throw new Error('Selected assignee is not an active application user')
  return user.id
}

export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams
    const scope = normalizeScope(params.get('scope'))
    const auth = await requirePermissionKey(scope === 'TEAM' ? 'board.manageTeam' : 'board.managePersonal')
    const query = params.get('query')?.trim().slice(0, 160) || ''
    const itemType = ITEM_TYPES.find((value) => value === params.get('itemType'))
    const status = STATUSES.find((value) => value === params.get('status'))
    const assigneeId = params.get('assigneeId')?.trim() || ''
    const archived = params.get('archived') === 'ARCHIVED'
      ? 'ARCHIVED'
      : params.get('archived') === 'ALL' ? 'ALL' : 'ACTIVE'
    const scopeWhere = scope === 'PERSONAL'
      ? { scope, ownerId: auth.userId }
      : { scope, ownerId: null }
    const where = {
      ...scopeWhere,
      ...(archived === 'ACTIVE' ? { archivedAt: null } : archived === 'ARCHIVED' ? { archivedAt: { not: null } } : {}),
      ...(itemType ? { itemType } : {}),
      ...(status ? { status } : {}),
      ...(assigneeId === 'ME' ? { assigneeId: auth.userId } : assigneeId ? { assigneeId } : {}),
      ...(query ? {
        OR: [
          { title: { contains: query, mode: 'insensitive' as const } },
          { description: { contains: query, mode: 'insensitive' as const } },
          { createdBy: { is: { name: { contains: query, mode: 'insensitive' as const } } } },
          { assignee: { is: { name: { contains: query, mode: 'insensitive' as const } } } },
        ],
      } : {}),
    }
    const activeWhere = { ...scopeWhere, archivedAt: null }
    const weekStart = startOfWeek(new Date(), { weekStartsOn: 1 })

    const [items, open, inProgress, assignedToMe, completedThisWeek, settings] = await Promise.all([
      prisma.kanbanItem.findMany({
        where,
        include: kanbanItemInclude,
        orderBy: [{ status: 'asc' }, { position: 'asc' }, { updatedAt: 'desc' }],
      }),
      prisma.kanbanItem.count({ where: { ...activeWhere, status: { not: 'DONE' } } }),
      prisma.kanbanItem.count({ where: { ...activeWhere, status: 'IN_PROGRESS' } }),
      prisma.kanbanItem.count({ where: { ...activeWhere, assigneeId: auth.userId } }),
      prisma.kanbanItem.count({ where: { ...scopeWhere, completedAt: { gte: weekStart } } }),
      getBoardSettings(),
    ])

    return NextResponse.json({
      items,
      stats: { open, inProgress, assignedToMe, completedThisWeek },
      settings,
      viewer: {
        id: auth.userId,
        canManageSettings: auth.hasFullAccess || auth.permissions['manage.platformSettings'] === true,
      },
    })
  } catch (error) {
    console.error('Failed to fetch Board items:', error)
    return createErrorResponse(error, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const data = createSchema.parse(await req.json())
    const auth = await requirePermissionKey(data.scope === 'TEAM' ? 'board.manageTeam' : 'board.managePersonal')
    const ownerId = data.scope === 'PERSONAL' ? auth.userId : null
    const assigneeId = data.scope === 'PERSONAL'
      ? auth.userId
      : await validateTeamAssignee(data.assigneeId)
    const completedAt = data.status === 'DONE' ? new Date() : null
    const position = await prisma.kanbanItem.count({
      where: { scope: data.scope, ownerId, status: data.status, archivedAt: null },
    })
    const item = await prisma.kanbanItem.create({
      data: {
        scope: data.scope,
        itemType: data.itemType,
        title: data.title,
        description: data.description || null,
        status: data.status,
        position,
        ownerId,
        createdById: auth.userId,
        assigneeId,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        completedAt,
      },
      include: kanbanItemInclude,
    })
    await createAuditLog({
      userId: auth.userId,
      action: 'CREATE',
      entity: 'BoardItem',
      entityId: item.id,
      details: {
        summary: `Created ${item.itemType.toLowerCase()} "${item.title}" in the ${item.scope.toLowerCase()} Board`,
        title: item.title,
        itemType: item.itemType,
        scope: item.scope,
        status: item.status,
        assigneeId: item.assigneeId,
        dueDate: item.dueDate?.toISOString() || null,
      },
    })
    return NextResponse.json({ item }, { status: 201 })
  } catch (error) {
    console.error('Failed to create Board item:', error)
    return createErrorResponse(error, 500)
  }
}
