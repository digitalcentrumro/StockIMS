import { NextRequest, NextResponse } from 'next/server'
import {
  officeScopeWhere,
  requireAnyPermissionKey,
  requireOfficeAccess,
  requirePermissionKey,
} from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { createAssetAlertNotifications, createNotificationsForTrackingUsers } from '@/lib/notifications'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { dateInputToUtc } from '@/lib/history-time'
import { pageInfo, parsePageParams } from '@/lib/server-pagination'

const createTransferSchema = z.object({
  equipmentId: z.string(),
  fromEmployeeId: z.string(),
  toEmployeeId: z.string(),
  notes: z.string().optional().nullable(),
  relatedJiraTicket: z.string().optional().nullable(),
})

export async function GET(req: NextRequest) {
  try {
    const permissions = await requireAnyPermissionKey(['equipment.transfer', 'audit.view'])
    const searchParams = req.nextUrl.searchParams
    const equipmentId = searchParams.get('equipmentId')
    const paged = searchParams.get('paged') === 'true'

    const where: Prisma.EquipmentTransferWhereInput = {}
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
      where.AND = [
        { equipment: { officeId: officeScope } },
        { fromEmployee: { officeId: officeScope } },
        { toEmployee: { officeId: officeScope } },
      ]
    }
    if (paged) {
      const search = searchParams.get('search')?.trim()
      const officeIds = (searchParams.get('offices') || '').split(',').filter(Boolean)
      const dateFrom = searchParams.get('dateFrom')
      const dateTo = searchParams.get('dateTo')
      const timezoneOffset = Number(searchParams.get('timezoneOffset') || '0')
      const filters: Prisma.EquipmentTransferWhereInput[] = []
      if (search) filters.push({ OR: [
        { fromEmployee: { name: { contains: search, mode: 'insensitive' } } },
        { toEmployee: { name: { contains: search, mode: 'insensitive' } } },
        { fromEmployee: { office: { name: { contains: search, mode: 'insensitive' } } } },
        { toEmployee: { office: { name: { contains: search, mode: 'insensitive' } } } },
        { equipment: { equipmentType: { name: { contains: search, mode: 'insensitive' } } } },
        { equipment: { assetTag: { contains: search, mode: 'insensitive' } } },
        { equipment: { serialNumber: { contains: search, mode: 'insensitive' } } },
      ] })
      if (officeIds.length) filters.push({ OR: [
        { fromEmployee: { officeId: { in: officeIds } } },
        { toEmployee: { officeId: { in: officeIds } } },
      ] })
      if (dateFrom) filters.push({ transferDate: { gte: dateInputToUtc(dateFrom, timezoneOffset) } })
      if (dateTo) filters.push({ transferDate: { lte: dateInputToUtc(dateTo, timezoneOffset, true) } })
      where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), ...filters]
    }

    const pagination = parsePageParams(searchParams, { defaultPageSize: 15, maxPageSize: 100 })
    const [transfers, totalItems] = await Promise.all([prisma.equipmentTransfer.findMany({
      where,
      include: {
        equipment: {
          include: {
            equipmentType: true,
          },
        },
        fromEmployee: {
          select: {
            id: true,
            name: true,
            officeId: true,
            office: {
              select: {
                name: true,
              },
            },
          },
        },
        toEmployee: {
          select: {
            id: true,
            name: true,
            officeId: true,
            office: {
              select: {
                name: true,
              },
            },
          },
        },
      },
      orderBy: [{ transferDate: 'desc' }, { id: 'desc' }],
      ...(paged ? { skip: pagination.skip, take: pagination.pageSize } : {}),
    }), paged ? prisma.equipmentTransfer.count({ where }) : Promise.resolve(0)])

    const actorLogs = paged && transfers.length
      ? await prisma.auditLog.findMany({
          where: { action: 'TRANSFER', entity: 'Transfer', entityId: { in: transfers.map(({ id }) => id) } },
          select: { entityId: true, actorType: true, user: { select: { name: true, username: true } } },
        })
      : []
    const actors = new Map(actorLogs.map((log) => [
      log.entityId,
      log.actorType === 'SYSTEM' ? 'System' : log.user?.name || log.user?.username || 'Unknown',
    ]))

    for (const transfer of transfers) {
      requireOfficeAccess(permissions, transfer.equipment.officeId)
      requireOfficeAccess(permissions, transfer.fromEmployee.officeId)
      requireOfficeAccess(permissions, transfer.toEmployee.officeId)
    }

    if (paged) {
      const [latest, officeGroups] = await Promise.all([
        prisma.equipmentTransfer.findFirst({ where, orderBy: { transferDate: 'desc' }, select: { transferDate: true } }),
        prisma.equipmentTransfer.findMany({ where, select: { fromEmployee: { select: { officeId: true } }, toEmployee: { select: { officeId: true } } }, take: 1000 }),
      ])
      return NextResponse.json({
        items: transfers.map((transfer) => ({ ...transfer, transferredBy: actors.get(transfer.id) })),
        pageInfo: pageInfo(pagination.page, pagination.pageSize, totalItems),
        summary: {
          transfers: totalItems,
          items: totalItems,
          offices: new Set(officeGroups.flatMap((item) => [item.fromEmployee.officeId, item.toEmployee.officeId])).size,
          latest: latest?.transferDate || null,
        },
      })
    }
    return NextResponse.json(transfers)
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch transfers' },
      { status: 403 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.transfer')
    const body = await req.json()
    const data = createTransferSchema.parse(body)

    // Get employees to check offices
    const [fromEmployee, toEmployee] = await Promise.all([
      prisma.employee.findUnique({ where: { id: data.fromEmployeeId }, include: { office: true } }),
      prisma.employee.findUnique({ where: { id: data.toEmployeeId }, include: { office: true } }),
    ])

    if (!fromEmployee || !toEmployee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, fromEmployee.officeId)
    requireOfficeAccess(permissions, toEmployee.officeId)

    const equipment = await prisma.equipment.findUnique({
      where: { id: data.equipmentId },
      select: { officeId: true },
    })
    if (equipment) requireOfficeAccess(permissions, equipment.officeId)

    // Get current assignment
    const currentAssignment = await prisma.equipmentAssignment.findFirst({
      where: {
        equipmentId: data.equipmentId,
        employeeId: data.fromEmployeeId,
      },
    })

    if (!currentAssignment) {
      return NextResponse.json(
        { error: 'Equipment not assigned to source employee' },
        { status: 400 }
      )
    }

    // A completed employee-to-employee transfer is still an active assignment.
    // Keep the transfer record, assignment owner, equipment office, and status in
    // one transaction so no observer can see a partially moved asset.
    const transfer = await prisma.$transaction(async (transaction) => {
      const createdTransfer = await transaction.equipmentTransfer.create({
        data: {
          equipmentId: data.equipmentId,
          fromEmployeeId: data.fromEmployeeId,
          toEmployeeId: data.toEmployeeId,
          notes: data.notes || null,
        },
        include: {
          equipment: {
            include: {
              equipmentType: true,
            },
          },
          fromEmployee: true,
          toEmployee: true,
        },
      })

      await transaction.equipmentAssignment.update({
        where: { id: currentAssignment.id },
        data: {
          employeeId: data.toEmployeeId,
          assignedDate: new Date(),
          assignedBy: permissions.userId,
        },
      })

      const oldStatus = createdTransfer.equipment.status
      await transaction.equipment.update({
        where: { id: data.equipmentId },
        data: {
          status: 'ASSIGNED',
          officeId: toEmployee.officeId,
        },
      })

      if (oldStatus !== 'ASSIGNED') {
        await transaction.equipmentStatusHistory.create({
          data: {
            equipmentId: data.equipmentId,
            fromStatus: oldStatus,
            toStatus: 'ASSIGNED',
            reason: `Transferred from ${fromEmployee.name} to ${toEmployee.name} and assigned to destination`,
            changedBy: permissions.userId,
          },
        })
      }

      return createdTransfer
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'TRANSFER',
      entity: 'Transfer',
      entityId: transfer.id,
      details: {
        equipmentId: data.equipmentId,
        equipmentTypeName: transfer.equipment.equipmentType.name,
        equipmentDisplayName: transfer.equipment.assetTag
          ? `${transfer.equipment.equipmentType.name} (${transfer.equipment.assetTag})`
          : transfer.equipment.equipmentType.name,
        assetTag: transfer.equipment.assetTag || null,
        serialNumber: transfer.equipment.serialNumber || null,
        imei: transfer.equipment.imei || null,
        equipmentCount: 1,
        fromEmployeeId: data.fromEmployeeId,
        fromEmployeeName: fromEmployee.name,
        fromOfficeName: fromEmployee.office.name,
        toEmployeeId: data.toEmployeeId,
        toEmployeeName: toEmployee.name,
        toOfficeName: toEmployee.office.name,
        relatedJiraTicket: data.relatedJiraTicket || null,
      },
    })

    // Create notifications for users tracking either employee
    // Get user name for notification
    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'
    
    await Promise.all([
      createNotificationsForTrackingUsers(fromEmployee.id, {
        type: 'EMPLOYEE_EQUIPMENT_TRANSFERRED',
        title: `Equipment Transferred from ${fromEmployee.name} by ${userName}`,
        message: `${transfer.equipment.equipmentType.name} transferred from ${fromEmployee.name} to ${toEmployee.name} by ${userName}`,
        entity: 'Transfer',
        entityId: transfer.id,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          equipmentId: data.equipmentId,
          fromEmployeeId: fromEmployee.id,
          toEmployeeId: toEmployee.id,
          fromOfficeId: fromEmployee.officeId,
          toOfficeId: toEmployee.officeId,
        },
      }),
      createNotificationsForTrackingUsers(toEmployee.id, {
        type: 'EMPLOYEE_EQUIPMENT_TRANSFERRED',
        title: `Equipment Transferred to ${toEmployee.name} by ${userName}`,
        message: `${transfer.equipment.equipmentType.name} transferred from ${fromEmployee.name} to ${toEmployee.name} by ${userName}`,
        entity: 'Transfer',
        entityId: transfer.id,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          equipmentId: data.equipmentId,
          fromEmployeeId: fromEmployee.id,
          toEmployeeId: toEmployee.id,
          fromOfficeId: fromEmployee.officeId,
          toOfficeId: toEmployee.officeId,
        },
      }),
      createAssetAlertNotifications({
        entity: 'Equipment',
        entityId: data.equipmentId,
        label: transfer.equipment.equipmentType.name,
        officeId: toEmployee.officeId,
        event: 'transfers',
        type: 'ASSET_TRANSFERRED',
        title: `Asset transferred: ${transfer.equipment.equipmentType.name}`,
        message: `${transfer.equipment.equipmentType.name} transferred from ${fromEmployee.name} to ${toEmployee.name} by ${userName}`,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          transferId: transfer.id,
          fromEmployeeId: fromEmployee.id,
          toEmployeeId: toEmployee.id,
          fromOfficeId: fromEmployee.officeId,
          toOfficeId: toEmployee.officeId,
        },
      }),
    ])

    return NextResponse.json(transfer, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to create transfer' },
      { status: 400 }
    )
  }
}
