import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createNotificationsForTrackingUsers } from '@/lib/notifications'
import { createAuditLog } from '@/lib/audit'

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.notes')

    const employee = await prisma.employee.findUnique({
      where: { id: params.id },
      include: {
        office: true,
      },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    const notes = await prisma.employeeNote.findMany({
      where: { employeeId: params.id },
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
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to fetch notes' },
      { status }
    )
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.notes')

    // Verify user exists first
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { id: true, name: true, username: true },
    })

    if (!user) {
      console.error(`User not found with ID: ${permissions.userId}`)
      return NextResponse.json(
        { error: 'User session invalid. Please log out and log back in.' },
        { status: 401 }
      )
    }

    const employee = await prisma.employee.findUnique({
      where: { id: params.id },
      include: {
        office: true,
      },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    const { note } = await req.json()

    if (!note || !note.trim()) {
      return NextResponse.json({ error: 'Note is required' }, { status: 400 })
    }

    const employeeNote = await prisma.employeeNote.create({
      data: {
        employeeId: params.id,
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
        employee: {
          select: {
            name: true,
          },
        },
      },
    })

    // Create notification for users tracking this employee
    // Get user name for notification
    const userName = user.name || user.username || 'Unknown User'
    
    await createNotificationsForTrackingUsers(employee.id, {
      type: 'EMPLOYEE_NOTE_ADDED',
      title: `Note Added for ${employee.name}`,
      message: `A note has been added for ${employee.name} by ${userName}`,
      entity: 'EmployeeNote',
      entityId: employeeNote.id,
      actorUserId: permissions.userId,
      actorName: userName,
      metadata: {
        employeeId: employee.id,
        officeId: employee.officeId,
      },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'EmployeeNote',
      entityId: employeeNote.id,
      details: { summary: `Added a note for ${employee.name}`, employeeId: employee.id, employeeName: employee.name, officeName: employee.office.name, noteLength: note.trim().length },
    })

    return NextResponse.json(employeeNote)
  } catch (error: any) {
    console.error('Error creating note:', error)
    console.error('Error details:', {
      code: error.code,
      meta: error.meta,
      message: error.message,
    })
    
    // Provide more specific error messages
    if (error.code === 'P2003') {
      const field = error.meta?.field_name || 'unknown'
      return NextResponse.json(
        { 
          error: `Foreign key constraint failed on ${field}. This usually means your session is stale. Please log out and log back in.` 
        },
        { status: 400 }
      )
    }
    
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to create note' },
      { status }
    )
  }
}
