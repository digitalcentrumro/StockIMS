import { NextRequest, NextResponse } from 'next/server'
import { hasGlobalOfficeAccess, officeScopeWhere, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { foldSearchText } from '@/lib/search-normalization'
import { resolveReportEngineer, UNATTRIBUTED_REPORT_ENGINEER, type ReportEngineer } from '@/lib/report-engineer'

export const dynamic = 'force-dynamic'

const END_DATE_FIELDS = new Set(['endDate'])

function changedFieldsIncludeEndDate(value: unknown) {
  if (Array.isArray(value)) return value.some((field) => END_DATE_FIELDS.has(field))
  return typeof value === 'string' && value.indexOf('endDate') !== -1
}

function containsFoldedText(value: unknown, foldedNeedle: string) {
  return foldSearchText(value).includes(foldedNeedle)
}

async function countExtraEquipment(employeeId: string, offboardingDate?: Date | null) {
  if (!offboardingDate) return 0
  const offboardingStart = new Date(offboardingDate)
  offboardingStart.setMinutes(offboardingStart.getMinutes() - 10)
  const offboardingEnd = new Date(offboardingDate)
  offboardingEnd.setHours(offboardingEnd.getHours() + 2)

  const [transfers, recoverLogs] = await Promise.all([
    prisma.equipmentTransfer.count({
      where: {
        fromEmployeeId: employeeId,
        OR: [
          {
            transferDate: {
              gte: offboardingStart,
              lte: offboardingEnd,
            },
          },
          {
            createdAt: {
              gte: offboardingStart,
              lte: offboardingEnd,
            },
          },
        ],
      },
    }),
    prisma.auditLog.findMany({
      where: {
        entity: 'Equipment',
        action: 'RECOVER',
        createdAt: {
          gte: offboardingStart,
          lte: offboardingEnd,
        },
      },
    }),
  ])

  let recoverCount = 0
  for (const log of recoverLogs) {
    if (log.details) {
      try {
        const details = JSON.parse(log.details)
        if (details.fromEmployeeId === employeeId) {
          recoverCount++
        }
      } catch (e) {
        // Skip invalid JSON
      }
    }
  }

  return transfers + recoverCount
}

async function countExtraLicenses(employeeId: string, offboardingDate?: Date | null) {
  if (!offboardingDate) return 0
  const offboardingStart = new Date(offboardingDate)
  offboardingStart.setMinutes(offboardingStart.getMinutes() - 10)
  const offboardingEnd = new Date(offboardingDate)
  offboardingEnd.setHours(offboardingEnd.getHours() + 2)

  const unassignLogs = await prisma.auditLog.findMany({
    where: {
      entity: { in: ['Assignment', 'License'] },
      action: 'UNASSIGN',
      createdAt: {
        gte: offboardingStart,
        lte: offboardingEnd,
      },
    },
  })

  let unassignCount = 0
  for (const log of unassignLogs) {
    if (log.details) {
      try {
        const details = JSON.parse(log.details)
        if (details.employeeId === employeeId && details.licenseId) {
          unassignCount++
        }
      } catch (e) {
        // Skip invalid JSON
      }
    }
  }

  return unassignCount
}


export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('reports.view')
    const searchParams = req.nextUrl.searchParams
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'))
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '50')))
    const skip = (page - 1) * limit

    // Get filter parameters
    const search = searchParams.get('search') || ''
    const officeIds = searchParams.get('officeIds')?.split(',').filter(Boolean) || []
    const jobTitle = searchParams.get('jobTitle') || ''
    const foldedSearch = foldSearchText(search)
    const foldedJobTitle = foldSearchText(jobTitle)
    const startDateFrom = searchParams.get('startDateFrom') || ''
    const startDateTo = searchParams.get('startDateTo') || ''
    const endDateFrom = searchParams.get('endDateFrom') || ''
    const endDateTo = searchParams.get('endDateTo') || ''
    const equipmentCountMin = searchParams.get('equipmentCountMin') ? parseInt(searchParams.get('equipmentCountMin')!) : null
    const equipmentCountMax = searchParams.get('equipmentCountMax') ? parseInt(searchParams.get('equipmentCountMax')!) : null
    const licenseCountMin = searchParams.get('licenseCountMin') ? parseInt(searchParams.get('licenseCountMin')!) : null
    const licenseCountMax = searchParams.get('licenseCountMax') ? parseInt(searchParams.get('licenseCountMax')!) : null
    const offboardedBy = searchParams.get('offboardedBy') || ''

    // Build Prisma where clause for efficient database filtering
    const where: any = {}

    // End date filter - only employees with endDate (offboarded).
    if (endDateFrom || endDateTo) {
      where.endDate = {}
      if (endDateFrom) {
        where.endDate.gte = new Date(endDateFrom)
      }
      if (endDateTo) {
        const endDate = new Date(endDateTo)
        endDate.setHours(23, 59, 59, 999)
        where.endDate.lte = endDate
      }
    }
    // Office filter, constrained to offices assigned to the current user.
    const permittedOfficeIds = new Set(permissions.offices)
    const accessibleOfficeIds = hasGlobalOfficeAccess(permissions)
      ? officeIds
      : officeIds.length > 0
        ? officeIds.filter((officeId) => permittedOfficeIds.has(officeId))
        : permissions.offices
    where.officeId = officeIds.length > 0
      ? { in: accessibleOfficeIds }
      : officeScopeWhere(permissions)

    // Start date filters
    if (startDateFrom || startDateTo) {
      where.startDate = {}
      if (startDateFrom) {
        where.startDate.gte = new Date(startDateFrom)
      }
      if (startDateTo) {
        const endDate = new Date(startDateTo)
        endDate.setHours(23, 59, 59, 999)
        where.startDate.lte = endDate
      }
    }

    if (!endDateFrom && !endDateTo) {
      // Prisma 5.22 rejects `{ endDate: { not: null } }` for this generated
      // client. A top-level NOT predicate produces the intended IS NOT NULL.
      where.NOT = { endDate: null }
    }

    const canPageInDatabase = !search
      && !jobTitle
      && equipmentCountMin === null
      && equipmentCountMax === null
      && licenseCountMin === null
      && licenseCountMax === null
      && !offboardedBy

    if (canPageInDatabase) {
      const [employees, total] = await Promise.all([
        prisma.employee.findMany({
          where,
          include: {
            office: { select: { id: true, name: true } },
            _count: { select: { equipmentAssignments: true, licenseAssignments: true } },
          },
          orderBy: [{ endDate: 'desc' }, { updatedAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        prisma.employee.count({ where }),
      ])
      const auditLogs = employees.length > 0 ? await prisma.auditLog.findMany({
        where: { entity: 'Employee', action: 'UPDATE', entityId: { in: employees.map((employee) => employee.id) } },
        include: { user: { select: { id: true, name: true, username: true } } },
        orderBy: { createdAt: 'desc' },
      }) : []
      const offboardedByMap = new Map<string, ReportEngineer>()
      const offboardingDateMap = new Map<string, Date>()
      auditLogs.forEach((log) => {
        if (!log.entityId || !log.details || offboardingDateMap.has(log.entityId)) return
        try {
          const details = JSON.parse(log.details)
          const changedEndDate = details.endDate != null
            || changedFieldsIncludeEndDate(details.changedFields)
            || details.changes?.some((change: { field?: string; to?: unknown }) => change.field === 'endDate' && change.to !== 'Not set')
          if (changedEndDate) {
            offboardingDateMap.set(log.entityId, log.createdAt)
            offboardedByMap.set(log.entityId, resolveReportEngineer(log))
          }
        } catch {
          // Ignore malformed legacy audit details.
        }
      })
      const countRows = await Promise.all(employees.map(async (employee) => {
        const [extraEquipment, extraLicenses] = await Promise.all([
          countExtraEquipment(employee.id, offboardingDateMap.get(employee.id) || employee.endDate),
          countExtraLicenses(employee.id, offboardingDateMap.get(employee.id) || employee.endDate),
        ])
        return { employeeId: employee.id, equipmentCount: employee._count.equipmentAssignments + extraEquipment, licenseCount: employee._count.licenseAssignments + extraLicenses }
      }))
      const counts = new Map(countRows.map((row) => [row.employeeId, row]))
      return NextResponse.json({
        employees: employees.map((employee) => {
          const engineer = offboardedByMap.get(employee.id) ?? UNATTRIBUTED_REPORT_ENGINEER
          return {
            employeeId: employee.id,
            employeeName: employee.name,
            jobTitle: employee.jobTitle,
            office: employee.office,
            startDate: employee.startDate.toISOString(),
            endDate: employee.endDate!.toISOString(),
            requestTicket: employee.requestTicket,
            offboardingTicket: employee.offboardingTicket,
            equipmentCount: counts.get(employee.id)?.equipmentCount || 0,
            licenseCount: counts.get(employee.id)?.licenseCount || 0,
            offboardedBy: engineer.name,
            offboardedById: engineer.id,
            date: employee.endDate!.toISOString(),
          }
        }),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      })
    }

    // Fetch employees with filters applied at database level
    const allEmployees = await prisma.employee.findMany({
      where,
      include: {
        office: {
          select: {
            id: true,
            name: true,
          },
        },
        _count: {
          select: {
            equipmentAssignments: true,
            licenseAssignments: true,
          },
        },
      },
    })

    // Filter for employees with endDate (offboarded) - must be done in memory since Prisma doesn't support { not: null }
    let filteredEmployees = allEmployees.filter((e) => {
      // Only include employees with endDate (offboarded)
      if (!e.endDate) return false
      if (search && !containsFoldedText(e.name, foldedSearch)) return false
      if (jobTitle && !containsFoldedText(e.jobTitle, foldedJobTitle)) return false
      return true
    })

    // Get employee IDs to query audit logs for offboardedBy filter and sorting
    // We need audit logs for sorting by offboarding date, so we fetch for all filtered employees
    const employeeIds = filteredEmployees.map((e) => e.id)
    const needOffboardedByFilter = !!offboardedBy

    // Fetch audit logs for UPDATE actions on these employees
    // We need these for sorting by offboarding date, and optionally for offboardedBy filter
    const auditLogs = await prisma.auditLog.findMany({
      where: {
        entity: 'Employee',
        action: 'UPDATE',
        entityId: { in: employeeIds },
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            username: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    // Create a map of employeeId -> { offboardedBy, offboardingDate }
    // Check if the audit log details contain endDate to confirm it's an offboarding action
    // Use the most recent UPDATE log that set endDate
    const offboardedByMap = new Map<string, ReportEngineer>()
    const offboardingDateMap = new Map<string, Date>()
    auditLogs.forEach((log) => {
      if (log.entityId && log.details && !offboardingDateMap.has(log.entityId)) {
        try {
          const details = JSON.parse(log.details)
          // Check if endDate was set in this update
          const changedEndDate = details.endDate != null ||
            changedFieldsIncludeEndDate(details.changedFields) ||
            details.changes?.some((change: { field?: string; to?: unknown }) => change.field === 'endDate' && change.to !== 'Not set')
          if (changedEndDate) {
            offboardingDateMap.set(log.entityId, log.createdAt)
            if (needOffboardedByFilter) {
              offboardedByMap.set(log.entityId, resolveReportEngineer(log))
            }
          }
        } catch (e) {
          // Skip invalid JSON
        }
      }
    })

    // Populate offboardedByMap for all employees (even if filter not needed, for response data)
    if (!needOffboardedByFilter) {
      auditLogs.forEach((log) => {
        if (log.entityId && log.details && !offboardedByMap.has(log.entityId)) {
          try {
            const details = JSON.parse(log.details)
            const changedEndDate = details.endDate != null ||
              changedFieldsIncludeEndDate(details.changedFields) ||
              details.changes?.some((change: { field?: string; to?: unknown }) => change.field === 'endDate' && change.to !== 'Not set')
            if (changedEndDate) {
              offboardedByMap.set(log.entityId, resolveReportEngineer(log))
            }
          } catch (e) {
            // Skip invalid JSON
          }
        }
      })
    }

    // Apply offboardedBy filter if needed
    if (needOffboardedByFilter) {
      const offboardedByLower = foldSearchText(offboardedBy)
      filteredEmployees = filteredEmployees.filter((e) => {
        const engineer = offboardedByMap.get(e.id) ?? UNATTRIBUTED_REPORT_ENGINEER
        return containsFoldedText(engineer.name, offboardedByLower)
      })
    }

    // Sort by offboarding date (when endDate was set) descending (newest first) - MUST be done after all filters
    // If no offboarding date found, fall back to endDate
    filteredEmployees.sort((a, b) => {
      const aOffboardingDate = offboardingDateMap.get(a.id) || a.endDate
      const bOffboardingDate = offboardingDateMap.get(b.id) || b.endDate
      
      if (!aOffboardingDate || !bOffboardingDate) {
        if (!aOffboardingDate && !bOffboardingDate) return 0
        if (!aOffboardingDate) return 1
        if (!bOffboardingDate) return -1
      }
      return bOffboardingDate.getTime() - aOffboardingDate.getTime()
    })

    const equipmentCountsMap = new Map<string, number>()
    const licenseCountsMap = new Map<string, number>()

    const employeeCountResults = await Promise.all(
      filteredEmployees.map(async (employee) => {
        const offboardingDate = offboardingDateMap.get(employee.id)
        const [extraEquipment, extraLicenses] = await Promise.all([
          countExtraEquipment(employee.id, offboardingDate),
          countExtraLicenses(employee.id, offboardingDate),
        ])

        return {
          employeeId: employee.id,
          equipmentCount: employee._count.equipmentAssignments + extraEquipment,
          licenseCount: employee._count.licenseAssignments + extraLicenses,
        }
      })
    )

    for (const result of employeeCountResults) {
      equipmentCountsMap.set(result.employeeId, result.equipmentCount)
      licenseCountsMap.set(result.employeeId, result.licenseCount)
    }

    filteredEmployees = filteredEmployees.filter((employee) => {
      const equipmentCount = equipmentCountsMap.get(employee.id) || 0
      const licenseCount = licenseCountsMap.get(employee.id) || 0

      if (equipmentCountMin !== null && equipmentCount < equipmentCountMin) return false
      if (equipmentCountMax !== null && equipmentCount > equipmentCountMax) return false
      if (licenseCountMin !== null && licenseCount < licenseCountMin) return false
      if (licenseCountMax !== null && licenseCount > licenseCountMax) return false

      return true
    })

    const total = filteredEmployees.length
    const employees = filteredEmployees.slice(skip, skip + limit)

    // Ensure offboardedByMap is populated for all employees in the result (if not already populated)
    if (!needOffboardedByFilter) {
      // We already populated it above, but just in case, ensure all employees have entries
      employees.forEach((employee) => {
        if (!offboardedByMap.has(employee.id)) {
          offboardedByMap.set(employee.id, UNATTRIBUTED_REPORT_ENGINEER)
        }
      })
    }

    // Transform employees to include offboardedBy and correct counts
    const result = employees.map((employee) => {
      const engineer = offboardedByMap.get(employee.id) ?? UNATTRIBUTED_REPORT_ENGINEER
      return {
        employeeId: employee.id,
        employeeName: employee.name,
        jobTitle: employee.jobTitle,
        office: {
          id: employee.office.id,
          name: employee.office.name,
        },
        startDate: employee.startDate.toISOString(),
        endDate: employee.endDate?.toISOString(),
        requestTicket: employee.requestTicket,
        offboardingTicket: employee.offboardingTicket,
        equipmentCount: equipmentCountsMap.get(employee.id) || 0,
        licenseCount: licenseCountsMap.get(employee.id) || 0,
        offboardedBy: engineer.name,
        offboardedById: engineer.id,
        date: employee.endDate?.toISOString() || '',
      }
    })

    return NextResponse.json({
      employees: result,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    })
  } catch (error: any) {
    console.error('Error fetching offboards:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to fetch offboards history' },
      { status: 500 }
    )
  }
}
