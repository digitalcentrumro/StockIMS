import { NextRequest, NextResponse } from 'next/server'
import { isOwner, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createNotificationsForTrackingUsers } from '@/lib/notifications'

export async function PUT(
  req: NextRequest,
  props: { params: Promise<{ id: string; noteId: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.notes')

    // Find the note
    const note = await prisma.employeeNote.findUnique({
      where: { id: params.noteId },
      include: {
        employee: {
          include: {
            office: true,
          },
        },
      },
    })

    if (!note) {
      return NextResponse.json({ error: 'Note not found' }, { status: 404 })
    }

    if (note.employeeId !== params.id) {
      return NextResponse.json(
        { error: 'Note does not belong to this employee' },
        { status: 400 }
      )
    }

    requireOfficeAccess(permissions, note.employee.officeId)

    // Owners can edit any note, other users can only edit their own notes
    if (!isOwner(permissions) && note.userId !== permissions.userId) {
      return NextResponse.json(
        { error: 'Forbidden: You can only edit your own notes' },
        { status: 403 }
      )
    }

    const { note: noteText } = await req.json()

    if (!noteText || !noteText.trim()) {
      return NextResponse.json({ error: 'Note is required' }, { status: 400 })
    }

    // Update the note
    const updatedNote = await prisma.employeeNote.update({
      where: { id: params.noteId },
      data: {
        note: noteText.trim(),
      },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            name: true,
          },
        },
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'EmployeeNote',
      entityId: params.noteId,
      details: {
        employeeId: params.id,
        note: updatedNote.note.substring(0, 100), // First 100 chars for audit
      },
    })

    return NextResponse.json(updatedNote)
  } catch (error: any) {
    console.error('Error updating note:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to update note' },
      { status }
    )
  }
}

export async function DELETE(
  req: NextRequest,
  props: { params: Promise<{ id: string; noteId: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.notes')

    // Find the note
    const note = await prisma.employeeNote.findUnique({
      where: { id: params.noteId },
      include: {
        employee: {
          include: {
            office: true,
          },
        },
      },
    })

    if (!note) {
      return NextResponse.json({ error: 'Note not found' }, { status: 404 })
    }

    if (note.employeeId !== params.id) {
      return NextResponse.json(
        { error: 'Note does not belong to this employee' },
        { status: 400 }
      )
    }

    requireOfficeAccess(permissions, note.employee.officeId)

    // Owners can delete any note, other users can only delete their own notes
    if (!isOwner(permissions) && note.userId !== permissions.userId) {
      return NextResponse.json(
        { error: 'Forbidden: You can only delete your own notes' },
        { status: 403 }
      )
    }

    // Delete the note
    await prisma.employeeNote.delete({
      where: { id: params.noteId },
    })

    const [user] = await Promise.all([
      prisma.user.findUnique({
        where: { id: permissions.userId },
        select: { name: true, username: true },
      }),
      createAuditLog({
        userId: permissions.userId,
        action: 'DELETE',
        entity: 'EmployeeNote',
        entityId: params.noteId,
        details: {
          employeeId: params.id,
          note: note.note.substring(0, 100), // First 100 chars for audit
        },
      }),
    ])
    const userName = user?.name || user?.username || 'Unknown User'
    
    await createNotificationsForTrackingUsers(note.employee.id, {
      type: 'EMPLOYEE_NOTE_DELETED',
      title: `Note Deleted for ${note.employee.name}`,
      message: `A note has been deleted for ${note.employee.name} by ${userName}`,
      entity: 'EmployeeNote',
      entityId: params.noteId,
      actorUserId: permissions.userId,
      actorName: userName,
      metadata: {
        employeeId: note.employee.id,
        officeId: note.employee.officeId,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Error deleting note:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to delete note' },
      { status }
    )
  }
}
