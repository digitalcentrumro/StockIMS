import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.view')

    const equipment = await prisma.equipment.findUnique({
      where: { id: params.id },
      include: {
        office: true,
        equipmentType: { select: { name: true } },
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    const notes = await prisma.equipmentNote.findMany({
      where: { equipmentId: params.id },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            name: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json(notes)
  } catch (error: any) {
    console.error('Error fetching equipment notes:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to fetch notes' },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.manage')

    // Verify user exists first
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
    })

    if (!user) {
      console.error(`User not found with ID: ${permissions.userId}`)
      return NextResponse.json(
        { error: 'User session invalid. Please log out and log back in.' },
        { status: 401 }
      )
    }

    const equipment = await prisma.equipment.findUnique({
      where: { id: params.id },
      include: {
        office: true,
        equipmentType: { select: { name: true } },
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    const { note } = await req.json()

    if (!note || !note.trim()) {
      return NextResponse.json({ error: 'Note is required' }, { status: 400 })
    }

    const equipmentNote = await prisma.equipmentNote.create({
      data: {
        equipmentId: params.id,
        userId: permissions.userId,
        note: note.trim(),
      },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            name: true,
          },
        },
        equipment: {
          select: {
            id: true,
            serialNumber: true,
            equipmentType: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'EquipmentNote',
      entityId: equipmentNote.id,
      details: {
        equipmentId: params.id,
        equipmentTypeName: equipment.equipmentType.name,
        officeId: equipment.officeId,
        officeName: equipment.office.name,
        note: equipmentNote.note.substring(0, 100), // First 100 chars for audit
      },
    })

    return NextResponse.json(equipmentNote)
  } catch (error: any) {
    console.error('Error creating equipment note:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to create note' },
      { status: 500 }
    )
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const { noteId, note } = await req.json()

    if (!noteId || !note || !note.trim()) {
      return NextResponse.json({ error: 'Note ID and note text are required' }, { status: 400 })
    }

    // Find the note
    const existingNote = await prisma.equipmentNote.findUnique({
      where: { id: noteId },
      include: {
        equipment: {
          include: {
            office: true,
            equipmentType: { select: { name: true } },
          },
        },
      },
    })

    if (!existingNote) {
      return NextResponse.json({ error: 'Note not found' }, { status: 404 })
    }

    if (existingNote.equipmentId !== params.id) {
      return NextResponse.json({ error: 'Note not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, existingNote.equipment.officeId)

    // Check permissions - Users with canManageUsers permission can edit any note, other users can only edit their own notes
    const isOwner = permissions.canManageUsers === true
    if (!isOwner && existingNote.userId !== permissions.userId) {
      return NextResponse.json(
        { error: 'Forbidden: You can only edit your own notes' },
        { status: 403 }
      )
    }

    const updatedNote = await prisma.equipmentNote.update({
      where: { id: noteId },
      data: {
        note: note.trim(),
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
      entity: 'EquipmentNote',
      entityId: noteId,
      details: {
        equipmentId: params.id,
        equipmentTypeName: existingNote.equipment.equipmentType.name,
        officeId: existingNote.equipment.officeId,
        officeName: existingNote.equipment.office.name,
        note: updatedNote.note.substring(0, 100),
      },
    })

    return NextResponse.json(updatedNote)
  } catch (error: any) {
    console.error('Error updating equipment note:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to update note' },
      { status: 500 }
    )
  }
}


