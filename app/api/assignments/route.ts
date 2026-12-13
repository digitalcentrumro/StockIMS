import { NextRequest, NextResponse } from 'next/server'
import {
  officeScopeWhere,
  requireAnyPermissionKey,
  requireOfficeAccess,
  requirePermissionKey,
} from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { getTicketFormat, formatPatternToRegex } from '@/lib/integrations'
import { createNotificationsForTrackingUsers } from '@/lib/notifications'
import { z } from 'zod'
import { pageResult, parsePageParams } from '@/lib/server-pagination'

// Dynamic schema creation based on integration config
async function createAssignmentSchema() {
  const [purchaseFormat, requestFormat] = await Promise.all([
    getTicketFormat('purchase'),
    getTicketFormat('request'),
  ])
  
  const purchasePattern = purchaseFormat ? formatPatternToRegex(purchaseFormat) : /^PUR-\d+$/
  const requestPattern = requestFormat ? formatPatternToRegex(requestFormat) : /^REQ-\d+$/
  
  return z.object({
    equipmentId: z.string(),
    employeeId: z.string(),
    purchaseTicket: z.string().regex(purchasePattern).optional().nullable(),
    requestTicket: z.string().regex(requestPattern).optional().nullable(),
    notes: z.string().optional().nullable(),
  })
}

export async function GET(req: NextRequest) {
  try {
    const permissions = await requireAnyPermissionKey(['equipment.assign', 'audit.view'])
    const searchParams = req.nextUrl.searchParams
    const employeeId = searchParams.get('employeeId')
    const equipmentId = searchParams.get('equipmentId')

    const where: any = {}
    if (employeeId) {
      const employee = await prisma.employee.findUnique({
        where: { id: employeeId },
        select: { officeId: true },
      })
      if (employee) requireOfficeAccess(permissions, employee.officeId)
      where.employeeId = employeeId
    }
    if (equipmentId) {
      const equipment = await prisma.equipment.findUnique({
        where: { id: equipmentId },
        select: { officeId: true },
      })
      if (equipment) requireOfficeAccess(permissions, equipment.officeId)
      where.equipmentId = equipmentId
    }

    const officeScope = officeScopeWhere(permissions)
    if (officeScope) {
      where.employee = { officeId: officeScope }
      where.equipment = { officeId: officeScope }
    }

    if (searchParams.get('view') === 'groups') {
      const { page, pageSize, skip } = parsePageParams(searchParams, { defaultPageSize: 15, maxPageSize: 50 })
      const officeIds = (searchParams.get('officeIds') || '').split(',').filter(Boolean)
      officeIds.forEach((id) => requireOfficeAccess(permissions, id))
      if (officeIds.length) where.employee = { ...(where.employee || {}), officeId: { in: officeIds } }
      const dateFrom = searchParams.get('dateFrom')
      const dateTo = searchParams.get('dateTo')
      if (dateFrom || dateTo) {
        where.assignedDate = {}
        if (dateFrom) where.assignedDate.gte = new Date(`${dateFrom}T00:00:00.000Z`)
        if (dateTo) where.assignedDate.lte = new Date(`${dateTo}T23:59:59.999Z`)
      }
      const search = searchParams.get('search')?.trim()
      const employeeWhere: any = { equipmentAssignments: { some: where } }
      if (search) {
        employeeWhere.AND = [{
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { jobTitle: { contains: search, mode: 'insensitive' } },
            { office: { name: { contains: search, mode: 'insensitive' } } },
            { equipmentAssignments: { some: { ...where, equipment: { OR: [
              { serialNumber: { contains: search, mode: 'insensitive' } },
              { assetTag: { contains: search, mode: 'insensitive' } },
              { equipmentType: { name: { contains: search, mode: 'insensitive' } } },
            ] } } } },
          ],
        }]
      }
      const [employees, totalGroups, totalAssignments, officeGroups, latest] = await Promise.all([
        prisma.employee.findMany({
          where: employeeWhere,
          skip,
          take: pageSize,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          include: {
            office: true,
            equipmentAssignments: {
              where,
              include: { equipment: { include: { equipmentType: true, office: true } } },
              orderBy: { assignedDate: 'desc' },
            },
          },
        }),
        prisma.employee.count({ where: employeeWhere }),
        prisma.equipmentAssignment.count({ where }),
        prisma.employee.groupBy({ by: ['officeId'], where: employeeWhere }),
        prisma.equipmentAssignment.aggregate({ where, _max: { assignedDate: true } }),
      ])
      const assignments = employees.flatMap((employee) => employee.equipmentAssignments.map((assignment) => ({
        ...assignment,
        employee: { ...employee, equipmentAssignments: undefined },
      })))
      const operatorIds = Array.from(new Set(assignments.map((assignment) => assignment.assignedBy).filter((id): id is string => Boolean(id))))
      const operators = operatorIds.length ? await prisma.user.findMany({ where: { id: { in: operatorIds } }, select: { id: true, name: true, username: true } }) : []
      const operatorMap = new Map(operators.map((operator) => [operator.id, operator]))
      const items = assignments.map((assignment) => ({ ...assignment, assignedBy: assignment.assignedBy ? operatorMap.get(assignment.assignedBy) || null : null }))
      return NextResponse.json(pageResult(items, page, pageSize, totalGroups, {
        summary: { totalAssignments, employeeGroups: totalGroups, officeCount: officeGroups.length, latest: latest._max.assignedDate },
      }))
    }

    const assignments = await prisma.equipmentAssignment.findMany({
      where,
      include: {
        equipment: {
          include: {
            equipmentType: true,
            office: true,
          },
        },
        employee: {
          include: {
            office: true,
          },
        },
      },
      orderBy: { assignedDate: 'desc' },
    })

    const operatorIds = Array.from(new Set(assignments.map((assignment) => assignment.assignedBy).filter((id): id is string => Boolean(id))))
    const operators = operatorIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: operatorIds } },
          select: { id: true, name: true, username: true },
        })
      : []
    const operatorMap = new Map(operators.map((operator) => [operator.id, operator]))

    return NextResponse.json(assignments.map((assignment) => ({
      ...assignment,
      assignedBy: assignment.assignedBy ? operatorMap.get(assignment.assignedBy) || null : null,
    })))
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch assignments' },
      { status: 403 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const [permissions, body, schema] = await Promise.all([
      requirePermissionKey('equipment.assign'),
      req.json(),
      createAssignmentSchema(),
    ])
    const data = schema.parse(body)

    // Get employee to check office
    const employee = await prisma.employee.findUnique({
      where: { id: data.employeeId },
      include: { office: true },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    // Get equipment
    const equipment = await prisma.equipment.findUnique({
      where: { id: data.equipmentId },
      include: {
        equipmentType: true,
        office: true,
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    // Create assignment
    const assignment = await prisma.equipmentAssignment.create({
      data: {
        equipmentId: data.equipmentId,
        employeeId: data.employeeId,
        purchaseTicket: data.purchaseTicket || null,
        requestTicket: data.requestTicket || null,
        notes: data.notes || null,
        assignedBy: permissions.userId,
      },
      include: {
        equipment: {
          include: {
            equipmentType: true,
          },
        },
        employee: true,
      },
    })

    // Update equipment status and create status history
    const oldStatus = equipment.status
    if (oldStatus !== 'ASSIGNED') {
      await prisma.$transaction([
        prisma.equipment.update({
          where: { id: data.equipmentId },
          data: { status: 'ASSIGNED' },
        }),
        prisma.equipmentStatusHistory.create({
          data: {
            equipmentId: data.equipmentId,
            fromStatus: oldStatus,
            toStatus: 'ASSIGNED',
            reason: `Equipment Assigned to ${employee.name} under ${employee.office.name} office`,
            changedBy: permissions.userId,
          },
        }),
      ])
    } else {
      await prisma.equipment.update({
        where: { id: data.equipmentId },
        data: { status: 'ASSIGNED' },
      })
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'ASSIGN',
      entity: 'Assignment',
      entityId: assignment.id,
      details: {
        equipmentId: data.equipmentId,
        equipmentTypeName: assignment.equipment.equipmentType.name,
        serialNumber: assignment.equipment.serialNumber || null,
        employeeId: data.employeeId,
        employeeName: employee.name,
        officeId: employee.officeId, // Store officeId for easier lookup
        officeName: employee.office.name,
        purchaseTicket: data.purchaseTicket,
        requestTicket: data.requestTicket,
      },
    })

    // Create notification for users tracking this employee
    // Get user name for notification
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'
    
    await createNotificationsForTrackingUsers(employee.id, {
      type: 'EMPLOYEE_EQUIPMENT_ASSIGNED',
      title: `Equipment Assigned to ${employee.name}`,
      message: `${assignment.equipment.equipmentType.name} assigned to ${employee.name} by ${userName}`,
      entity: 'Assignment',
      entityId: assignment.id,
      actorUserId: permissions.userId,
      actorName: userName,
      metadata: {
        employeeId: employee.id,
        officeId: employee.officeId,
        equipmentId: assignment.equipmentId,
      },
    })

    return NextResponse.json(assignment, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to create assignment' },
      { status: 400 }
    )
  }
}
