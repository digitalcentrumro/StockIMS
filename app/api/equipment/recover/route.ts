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
import { formatPatternToRegex, getTicketFormat } from '@/lib/integrations'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { dateInputToUtc } from '@/lib/history-time'
import { selectRecoveryOperationPage } from '@/lib/recovery-operation-pagination'
import { pageInfo, parsePageParams } from '@/lib/server-pagination'

const recoverEquipmentSchema = z.object({
  employeeId: z.string(),
  equipmentIds: z.array(z.string()),
  recoveryType: z.enum(['office', 'employee']),
  officeId: z.string().optional(),
  toEmployeeId: z.string().optional(),
  offboardingTicket: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
})

const RECOVERY_INCLUDE = {
  equipment: { select: { assetTag: true, serialNumber: true, imei: true, equipmentType: { select: { name: true } } } },
  fromEmployee: { select: { id: true, name: true, office: { select: { name: true } } } },
  toOffice: { select: { name: true } },
  toEmployee: { select: { id: true, name: true, office: { select: { name: true } } } },
  recoveredBy: { select: { name: true, username: true } },
} satisfies Prisma.EquipmentRecoveryInclude

export async function GET(req: NextRequest) {
  try {
    const permissions = await requireAnyPermissionKey(['equipment.recover', 'audit.view'])
    const officeScope = officeScopeWhere(permissions)
    const searchParams = req.nextUrl.searchParams
    const { page, pageSize } = parsePageParams(searchParams, { defaultPageSize: 15, maxPageSize: 100 })
    const search = searchParams.get('search')?.trim()
    const employeeId = searchParams.get('employeeId') || undefined
    const recoveryType = searchParams.get('recoveryType') || undefined
    const officeIds = (searchParams.get('offices') || '').split(',').filter(Boolean)
    const dateFrom = searchParams.get('dateFrom')
    const dateTo = searchParams.get('dateTo')
    const timezoneOffset = Number(searchParams.get('timezoneOffset') || '0')
    const and: Prisma.EquipmentRecoveryWhereInput[] = []
    if (officeScope) and.push({ OR: [
      { fromEmployee: { officeId: officeScope } },
      { toOfficeId: officeScope },
      { toEmployee: { officeId: officeScope } },
    ] })
    if (officeIds.length) and.push({ OR: [
      { fromEmployee: { officeId: { in: officeIds } } },
      { toOfficeId: { in: officeIds } },
      { toEmployee: { officeId: { in: officeIds } } },
    ] })
    if (search) and.push({ OR: [
      { fromEmployee: { name: { contains: search, mode: 'insensitive' } } },
      { fromEmployee: { office: { name: { contains: search, mode: 'insensitive' } } } },
      { equipment: { equipmentType: { name: { contains: search, mode: 'insensitive' } } } },
      { equipment: { assetTag: { contains: search, mode: 'insensitive' } } },
      { equipment: { serialNumber: { contains: search, mode: 'insensitive' } } },
      { offboardingTicket: { contains: search, mode: 'insensitive' } },
      { recoveredBy: { is: { OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
      ] } } },
    ] })
    if (dateFrom) and.push({ recoveryDate: { gte: dateInputToUtc(dateFrom, timezoneOffset) } })
    if (dateTo) and.push({ recoveryDate: { lte: dateInputToUtc(dateTo, timezoneOffset, true) } })
    const where: Prisma.EquipmentRecoveryWhereInput = {
      ...(employeeId ? { fromEmployeeId: employeeId } : {}),
      ...(recoveryType ? {
        recoveryType: {
          in: recoveryType === 'office'
            ? ['office', 'OFFICE', 'repair', 'REPAIR']
            : [recoveryType, recoveryType.toUpperCase()],
        },
      } : {}),
      ...(and.length ? { AND: and } : {}),
    }
    // One recovery submission can contain several assets. Build the lightweight
    // operation index first, paginate those operations, and only hydrate the
    // assets belonging to the 15 visible operations. Paginating assets first
    // caused a 15-item API page to collapse into roughly six visible rows.
    const operationRows = await prisma.equipmentRecovery.findMany({
      where,
      select: {
        id: true,
        fromEmployeeId: true,
        recoveredById: true,
        recoveryDate: true,
        fromEmployee: { select: { officeId: true } },
        toOfficeId: true,
        toEmployee: { select: { officeId: true } },
      },
      orderBy: { recoveryDate: 'desc' },
    })
    const operationPage = selectRecoveryOperationPage(operationRows, page, pageSize)
    const visibleOperationIds = operationPage.recordIds
    const records = visibleOperationIds.length
      ? await prisma.equipmentRecovery.findMany({
          where: { id: { in: visibleOperationIds } },
          include: RECOVERY_INCLUDE,
          orderBy: { recoveryDate: 'desc' },
        })
      : []
    const totalOperations = operationPage.totalOperations
    const summaryOfficeIds = new Set(operationRows.flatMap((item) => [
      item.fromEmployee.officeId,
      item.toOfficeId,
      item.toEmployee?.officeId,
    ].filter((value): value is string => Boolean(value))))
    return NextResponse.json({
      items: records.map((record) => ({
        id: record.id,
        equipment: record.equipment,
        fromEmployee: record.fromEmployee,
        // Older enterprise QA datasets used uppercase OFFICE/EMPLOYEE and a
        // seed-only REPAIR value. Normalize them at the API boundary so those
        // rows resolve their stored destination without rewriting live data.
        recoveryType: record.recoveryType.toLowerCase() === 'employee' ? 'employee' : 'office',
        toOffice: record.toOffice,
        toEmployee: record.toEmployee,
        offboardingTicket: record.offboardingTicket,
        notes: record.notes,
        recoveryDate: record.recoveryDate,
        recoveredBy: record.recoveredBy?.name || record.recoveredBy?.username || 'System',
      })),
      pageInfo: pageInfo(page, pageSize, totalOperations),
      summary: {
        recoveries: totalOperations,
        items: operationRows.length,
        offices: summaryOfficeIds.size,
        latest: operationRows[0]?.recoveryDate || null,
      },
    })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch recovery history' },
      { status: 400 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.recover')
    const body = await req.json()
    const data = recoverEquipmentSchema.parse(body)
    const requestFormat = await getTicketFormat('request')
    const requestPattern = requestFormat ? formatPatternToRegex(requestFormat) : /^REQ-\d+$/

    // Get employee (can be active or former)
    const employee = await prisma.employee.findUnique({
      where: { id: data.employeeId },
      include: { office: true },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    // Offboarding ticket is required for former employees
    if (employee.endDate && !data.offboardingTicket) {
      return NextResponse.json(
        { error: 'Offboarding ticket is required for former employees' },
        { status: 400 }
      )
    }
    
    // Validate offboarding ticket format if provided
    if (data.offboardingTicket && !requestPattern.test(data.offboardingTicket)) {
      return NextResponse.json(
        { error: `Invalid request ticket format. Expected format: ${requestFormat || 'REQ-XXXX'}` },
        { status: 400 }
      )
    }

    requireOfficeAccess(permissions, employee.officeId)

    const results = []

    for (const equipmentId of data.equipmentIds) {
      // Get current assignment
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each recovery mutates assignment, equipment status, history, and audit records in order for a single asset.
      const assignment = await prisma.equipmentAssignment.findFirst({
        where: {
          equipmentId,
          employeeId: data.employeeId,
        },
        include: { equipment: { include: { equipmentType: true } } },
      })

      if (!assignment) {
        continue // Skip if not assigned to this employee
      }

      requireOfficeAccess(permissions, assignment.equipment.officeId)

      if (data.recoveryType === 'office') {
        // Recover to office stock
        if (!data.officeId) {
          return NextResponse.json(
            { error: 'Office ID required for office recovery' },
            { status: 400 }
          )
        }

        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Office permission is checked before mutating the current recovered asset.
        requireOfficeAccess(permissions, data.officeId)

        // Delete assignment
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The old assignment must be removed before this asset is returned to office stock.
        await prisma.equipmentAssignment.delete({
          where: { id: assignment.id },
        })

        // Update equipment status and office, create status history
        const oldStatus = assignment.equipment.status
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Destination office name is captured for the audit entry of this recovered asset.
        const office = await prisma.office.findUnique({
          where: { id: data.officeId },
          select: { name: true },
        })
        const employeeOfficeName = employee.office?.name || 'Unknown'
        const employeeOfficeNameOrNull = employee.office ? employeeOfficeName : null
        const destinationOfficeName = office?.name || 'Office'
        const destinationOfficeNameOrNull = office ? destinationOfficeName : null
        const recoveredEquipment = assignment.equipment
        const recoveredEquipmentTypeName = recoveredEquipment.equipmentType.name
        if (oldStatus !== 'IN_STOCK') {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Equipment status and status history must commit together for this recovered asset.
          await prisma.$transaction([
            prisma.equipment.update({
              where: { id: equipmentId },
              data: {
                status: 'IN_STOCK',
                officeId: data.officeId,
              },
            }),
            prisma.equipmentStatusHistory.create({
              data: {
                equipmentId,
                fromStatus: oldStatus,
                toStatus: 'IN_STOCK',
                reason: `Equipment recovered from ${employee.name} under ${employeeOfficeName} office to ${destinationOfficeName} Office Stock`,
                changedBy: permissions.userId,
              },
            }),
          ])
        } else {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- This asset still needs its office updated even when status is already IN_STOCK.
          await prisma.equipment.update({
            where: { id: equipmentId },
            data: {
              status: 'IN_STOCK',
              officeId: data.officeId,
            },
          })
        }
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Audit follows the completed office recovery mutation for this asset.
        await createAuditLog({
          userId: permissions.userId,
          action: 'RECOVER',
          entity: 'Equipment',
          entityId: equipmentId,
          details: {
            fromEmployeeId: data.employeeId,
            employeeName: employee.name,
            fromEmployeeName: employee.name,
            fromOfficeName: employeeOfficeNameOrNull,
            toOfficeId: data.officeId,
            toOfficeName: destinationOfficeNameOrNull,
            destinationName: destinationOfficeNameOrNull,
            equipmentTypeName: recoveredEquipmentTypeName,
            serialNumber: recoveredEquipment.serialNumber || null,
            offboardingTicket: data.offboardingTicket || null,
            notes: data.notes || null,
            recoveryType: 'office',
          },
        })
        // Structured recovery history keeps reporting page-at-a-time without
        // reparsing or scanning the audit ledger.
        await prisma.equipmentRecovery.create({
          data: {
            equipmentId,
            fromEmployeeId: data.employeeId,
            recoveryType: 'office',
            toOfficeId: data.officeId,
            offboardingTicket: data.offboardingTicket || null,
            notes: data.notes || null,
            recoveredById: permissions.userId,
          },
        })

        // Create notification for users tracking this employee
        // Get user name for notification
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Notification author is resolved after this asset recovery succeeds.
        const user = await prisma.user.findUnique({
          where: { id: permissions.userId },
          select: { name: true, username: true },
        })
        const userName = user?.name || user?.username || 'Unknown User'
        
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Notifications are emitted after the audit record for this recovered asset.
        await createNotificationsForTrackingUsers(employee.id, {
          type: 'EMPLOYEE_EQUIPMENT_RECOVERED',
          title: `Equipment Recovered from ${employee.name}`,
          message: `${recoveredEquipmentTypeName} recovered from ${employee.name} to office stock by ${userName}`,
          entity: 'Equipment',
          entityId: equipmentId,
          actorUserId: permissions.userId,
          actorName: userName,
          metadata: {
            employeeId: employee.id,
            officeId: data.officeId,
            recoveryType: 'office',
          },
        })
        await createAssetAlertNotifications({
          entity: 'Equipment',
          entityId: equipmentId,
          label: recoveredEquipmentTypeName,
          officeId: data.officeId,
          event: 'recovered',
          type: 'ASSET_RECOVERED',
          title: `Asset recovered: ${recoveredEquipmentTypeName}`,
          message: `${recoveredEquipmentTypeName} recovered from ${employee.name} to office stock by ${userName}`,
          actorUserId: permissions.userId,
          actorName: userName,
          metadata: {
            employeeId: employee.id,
            recoveryType: 'office',
          },
        })

        results.push({ equipmentId, status: 'recovered_to_office' })
      } else {
        // Recover to current employee (logistic/holding)
        if (!data.toEmployeeId) {
          return NextResponse.json(
            { error: 'Employee ID required for employee recovery' },
            { status: 400 }
          )
        }

        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Destination employee is validated before mutating this recovered asset.
        const toEmployee = await prisma.employee.findUnique({
          where: { id: data.toEmployeeId },
        })

        if (!toEmployee) {
          return NextResponse.json({ error: 'Destination employee not found' }, { status: 404 })
        }

        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Destination office permission is checked before mutating this recovered asset.
        requireOfficeAccess(permissions, toEmployee.officeId)

        // Delete old assignment
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The old assignment must be removed before creating the logistic recovery assignment.
        await prisma.equipmentAssignment.delete({
          where: { id: assignment.id },
        })

        // Create new assignment with logistic note
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The new assignment depends on deleting the old assignment for this asset.
        const newAssignment = await prisma.equipmentAssignment.create({
          data: {
            equipmentId,
            employeeId: data.toEmployeeId,
            requestTicket: data.offboardingTicket || null,
            notes: `Logistic recovery from ${employee.name}. ${data.notes || ''}`,
            assignedBy: permissions.userId,
          },
        })

        // Update equipment status and create status history
        const oldStatus = assignment.equipment.status
        if (oldStatus !== 'ASSIGNED') {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Equipment status and status history must commit together for this recovered asset.
          await prisma.$transaction([
            prisma.equipment.update({
              where: { id: equipmentId },
              data: {
                status: 'ASSIGNED',
                officeId: toEmployee.officeId,
              },
            }),
            prisma.equipmentStatusHistory.create({
              data: {
                equipmentId,
                fromStatus: oldStatus,
                toStatus: 'ASSIGNED',
                reason: `Recovered from ${employee.name} to ${toEmployee.name}`,
                changedBy: permissions.userId,
              },
            }),
          ])
        } else {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- This asset still needs its office updated even when status is already ASSIGNED.
          await prisma.equipment.update({
            where: { id: equipmentId },
            data: {
              status: 'ASSIGNED',
              officeId: toEmployee.officeId,
            },
          })
        }

        const sourceOfficeName = employee.office?.name || null
        const recoveredEquipment = assignment.equipment
        const recoveredEquipmentTypeName = recoveredEquipment.equipmentType.name
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Audit follows the completed employee recovery mutation for this asset.
        await createAuditLog({
          userId: permissions.userId,
          action: 'RECOVER',
          entity: 'Equipment',
          entityId: equipmentId,
          details: {
            fromEmployeeId: data.employeeId,
            employeeName: employee.name,
            fromEmployeeName: employee.name,
            fromOfficeName: sourceOfficeName,
            toEmployeeId: data.toEmployeeId,
            toEmployeeName: toEmployee.name,
            destinationName: toEmployee.name,
            equipmentTypeName: recoveredEquipmentTypeName,
            serialNumber: recoveredEquipment.serialNumber || null,
            offboardingTicket: data.offboardingTicket || null,
            notes: data.notes || null,
            recoveryType: 'employee',
            assignmentId: newAssignment.id,
          },
        })
        await prisma.equipmentRecovery.create({
          data: {
            equipmentId,
            fromEmployeeId: data.employeeId,
            recoveryType: 'employee',
            toEmployeeId: data.toEmployeeId,
            offboardingTicket: data.offboardingTicket || null,
            notes: data.notes || null,
            recoveredById: permissions.userId,
          },
        })

        // Create notifications for users tracking either employee
        // Get user name for notification
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Notification author is resolved after this asset recovery succeeds.
        const user = await prisma.user.findUnique({
          where: { id: permissions.userId },
          select: { name: true, username: true },
        })
        const userName = user?.name || user?.username || 'Unknown User'
        
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Notifications are emitted after the audit record for this recovered asset.
        await Promise.all([
          createNotificationsForTrackingUsers(employee.id, {
            type: 'EMPLOYEE_EQUIPMENT_RECOVERED',
            title: `Equipment Recovered from ${employee.name}`,
            message: `${recoveredEquipmentTypeName} recovered from ${employee.name} to ${toEmployee.name} by ${userName}`,
            entity: 'Equipment',
            entityId: equipmentId,
            actorUserId: permissions.userId,
            actorName: userName,
            metadata: {
              fromEmployeeId: employee.id,
              toEmployeeId: toEmployee.id,
              officeId: toEmployee.officeId,
              recoveryType: 'employee',
            },
          }),
          createNotificationsForTrackingUsers(toEmployee.id, {
            type: 'EMPLOYEE_EQUIPMENT_RECOVERED',
            title: `Equipment Recovered to ${toEmployee.name}`,
            message: `${recoveredEquipmentTypeName} recovered from ${employee.name} to ${toEmployee.name} by ${userName}`,
            entity: 'Equipment',
            entityId: equipmentId,
            actorUserId: permissions.userId,
            actorName: userName,
            metadata: {
              fromEmployeeId: employee.id,
              toEmployeeId: toEmployee.id,
              officeId: toEmployee.officeId,
              recoveryType: 'employee',
            },
          }),
          createAssetAlertNotifications({
            entity: 'Equipment',
            entityId: equipmentId,
            label: recoveredEquipmentTypeName,
            officeId: toEmployee.officeId,
            event: 'recovered',
            type: 'ASSET_RECOVERED',
            title: `Asset recovered: ${recoveredEquipmentTypeName}`,
            message: `${recoveredEquipmentTypeName} recovered from ${employee.name} to ${toEmployee.name} by ${userName}`,
            actorUserId: permissions.userId,
            actorName: userName,
            metadata: {
              fromEmployeeId: employee.id,
              toEmployeeId: toEmployee.id,
              recoveryType: 'employee',
            },
          }),
        ])

        results.push({ equipmentId, status: 'recovered_to_employee' })
      }
    }

    return NextResponse.json({ results }, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to recover equipment' },
      { status: 400 }
    )
  }
}
