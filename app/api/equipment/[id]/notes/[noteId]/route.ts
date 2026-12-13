import { NextRequest, NextResponse } from 'next/server'
import { isOwner, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'

export async function DELETE(
  req: NextRequest,
  props: { params: Promise<{ id: string; noteId: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.manage')

    // Find the note
    const note = await prisma.equipmentNote.findUnique({
      where: { id: params.noteId },
      include: {
        equipment: {
          include: {
            office: true,
            equipmentType: { select: { name: true } },
          },
        },
      },
    })

    if (!note) {
      return NextResponse.json({ error: 'Note not found' }, { status: 404 })
    }

    if (note.equipmentId !== params.id) {
      return NextResponse.json({ error: 'Note not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, note.equipment.officeId)

    // Owners can delete any note, other users can only delete their own notes
    if (!isOwner(permissions) && note.userId !== permissions.userId) {
      return NextResponse.json(
        { error: 'Forbidden: You can only delete your own notes' },
        { status: 403 }
      )
    }

    // Delete the note
    await prisma.equipmentNote.delete({
      where: { id: params.noteId },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'EquipmentNote',
      entityId: params.noteId,
      details: {
        equipmentId: params.id,
        equipmentTypeName: note.equipment.equipmentType.name,
        officeId: note.equipment.officeId,
        officeName: note.equipment.office.name,
        note: note.note.substring(0, 100), // First 100 chars for audit
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Error deleting equipment note:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to delete note' },
      { status: 500 }
    )
  }
}


