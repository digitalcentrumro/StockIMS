import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAuditLog, type AuditAction } from '@/lib/audit'
import { createErrorResponse } from '@/lib/error-handler'
import { isDemoSessionOverlayEnabled } from '@/lib/demo-mode'
import { requireAuth } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const
const ITEM_TYPES = ['NOTE', 'TASK'] as const
const includeUsers = {
  createdBy: { select: { id: true, name: true, username: true, avatar: true } },
  assignee: { select: { id: true, name: true, username: true, avatar: true } },
} as const

const updateSchema = z.object({
  itemType: z.enum(ITEM_TYPES).optional(),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(4000).optional().nullable(),
  status: z.enum(STATUSES).optional(),
  position: z.number().int().min(0).optional(),
  assigneeId: z.string().trim().optional().nullable(),
  dueDate: z.string().datetime().optional().nullable(),
  archived: z.boolean().optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
})

class BoardConflictError extends Error {}

function formatStatus(status: string) {
  return ({ TODO: 'To Do', IN_PROGRESS: 'In Progress', IN_REVIEW: 'Almost Ready', DONE: 'Done' } as Record<string, string>)[status] || status
}

async function authorizeItem(id: string) {
  const auth = await requireAuth()
  const item = await prisma.kanbanItem.findUnique({ where: { id } })
  if (!item || (item.scope === 'PERSONAL' && item.ownerId !== auth.userId)) return { auth, item: null }
  const key = item.scope === 'TEAM' ? 'board.manageTeam' : 'board.managePersonal'
  if (!auth.hasFullAccess && auth.permissions[key] !== true) return { auth, item: null, forbidden: true }
  return { auth, item }
}

async function validateAssignee(scope: string, currentUserId: string, assigneeId: string | null | undefined) {
  if (scope === 'PERSONAL') return currentUserId
  if (!assigneeId) return null
  const user = await prisma.user.findFirst({
    where: { id: assigneeId, isActive: true, deletedAt: null },
    select: { id: true },
  })
  if (!user) throw new Error('Selected assignee is not an active application user')
  return user.id
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  try {
    const access = await authorizeItem(id)
    if (access.forbidden) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!access.item) return NextResponse.json({ error: 'Board item not found' }, { status: 404 })
    const [item, history] = await Promise.all([
      prisma.kanbanItem.findUnique({
        where: { id },
        include: {
          ...includeUsers,
          notes: {
            include: { author: { select: { id: true, name: true, username: true, avatar: true } } },
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
      prisma.auditLog.findMany({
        where: { entity: 'BoardItem', entityId: id },
        include: { user: { select: { id: true, name: true, username: true, avatar: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ])
    return NextResponse.json({
      item,
      viewer: { id: access.auth.userId },
      history: history.map((entry) => {
        let details: Record<string, unknown> = {}
        try { details = entry.details ? JSON.parse(entry.details) : {} } catch { details = { summary: entry.details } }
        return {
          id: entry.id,
          action: entry.action,
          createdAt: entry.createdAt,
          actor: entry.user || (entry.actorType === 'SYSTEM' ? { id: 'system', name: 'System', username: 'system', avatar: null } : null),
          details,
        }
      }),
    })
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  try {
    const access = await authorizeItem(id)
    if (access.forbidden) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!access.item) return NextResponse.json({ error: 'Board item not found' }, { status: 404 })
    const data = updateSchema.parse(await req.json())
    const assigneeId = data.assigneeId === undefined
      ? undefined
      : await validateAssignee(access.item.scope, access.auth.userId, data.assigneeId)
    const now = new Date()

    const { before, item } = await prisma.$transaction(async (tx) => {
      // A demo session reads through a UNION view, which PostgreSQL cannot lock
      // with FOR UPDATE. Its overlay is private to that browser session and the
      // expectedUpdatedAt guard below still protects rapid same-session edits.
      if (!isDemoSessionOverlayEnabled()) {
        await tx.$queryRaw`SELECT "id" FROM "kanban_items" WHERE "id" = ${id} FOR UPDATE`
      }
      const current = await tx.kanbanItem.findUnique({ where: { id } })
      if (!current) throw new Error('Board item no longer exists')
      if (data.expectedUpdatedAt && current.updatedAt.toISOString() !== data.expectedUpdatedAt) {
        throw new BoardConflictError('This Board item was changed by another user')
      }

      const targetStatus = data.status || current.status
      const archiving = data.archived === true && current.archivedAt === null
      const restoring = data.archived === false && current.archivedAt !== null
      const targetArchivedAt = archiving ? now : restoring ? null : current.archivedAt
      let targetPosition = current.position
      const basePartition = { scope: current.scope, ownerId: current.ownerId }

      if (archiving && current.archivedAt === null) {
        await tx.kanbanItem.updateMany({
          where: { ...basePartition, status: current.status, archivedAt: null, position: { gt: current.position } },
          data: { position: { decrement: 1 } },
        })
      } else if (targetArchivedAt === null && (restoring || targetStatus !== current.status || data.position !== undefined)) {
        const targetCount = await tx.kanbanItem.count({
          where: { ...basePartition, status: targetStatus, archivedAt: null, id: { not: id } },
        })
        targetPosition = Math.min(data.position ?? targetCount, targetCount)
        if (restoring || current.archivedAt !== null || targetStatus !== current.status) {
          if (current.archivedAt === null) {
            await tx.kanbanItem.updateMany({
              where: { ...basePartition, status: current.status, archivedAt: null, position: { gt: current.position } },
              data: { position: { decrement: 1 } },
            })
          }
          await tx.kanbanItem.updateMany({
            where: { ...basePartition, status: targetStatus, archivedAt: null, position: { gte: targetPosition }, id: { not: id } },
            data: { position: { increment: 1 } },
          })
        } else if (targetPosition > current.position) {
          await tx.kanbanItem.updateMany({
            where: { ...basePartition, status: targetStatus, archivedAt: null, position: { gt: current.position, lte: targetPosition }, id: { not: id } },
            data: { position: { decrement: 1 } },
          })
        } else if (targetPosition < current.position) {
          await tx.kanbanItem.updateMany({
            where: { ...basePartition, status: targetStatus, archivedAt: null, position: { gte: targetPosition, lt: current.position }, id: { not: id } },
            data: { position: { increment: 1 } },
          })
        }
      }

      const enteringDone = targetStatus === 'DONE' && current.status !== 'DONE'
      const leavingDone = targetStatus !== 'DONE' && current.status === 'DONE'
      const completedAt = restoring && targetStatus === 'DONE'
        ? now
        : enteringDone ? now : leavingDone ? null : current.completedAt
      const updated = await tx.kanbanItem.update({
        where: { id },
        data: {
          itemType: data.itemType,
          title: data.title,
          description: data.description === undefined ? undefined : data.description || null,
          status: targetStatus,
          position: targetPosition,
          assigneeId,
          dueDate: data.dueDate === undefined ? undefined : data.dueDate ? new Date(data.dueDate) : null,
          archivedAt: targetArchivedAt,
          completedAt,
        },
        include: includeUsers,
      })
      return { before: current, item: updated }
    })

    const auditEntries: Array<{ action: AuditAction; summary: string; changeType: string }> = []
    if (before.archivedAt === null && item.archivedAt !== null) auditEntries.push({ action: 'ARCHIVE', summary: `Archived "${item.title}"`, changeType: 'ARCHIVE' })
    if (before.archivedAt !== null && item.archivedAt === null) auditEntries.push({ action: 'RESTORE', summary: `Restored "${item.title}"`, changeType: 'RESTORE' })
    if (before.status !== item.status) {
      auditEntries.push(item.status === 'DONE'
        ? { action: 'COMPLETE', summary: `Completed "${item.title}"`, changeType: 'STATUS' }
        : before.status === 'DONE'
          ? { action: 'REOPEN', summary: `Reopened "${item.title}" in ${formatStatus(item.status)}`, changeType: 'STATUS' }
          : { action: 'MOVE', summary: `Moved "${item.title}" from ${formatStatus(before.status)} to ${formatStatus(item.status)}`, changeType: 'STATUS' })
    } else if (before.position !== item.position) {
      auditEntries.push({ action: 'MOVE', summary: `Reordered "${item.title}" in ${formatStatus(item.status)}`, changeType: 'POSITION' })
    }
    if (before.assigneeId !== item.assigneeId) {
      auditEntries.push({
        action: item.assigneeId ? 'ASSIGN' : 'UNASSIGN',
        summary: item.assigneeId ? `Assigned "${item.title}" to ${item.assignee?.name || item.assignee?.username || 'a team member'}` : `Unassigned "${item.title}"`,
        changeType: 'ASSIGNEE',
      })
    }
    const dueBefore = before.dueDate?.toISOString() || null
    const dueAfter = item.dueDate?.toISOString() || null
    if (dueBefore !== dueAfter) auditEntries.push({ action: 'UPDATE', summary: `Changed the due date for "${item.title}"`, changeType: 'DUE_DATE' })
    if (before.title !== item.title || before.description !== item.description || before.itemType !== item.itemType) {
      auditEntries.push({ action: 'UPDATE', summary: `Edited "${item.title}"`, changeType: 'DETAILS' })
    }
    await Promise.all(auditEntries.map((entry) => createAuditLog({
      userId: access.auth.userId,
      action: entry.action,
      entity: 'BoardItem',
      entityId: item.id,
      details: {
        summary: entry.summary,
        changeType: entry.changeType,
        title: item.title,
        scope: item.scope,
        before: { status: before.status, position: before.position, assigneeId: before.assigneeId, dueDate: dueBefore, archivedAt: before.archivedAt?.toISOString() || null },
        after: { status: item.status, position: item.position, assigneeId: item.assigneeId, dueDate: dueAfter, archivedAt: item.archivedAt?.toISOString() || null },
      },
    })))
    return NextResponse.json({ item })
  } catch (error) {
    if (error instanceof BoardConflictError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('Failed to update Board item:', error)
    return createErrorResponse(error, 500)
  }
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  try {
    const access = await authorizeItem(id)
    if (access.forbidden) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!access.item) return NextResponse.json({ error: 'Board item not found' }, { status: 404 })
    if (access.item.archivedAt) return NextResponse.json({ success: true, archived: true })
    const archivedAt = new Date()
    await prisma.$transaction([
      prisma.kanbanItem.update({ where: { id }, data: { archivedAt } }),
      prisma.kanbanItem.updateMany({
        where: {
          scope: access.item.scope,
          ownerId: access.item.ownerId,
          status: access.item.status,
          archivedAt: null,
          position: { gt: access.item.position },
        },
        data: { position: { decrement: 1 } },
      }),
    ])
    await createAuditLog({
      userId: access.auth.userId,
      action: 'ARCHIVE',
      entity: 'BoardItem',
      entityId: id,
      details: { summary: `Archived "${access.item.title}"`, title: access.item.title, scope: access.item.scope, archivedAt: archivedAt.toISOString() },
    })
    return NextResponse.json({ success: true, archived: true })
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}
