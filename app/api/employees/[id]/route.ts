import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { getTicketFormat, formatPatternToRegex } from '@/lib/integrations'
import { createNewEmployeeNotifications, createNotificationsForTrackingUsers } from '@/lib/notifications'
import { normalizeOptionalNullableText } from '@/lib/optional-update'
import { chooseEmployeeLineManager } from '@/lib/employee-line-manager'
import { formatAuditDate } from '@/lib/audit-formatters'
import {
  deleteEmployeeAfterDocumentCleanup,
  EmployeeDocumentStorageCleanupError,
} from '@/lib/server/employee-document-cleanup'
import { z } from 'zod'

// Dynamic schema creation based on integration config
async function updateEmployeeSchema() {
  const [onboardingFormat, offboardingFormat] = await Promise.all([
    getTicketFormat('onboarding'),
    getTicketFormat('offboarding'),
  ])
  
  const onboardingPattern = onboardingFormat ? formatPatternToRegex(onboardingFormat) : /^REQ-\d+$/
  const offboardingPattern = offboardingFormat ? formatPatternToRegex(offboardingFormat) : /^REQ-\d+$/
  
  return z.object({
    name: z.string().min(1).optional(),
    jobTitle: z.string().min(1).optional(),
    department: z.preprocess(
      normalizeOptionalNullableText,
      z.string().max(255).nullable().optional()
    ),
    officeId: z.string().optional(),
    entity: z.preprocess(
      normalizeOptionalNullableText,
      z.string().nullable().optional()
    ),
    startDate: z.string().transform((str) => new Date(str)).optional(),
    endDate: z.string().transform((str) => new Date(str)).nullable().optional(),
    requestTicket: z.string().regex(onboardingPattern).optional().nullable(),
    offboardingTicket: z.string().regex(offboardingPattern).optional().nullable(),
    remoteWork: z.enum(['Yes', 'No', 'Hybrid']).optional().nullable(),
    lineManager: z.string().max(255).optional().nullable(),
  })
}

const EMPLOYEE_AUDIT_FIELD_LABELS: Record<string, string> = {
  name: 'Name',
  jobTitle: 'Job title',
  department: 'Department',
  officeId: 'Office',
  entity: 'Entity',
  startDate: 'Start date',
  endDate: 'End date',
  requestTicket: 'Onboarding ticket',
  offboardingTicket: 'Offboarding ticket',
  remoteWork: 'Remote work',
  lineManager: 'Line manager',
}

function auditDate(value: unknown) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toISOString().slice(0, 10)
}

function comparableEmployeeAuditValue(field: string, value: unknown) {
  if (field === 'startDate' || field === 'endDate') return auditDate(value)
  return value ?? null
}

function displayEmployeeAuditValue(field: string, value: unknown, officeName?: string | null) {
  if (field === 'officeId') return officeName || 'Unknown office'
  if (field === 'startDate' || field === 'endDate') return formatAuditDate(value) || 'Not set'
  if (value === null || value === undefined || value === '') return 'Not set'
  return String(value)
}

function parseHistoryAuditDetails(details: string | null) {
  try {
    return details ? JSON.parse(details) as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function historyAuditEngineer(audit: { user?: { name: string | null; username: string } | null; actorType: string } | undefined) {
  return audit?.user?.name || audit?.user?.username || (audit?.actorType === 'SYSTEM' ? 'System' : null)
}

function historyAuditUser(audit: { user?: { id: string; name: string | null; username: string; deletedAt: Date | null } | null } | undefined) {
  if (!audit?.user) return null
  return {
    id: audit.user.id,
    name: audit.user.name,
    username: audit.user.username,
    deletedAt: audit.user.deletedAt,
  }
}

function buildEmployeeAuditChanges(employee: any, updatedEmployee: any, updateData: Record<string, unknown>) {
  return Object.keys(updateData)
    .map((field) => {
      const previousValue = comparableEmployeeAuditValue(field, employee[field])
      const nextValue = comparableEmployeeAuditValue(field, updatedEmployee[field])
      if (previousValue === nextValue) return null

      return {
        field,
        label: EMPLOYEE_AUDIT_FIELD_LABELS[field] || field,
        from: displayEmployeeAuditValue(field, employee[field], employee.office?.name),
        to: displayEmployeeAuditValue(field, updatedEmployee[field], updatedEmployee.office?.name),
      }
    })
    .filter((change): change is { field: string; label: string; from: string; to: string } => change !== null)
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.view')

    const employee = await prisma.employee.findUnique({
      where: { id: params.id },
      include: {
        office: true,
        equipmentAssignments: {
          include: {
            equipment: {
              include: {
                equipmentType: {
                  include: {
                    equipmentCategory: true,
                  },
                },
                office: true,
                qrGroup: { select: { id: true, name: true, token: true } },
              },
            },
          },
          orderBy: {
            assignedDate: 'desc',
          },
        },
        accessoryAssignments: {
          include: { accessory: { include: { accessoryCategory: true, office: true } } },
          orderBy: { assignedAt: 'desc' },
        },
        transferHistoryFrom: {
          include: {
            equipment: {
              include: {
                equipmentType: {
                  include: {
                    equipmentCategory: true,
                  },
                },
              },
            },
            toEmployee: {
              include: {
                office: true,
              },
            },
          },
          orderBy: {
            transferDate: 'desc',
          },
        },
        transferHistoryTo: {
          include: {
            equipment: {
              include: {
                equipmentType: {
                  include: {
                    equipmentCategory: true,
                  },
                },
              },
            },
            fromEmployee: {
              include: {
                office: true,
              },
            },
          },
          orderBy: {
            transferDate: 'desc',
          },
        },
        licenseAssignments: {
          include: {
            assignedBy: { select: { id: true, name: true, username: true, deletedAt: true } },
            license: {
              include: {
                category: true,
                product: true,
              },
            },
          },
          orderBy: {
            assignedAt: 'desc',
          },
        },
      },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    const lineManagerCandidates = employee.lineManager?.trim()
      ? await prisma.employee.findMany({
          where: {
            id: { not: employee.id },
            OR: [
              { name: { equals: employee.lineManager.trim(), mode: 'insensitive' } },
              { name: { startsWith: `${employee.lineManager.trim()} `, mode: 'insensitive' } },
            ],
          },
          select: {
            id: true,
            name: true,
            officeId: true,
            entity: true,
            startDate: true,
            endDate: true,
          },
          take: 100,
        })
      : []
    const lineManagerEmployee = chooseEmployeeLineManager(employee, lineManagerCandidates)

    const transferIds = [
      ...employee.transferHistoryFrom.map((transfer) => transfer.id),
      ...employee.transferHistoryTo.map((transfer) => transfer.id),
    ]
    const accessoryIds = Array.from(new Set(employee.accessoryAssignments.map((assignment) => assignment.accessoryId)))
    const historyAudits = transferIds.length > 0 || accessoryIds.length > 0
      ? await prisma.auditLog.findMany({
          where: {
            OR: [
              ...(transferIds.length > 0 ? [{ entity: 'Transfer', entityId: { in: transferIds } }] : []),
              ...(accessoryIds.length > 0 ? [{ entity: 'InventoryAccessory', entityId: { in: accessoryIds } }] : []),
            ],
          },
          include: { user: { select: { id: true, name: true, username: true, deletedAt: true } } },
          orderBy: { createdAt: 'desc' },
        })
      : []

    const closestAccessoryAudit = (
      accessoryId: string,
      employeeId: string,
      date: Date | null,
      actions: string[],
      employeeFields: string[],
    ) => {
      if (!date) return undefined
      const actionSet = new Set(actions)
      return historyAudits
        .filter((audit) => {
          if (audit.entityId !== accessoryId || !actionSet.has(audit.action)) return false
          const details = parseHistoryAuditDetails(audit.details)
          return employeeFields.some((field) => details[field] === employeeId)
        })
        .sort((left, right) =>
          Math.abs(left.createdAt.getTime() - date.getTime()) - Math.abs(right.createdAt.getTime() - date.getTime()),
        )[0]
    }

    const operatorIds = Array.from(new Set(employee.equipmentAssignments.map((assignment) => assignment.assignedBy).filter((id): id is string => Boolean(id))))
    const operators = operatorIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: operatorIds } },
          select: { id: true, name: true, username: true, deletedAt: true },
        })
      : []
    const operatorMap = new Map(operators.map((operator) => [operator.id, operator]))
    const accessoryAssignmentHistory = employee.accessoryAssignments.map((assignment) => ({
      ...assignment,
      assignedBy: historyAuditEngineer(closestAccessoryAudit(
        assignment.accessoryId,
        assignment.employeeId,
        assignment.assignedAt,
        ['ASSIGN', 'TRANSFER'],
        ['employeeId', 'toEmployeeId'],
      )),
      assignedByUser: historyAuditUser(closestAccessoryAudit(
        assignment.accessoryId,
        assignment.employeeId,
        assignment.assignedAt,
        ['ASSIGN', 'TRANSFER'],
        ['employeeId', 'toEmployeeId'],
      )),
      returnedBy: historyAuditEngineer(closestAccessoryAudit(
        assignment.accessoryId,
        assignment.employeeId,
        assignment.returnedAt,
        ['RECOVER', 'TRANSFER'],
        ['employeeId', 'fromEmployeeId'],
      )),
      returnedByUser: historyAuditUser(closestAccessoryAudit(
        assignment.accessoryId,
        assignment.employeeId,
        assignment.returnedAt,
        ['RECOVER', 'TRANSFER'],
        ['employeeId', 'fromEmployeeId'],
      )),
    }))

    return NextResponse.json({
      ...employee,
      lineManagerEmployee,
      equipmentAssignments: employee.equipmentAssignments.map((assignment) => ({
        ...assignment,
        assignedBy: assignment.assignedBy ? operatorMap.get(assignment.assignedBy) || null : null,
      })),
      transferHistoryFrom: employee.transferHistoryFrom.map((transfer) => ({
        ...transfer,
        performedBy: historyAuditEngineer(historyAudits.find((audit) => audit.entity === 'Transfer' && audit.entityId === transfer.id)),
      })),
      transferHistoryTo: employee.transferHistoryTo.map((transfer) => ({
        ...transfer,
        performedBy: historyAuditEngineer(historyAudits.find((audit) => audit.entity === 'Transfer' && audit.entityId === transfer.id)),
      })),
      accessoryAssignments: accessoryAssignmentHistory.filter((assignment) => !assignment.returnedAt),
      accessoryAssignmentHistory,
    })
  } catch (error: any) {
    const status = error?.message?.startsWith('Forbidden')
      ? 403
      : error?.message === 'Unauthorized'
        ? 401
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to fetch employee' },
      { status }
    )
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const [permissions, body, schema] = await Promise.all([
      requirePermissionKey('employees.manage'),
      req.json(),
      updateEmployeeSchema(),
    ])
    const data = schema.parse(body)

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
    if (data.officeId && data.officeId !== employee.officeId) {
      requireOfficeAccess(permissions, data.officeId)
    }

    const updateData: any = {}
    if (data.name) updateData.name = data.name
    if (data.jobTitle) updateData.jobTitle = data.jobTitle
    if (data.department !== undefined) updateData.department = data.department
    if (data.officeId) updateData.officeId = data.officeId
    if (data.entity !== undefined) updateData.entity = data.entity
    if (data.startDate) updateData.startDate = data.startDate
    if (data.endDate !== undefined) updateData.endDate = data.endDate
    if (data.requestTicket !== undefined) updateData.requestTicket = data.requestTicket
    if (data.offboardingTicket !== undefined) updateData.offboardingTicket = data.offboardingTicket
    if (data.remoteWork !== undefined) updateData.remoteWork = data.remoteWork
    if (data.lineManager !== undefined) updateData.lineManager = data.lineManager

    const updatedEmployee = await prisma.employee.update({
      where: { id: params.id },
      data: updateData,
      include: {
        office: true,
        equipmentAssignments: {
          include: {
            equipment: {
              include: {
                equipmentType: true,
              },
            },
          },
        },
      },
    })

    const [user] = await Promise.all([
      prisma.user.findUnique({
        where: { id: permissions.userId },
        select: { name: true, username: true },
      }),
    ])
    const userName = user?.name || user?.username || 'Unknown User'
    const auditChanges = buildEmployeeAuditChanges(employee, updatedEmployee, updateData)

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Employee',
      entityId: params.id,
      details: {
        employeeId: employee.id,
        employeeName: updatedEmployee.name,
        previousEmployeeName: employee.name,
        officeId: updatedEmployee.officeId,
        officeName: updatedEmployee.office.name,
        changes: auditChanges,
        changedFields: auditChanges.map((change) => change.field),
      },
    })
    
    const wasDeactivated = !employee.endDate && updatedEmployee.endDate
    if (wasDeactivated) {
      await prisma.inventoryAccessory.updateMany({ where: { assignments: { some: { employeeId: employee.id, returnedAt: null } } }, data: { status: 'NEEDS_RETRIEVAL' } })
      await createNotificationsForTrackingUsers(employee.id, {
        type: 'EMPLOYEE_DEACTIVATED',
        title: `Employee Deactivated: ${updatedEmployee.name}`,
        message: `${updatedEmployee.name} has been deactivated by ${userName}`,
        entity: 'Employee',
        entityId: employee.id,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          officeId: updatedEmployee.officeId,
          changedFields: Object.keys(updateData),
        },
      })
      await createNewEmployeeNotifications({
        kind: 'offboard',
        employeeId: updatedEmployee.id,
        employeeName: updatedEmployee.name,
        officeId: updatedEmployee.officeId,
        actorUserId: permissions.userId,
        actorName: userName,
        message: `${updatedEmployee.name} has been offboarded by ${userName}`,
      })
    } else {
      await createNotificationsForTrackingUsers(employee.id, {
        type: 'EMPLOYEE_UPDATED',
        title: `Employee Updated: ${updatedEmployee.name}`,
        message: `${updatedEmployee.name}'s profile has been updated by ${userName}`,
        entity: 'Employee',
        entityId: employee.id,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          officeId: updatedEmployee.officeId,
          changedFields: Object.keys(updateData),
        },
      })
    }

    return NextResponse.json(updatedEmployee)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors }, { status: 400 })
    }
    const status = error?.message?.startsWith('Forbidden')
      ? 403
      : error?.message === 'Unauthorized'
        ? 401
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to update employee' },
      { status }
    )
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.delete')
    const employee = await prisma.employee.findUnique({
      where: { id: params.id },
      include: {
        office: true,
        _count: {
          select: {
            equipmentAssignments: true,
            licenseAssignments: true,
            accessoryAssignments: true,
            notes: true,
            documents: true,
          },
        },
        documents: {
          select: {
            filePath: true,
          },
        },
      },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    const deleteAuditDetails = {
      employeeId: employee.id,
      employeeName: employee.name,
      jobTitle: employee.jobTitle,
      officeId: employee.officeId,
      officeName: employee.office.name,
      entityName: employee.entity,
      status: employee.endDate ? 'Offboarded' : 'Active',
      startDate: auditDate(employee.startDate),
      endDate: auditDate(employee.endDate),
      assignmentCounts: {
        equipment: employee._count.equipmentAssignments,
        licenses: employee._count.licenseAssignments,
        accessories: employee._count.accessoryAssignments,
      },
      relatedRecords: {
        notes: employee._count.notes,
        documents: employee._count.documents,
      },
    }

    await deleteEmployeeAfterDocumentCleanup({
      filePaths: employee.documents.map((document) => document.filePath),
      deleteDatabaseRecords: () => prisma.$transaction([
        prisma.equipmentTransfer.deleteMany({
          where: { OR: [{ fromEmployeeId: params.id }, { toEmployeeId: params.id }] },
        }),
        prisma.employee.delete({
          where: { id: params.id },
        }),
        prisma.auditLog.create({
          data: {
            userId: permissions.userId,
            action: 'DELETE',
            entity: 'Employee',
            entityId: params.id,
            details: JSON.stringify(deleteAuditDetails),
          },
        }),
      ]),
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    if (error instanceof EmployeeDocumentStorageCleanupError) {
      console.error('Employee deletion stopped because document storage cleanup failed', {
        employeeId: params.id,
        failedObjectCount: error.failures.length,
        causes: error.failures.map((failure) =>
          failure.cause instanceof Error ? failure.cause.message : String(failure.cause)
        ),
      })
      return NextResponse.json(
        {
          error: 'Employee deletion could not complete because stored documents could not be removed. No employee data was deleted. Check storage availability and retry.',
        },
        { status: 503 }
      )
    }

    const status = error?.message?.startsWith('Forbidden')
      ? 403
      : error?.message === 'Unauthorized'
        ? 401
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to delete employee' },
      { status }
    )
  }
}
