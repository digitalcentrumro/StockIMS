import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { resolveReportEngineer, UNATTRIBUTED_REPORT_ENGINEER } from '@/lib/report-engineer'

const END_DATE_FIELDS = new Set(['endDate'])

function parseDetails(value: string | null) {
  if (!value) return {} as Record<string, any>
  try { return JSON.parse(value) as Record<string, any> } catch { return {} as Record<string, any> }
}

function changedFieldsIncludeEndDate(value: unknown) {
  if (Array.isArray(value)) return value.some((field) => END_DATE_FIELDS.has(String(field)))
  return typeof value === 'string' && value.includes('endDate')
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  try {
    const permissions = await requirePermissionKey('reports.view')
    const employee = await prisma.employee.findFirst({
      where: { id, officeId: officeScopeWhere(permissions) },
      include: {
        office: { select: { id: true, name: true } },
        equipmentAssignments: {
          include: { equipment: { include: { equipmentType: { select: { name: true, category: true } } } } },
          orderBy: { assignedDate: 'desc' },
        },
        licenseAssignments: {
          include: { license: { include: { category: { select: { name: true } } } } },
          orderBy: { assignedAt: 'desc' },
        },
      },
    })
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 })

    const updateLogs = await prisma.auditLog.findMany({
      where: { entity: 'Employee', action: 'UPDATE', entityId: employee.id },
      include: { user: { select: { id: true, name: true, username: true } } },
      orderBy: { createdAt: 'desc' },
      take: 250,
    })
    let offboardedBy = UNATTRIBUTED_REPORT_ENGINEER
    let offboardingDate: Date | null = null
    for (const log of updateLogs) {
      const details = parseDetails(log.details)
      const changedEndDate = details.endDate != null
        || changedFieldsIncludeEndDate(details.changedFields)
        || details.changes?.some((change: { field?: string; to?: unknown }) => change.field === 'endDate' && change.to !== 'Not set')
      if (changedEndDate) {
        offboardedBy = resolveReportEngineer(log)
        offboardingDate = log.createdAt
        break
      }
    }

    const equipmentMap = new Map(employee.equipmentAssignments.map((assignment) => [assignment.equipment.id, {
      id: assignment.equipment.id,
      type: assignment.equipment.equipmentType.name,
      assetTag: assignment.equipment.assetTag,
      serialNumber: assignment.equipment.serialNumber,
      imei: assignment.equipment.imei,
      assignmentDate: assignment.assignedDate.toISOString(),
      purchaseTicket: assignment.purchaseTicket,
    }]))
    const licenseMap = new Map(employee.licenseAssignments.map((assignment) => [assignment.license.id, {
      id: assignment.license.id,
      name: assignment.license.name,
      category: assignment.license.category.name,
      assignmentDate: assignment.assignedAt.toISOString(),
    }]))

    if (offboardingDate) {
      const windowStart = new Date(offboardingDate.getTime() - 10 * 60 * 1000)
      const windowEnd = new Date(offboardingDate.getTime() + 2 * 60 * 60 * 1000)
      const [transfers, recoverLogs, unassignLogs, assignLogs] = await Promise.all([
        prisma.equipmentTransfer.findMany({
          where: {
            fromEmployeeId: employee.id,
            OR: [
              { transferDate: { gte: windowStart, lte: windowEnd } },
              { createdAt: { gte: windowStart, lte: windowEnd } },
            ],
          },
          include: { equipment: { include: { equipmentType: { select: { name: true } } } } },
        }),
        prisma.auditLog.findMany({
          where: { entity: 'Equipment', action: 'RECOVER', createdAt: { gte: windowStart, lte: windowEnd }, details: { contains: employee.id } },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.auditLog.findMany({
          where: { entity: { in: ['Assignment', 'License'] }, action: 'UNASSIGN', createdAt: { gte: windowStart, lte: windowEnd }, details: { contains: employee.id } },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.auditLog.findMany({
          where: {
            entity: { in: ['Assignment', 'License'] },
            action: 'ASSIGN',
            createdAt: { gte: employee.startDate, lte: windowEnd },
            details: { contains: employee.id },
          },
          orderBy: { createdAt: 'asc' },
        }),
      ])

      const recoveredDetails = new Map<string, Record<string, any>>()
      for (const log of recoverLogs) {
        const details = parseDetails(log.details)
        if (log.entityId && details.fromEmployeeId === employee.id) recoveredDetails.set(log.entityId, details)
      }
      const unassignedLicenseIds = new Set<string>()
      for (const log of unassignLogs) {
        const details = parseDetails(log.details)
        if (details.employeeId === employee.id && details.licenseId) unassignedLicenseIds.add(details.licenseId)
      }
      const equipmentIds = new Set<string>([
        ...transfers.map((transfer) => transfer.equipmentId),
        ...recoveredDetails.keys(),
      ])
      const licenseIds = [...unassignedLicenseIds]
      const [recoveredEquipment, statusHistory, equipmentAssignments, recoveredLicenses, licenseAssignments] = await Promise.all([
        prisma.equipment.findMany({
          where: { id: { in: [...equipmentIds] } },
          include: { equipmentType: { select: { name: true } } },
        }),
        prisma.equipmentStatusHistory.findMany({
          where: { equipmentId: { in: [...equipmentIds] }, toStatus: 'ASSIGNED' },
          orderBy: { changedAt: 'asc' },
        }),
        prisma.equipmentAssignment.findMany({
          where: { equipmentId: { in: [...equipmentIds] } },
          orderBy: { assignedDate: 'asc' },
        }),
        prisma.license.findMany({
          where: { id: { in: licenseIds } },
          include: { category: { select: { name: true } } },
        }),
        prisma.licenseAssignment.findMany({
          where: { licenseId: { in: licenseIds }, employeeId: employee.id },
          orderBy: { assignedAt: 'asc' },
        }),
      ])

      const firstStatusByEquipment = new Map<string, Date>()
      for (const row of statusHistory) if (!firstStatusByEquipment.has(row.equipmentId)) firstStatusByEquipment.set(row.equipmentId, row.changedAt)
      const firstAssignmentByEquipment = new Map<string, typeof equipmentAssignments[number]>()
      for (const row of equipmentAssignments) if (!firstAssignmentByEquipment.has(row.equipmentId)) firstAssignmentByEquipment.set(row.equipmentId, row)
      const equipmentAssignAudit = new Map<string, Date>()
      const licenseAssignAudit = new Map<string, Date>()
      for (const log of assignLogs) {
        const details = parseDetails(log.details)
        if (details.employeeId !== employee.id) continue
        if (details.equipmentId && !equipmentAssignAudit.has(details.equipmentId)) equipmentAssignAudit.set(details.equipmentId, log.createdAt)
        if (details.licenseId && !licenseAssignAudit.has(details.licenseId)) licenseAssignAudit.set(details.licenseId, log.createdAt)
      }
      const equipmentById = new Map(recoveredEquipment.map((equipment) => [equipment.id, equipment]))
      for (const transfer of transfers) equipmentById.set(transfer.equipment.id, transfer.equipment)
      for (const equipmentId of equipmentIds) {
        if (equipmentMap.has(equipmentId)) continue
        const equipment = equipmentById.get(equipmentId)
        if (!equipment) continue
        const assignment = firstAssignmentByEquipment.get(equipmentId)
        const details = recoveredDetails.get(equipmentId)
        const assignmentDate = equipmentAssignAudit.get(equipmentId) || firstStatusByEquipment.get(equipmentId) || equipment.createdAt
        equipmentMap.set(equipmentId, {
          id: equipment.id,
          type: equipment.equipmentType.name,
          assetTag: equipment.assetTag,
          serialNumber: equipment.serialNumber,
          imei: equipment.imei,
          assignmentDate: assignmentDate.toISOString(),
          purchaseTicket: details?.purchaseTicket || assignment?.purchaseTicket || null,
        })
      }

      const licenseAssignmentById = new Map(licenseAssignments.map((assignment) => [assignment.licenseId, assignment]))
      for (const license of recoveredLicenses) {
        if (licenseMap.has(license.id)) continue
        const assignmentDate = licenseAssignmentById.get(license.id)?.assignedAt || licenseAssignAudit.get(license.id) || license.createdAt
        licenseMap.set(license.id, {
          id: license.id,
          name: license.name,
          category: license.category.name,
          assignmentDate: assignmentDate.toISOString(),
        })
      }
    }

    return NextResponse.json({
      employee: {
        id: employee.id,
        name: employee.name,
        jobTitle: employee.jobTitle,
        office: employee.office,
        startDate: employee.startDate.toISOString(),
        endDate: employee.endDate?.toISOString() || null,
        requestTicket: employee.requestTicket,
        offboardingTicket: employee.offboardingTicket,
        offboardedBy: offboardedBy.name,
        offboardedById: offboardedBy.id,
      },
      equipment: [...equipmentMap.values()],
      licenses: [...licenseMap.values()],
    })
  } catch (error: any) {
    console.error('Error fetching offboard details:', error)
    return NextResponse.json({ error: error.message || 'Failed to fetch offboard details' }, { status: 500 })
  }
}
