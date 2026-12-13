import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAuditLog } from '@/lib/audit'
import { canEditBoardNote, getBoardNoteEditDeadline } from '@/lib/board-note-policy'
import { createErrorResponse } from '@/lib/error-handler'
import { requireAuth } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

const updateNoteSchema = z.object({ body: z.string().trim().min(1).max(4000) })

async function authorizeNote(itemId: string, noteId: string) {
  const auth = await requireAuth()
  const note = await prisma.kanbanNote.findFirst({
    where: { id: noteId, itemId },
    include: { item: { select: { id: true, title: true, scope: true, ownerId: true } } },
  })
  if (!note || (note.item.scope === 'PERSONAL' && note.item.ownerId !== auth.userId)) {
    return { auth, note: null, status: 404 as const }
  }
  const permissionKey = note.item.scope === 'TEAM' ? 'board.manageTeam' : 'board.managePersonal'
  if (!auth.hasFullAccess && auth.permissions[permissionKey] !== true) {
    return { auth, note: null, status: 403 as const }
  }
  if (note.authorId !== auth.userId) {
    return { auth, note: null, status: 403 as const }
  }
  return { auth, note, status: 200 as const }
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string; noteId: string }> }) {
  const { id, noteId } = await props.params
  try {
    const access = await authorizeNote(id, noteId)
    if (!access.note) {
      return NextResponse.json(
        { error: access.status === 404 ? 'Comment not found' : 'You can only edit your own comments' },
        { status: access.status },
      )
    }
    if (!canEditBoardNote(access.note.createdAt)) {
      return NextResponse.json(
        { error: 'Comments can only be edited during the first 60 minutes after they are added' },
        { status: 409 },
      )
    }

    const data = updateNoteSchema.parse(await req.json())
    const [note] = await prisma.$transaction([
      prisma.kanbanNote.update({
        where: { id: noteId },
        data: { body: data.body },
        include: { author: { select: { id: true, name: true, username: true, avatar: true } } },
      }),
      prisma.kanbanItem.update({ where: { id }, data: { updatedAt: new Date() } }),
    ])
    await createAuditLog({
      userId: access.auth.userId,
      action: 'UPDATE',
      entity: 'BoardItem',
      entityId: id,
      details: { summary: `Edited a comment on "${access.note.item.title}"`, noteId, title: access.note.item.title },
    })
    return NextResponse.json({
      note,
      editDeadline: getBoardNoteEditDeadline(note.createdAt).toISOString(),
    })
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string; noteId: string }> }) {
  const { id, noteId } = await props.params
  try {
    const access = await authorizeNote(id, noteId)
    if (!access.note) {
      return NextResponse.json(
        { error: access.status === 404 ? 'Comment not found' : 'You can only delete your own comments' },
        { status: access.status },
      )
    }
    await prisma.$transaction([
      prisma.kanbanNote.delete({ where: { id: noteId } }),
      prisma.kanbanItem.update({ where: { id }, data: { updatedAt: new Date() } }),
    ])
    await createAuditLog({
      userId: access.auth.userId,
      action: 'DELETE',
      entity: 'BoardItem',
      entityId: id,
      details: { summary: `Deleted a comment from "${access.note.item.title}"`, noteId, title: access.note.item.title },
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    return createErrorResponse(error, 500)
  }
}
