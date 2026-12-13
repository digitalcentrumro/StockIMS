import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'

// Ensure prisma is available
if (!prisma) {
  console.error('Prisma client is not initialized')
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.track')

    // Verify user exists in database
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
    })

    if (!user) {
      console.error(`[TRACK] User not found in database. Session userId: ${permissions.userId}, Role: ${permissions.role}`)
      return NextResponse.json({ error: 'User not found. Please log out and log back in.' }, { status: 404 })
    }

    // Check if employee exists
    const employee = await prisma.employee.findUnique({
      where: { id: params.id },
      select: { id: true, name: true, officeId: true, office: { select: { name: true } } },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    // Check if already tracking
    const existing = await prisma.employeeTracking.findUnique({
      where: {
        userId_employeeId: {
          userId: permissions.userId,
          employeeId: params.id,
        },
      },
    })

    if (existing) {
      return NextResponse.json({ error: 'Already tracking this employee' }, { status: 400 })
    }

    // Create tracking record
    const tracking = await prisma.employeeTracking.create({
      data: {
        userId: permissions.userId,
        employeeId: params.id,
      },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'TRACK',
      entity: 'Employee',
      entityId: employee.id,
      details: { summary: `Started tracking ${employee.name}`, employeeName: employee.name, officeName: employee.office.name },
    })

    return NextResponse.json(tracking, { status: 201 })
  } catch (error: any) {
    console.error('Error tracking employee:', error)
    
    // Provide more detailed error message for foreign key violations
    if (error.code === 'P2003') {
      const fieldName = error.meta?.field_name || 'foreign key'
      return NextResponse.json(
        { error: `Foreign key constraint violation: ${fieldName}. Please ensure the user and employee exist.` },
        { status: 400 }
      )
    }
    
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to track employee' },
      { status }
    )
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.track')

    const employee = await prisma.employee.findUnique({
      where: { id: params.id },
      select: { id: true, name: true, officeId: true, office: { select: { name: true } } },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    // Delete tracking record
    await prisma.employeeTracking.delete({
      where: {
        userId_employeeId: {
          userId: permissions.userId,
          employeeId: params.id,
        },
      },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'UNTRACK',
      entity: 'Employee',
      entityId: employee.id,
      details: { summary: `Stopped tracking ${employee.name}`, employeeName: employee.name, officeName: employee.office.name },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Error untracking employee:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to untrack employee' },
      { status }
    )
  }
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.track')

    const employee = await prisma.employee.findUnique({
      where: { id: params.id },
      select: { id: true, officeId: true },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    // Check if user is tracking this employee
    const tracking = await prisma.employeeTracking.findUnique({
      where: {
        userId_employeeId: {
          userId: permissions.userId,
          employeeId: params.id,
        },
      },
    })

    return NextResponse.json({ isTracking: !!tracking })
  } catch (error: any) {
    console.error('Error checking tracking status:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to check tracking status' },
      { status }
    )
  }
}
