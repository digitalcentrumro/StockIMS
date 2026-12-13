import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/permissions'
import { createErrorResponse } from '@/lib/error-handler'
import { createAuditLog } from '@/lib/audit'

export const dynamic = 'force-dynamic'

const createNoteSchema = z.object({ body: z.string().trim().min(1).max(4000) })

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requireAuth()
    const item = await prisma.kanbanItem.findUnique({ where: { id: params.id } })
    if (!item || (item.scope === 'PERSONAL' && item.ownerId !== permissions.userId)) {
      return NextResponse.json({ error: 'Kanban item not found' }, { status: 404 })
    }
    const permissionKey = item.scope === 'TEAM' ? 'board.manageTeam' : 'board.managePersonal'
    if (!permissions.hasFullAccess && permissions.permissions[permissionKey] !== true) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const data = createNoteSchema.parse(await req.json())
    const [note] = await prisma.$transaction([
      prisma.kanbanNote.create({
        data: { itemId: item.id, authorId: permissions.userId, body: data.body },
        include: { author: { select: { id: true, name: true, username: true, avatar: true } } },
      }),
      prisma.kanbanItem.update({ where: { id: item.id }, data: { updatedAt: new Date() } }),
    ])

    await createAuditLog({
      userId: permissions.userId,
      action: 'COMMENT',
      entity: 'BoardItem',
      entityId: item.id,
      details: { summary: `Commented on "${item.title}"`, noteId: note.id, title: item.title },
    })
    return NextResponse.json({ note }, { status: 201 })
  } catch (error: any) {
    console.error('Failed to add kanban note:', error)
    return createErrorResponse(error, 500)
  }
}
