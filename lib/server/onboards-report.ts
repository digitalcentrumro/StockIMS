import 'server-only'

import { hasGlobalOfficeAccess, officeScopeWhere, type UserPermissions } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { resolveReportEngineer, UNATTRIBUTED_REPORT_ENGINEER, type ReportEngineer } from '@/lib/report-engineer'
import { foldSearchText } from '@/lib/search-normalization'

function containsFoldedText(value: unknown, foldedNeedle: string) {
  return foldSearchText(value).includes(foldedNeedle)
}


export async function getOnboardsReport(searchParams: URLSearchParams, permissions: UserPermissions) {
  try {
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
    const equipmentCountMin = searchParams.get('equipmentCountMin') ? parseInt(searchParams.get('equipmentCountMin')!) : null
    const equipmentCountMax = searchParams.get('equipmentCountMax') ? parseInt(searchParams.get('equipmentCountMax')!) : null
    const licenseCountMin = searchParams.get('licenseCountMin') ? parseInt(searchParams.get('licenseCountMin')!) : null
    const licenseCountMax = searchParams.get('licenseCountMax') ? parseInt(searchParams.get('licenseCountMax')!) : null
    const onboardedBy = searchParams.get('onboardedBy') || ''

    // Build Prisma where clause for efficient database filtering
    const where: any = {}

    // Start date filter. Employee.startDate is required by the schema, so an
    // unfiltered report does not need a nullable-field predicate.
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

    const canPageInDatabase = !search
      && !jobTitle
      && equipmentCountMin === null
      && equipmentCountMax === null
      && licenseCountMin === null
      && licenseCountMax === null
      && !onboardedBy

    if (canPageInDatabase) {
      const [employees, total] = await Promise.all([
        prisma.employee.findMany({
          where,
          include: {
            office: { select: { id: true, name: true } },
            _count: { select: { equipmentAssignments: true, licenseAssignments: true } },
          },
          orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        prisma.employee.count({ where }),
      ])
      const auditLogs = employees.length > 0 ? await prisma.auditLog.findMany({
        where: { entity: 'Employee', action: 'CREATE', entityId: { in: employees.map((employee) => employee.id) } },
        include: { user: { select: { id: true, name: true, username: true } } },
        orderBy: { createdAt: 'asc' },
      }) : []
      const onboardedByMap = new Map<string, ReportEngineer>()
      auditLogs.forEach((log) => {
        if (log.entityId && !onboardedByMap.has(log.entityId)) {
          onboardedByMap.set(log.entityId, resolveReportEngineer(log))
        }
      })
      return {
        employees: employees.map((employee) => {
          const engineer = onboardedByMap.get(employee.id) ?? UNATTRIBUTED_REPORT_ENGINEER
          return {
            employeeId: employee.id,
            employeeName: employee.name,
            jobTitle: employee.jobTitle,
            office: employee.office,
            startDate: employee.startDate!.toISOString(),
            requestTicket: employee.requestTicket,
            equipmentCount: employee._count.equipmentAssignments,
            licenseCount: employee._count.licenseAssignments,
            onboardedBy: engineer.name,
            onboardedById: engineer.id,
            date: employee.startDate!.toISOString(),
          }
        }),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      }
    }

    // Check if we need to fetch audit logs (only if onboardedBy filter is specified)
    const needOnboardedByFilter = !!onboardedBy

    // Fetch employees with filters applied at database level
    // If we don't need onboardedBy filter, we can optimize by not fetching audit logs yet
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
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    })

    // Filter for employees with startDate (onboarded) - must be done in memory since Prisma doesn't support { not: null }
    let filteredEmployees = allEmployees.filter((e) => {
      // Only include employees with startDate (onboarded)
      if (!e.startDate) return false
      if (search && !containsFoldedText(e.name, foldedSearch)) return false
      if (jobTitle && !containsFoldedText(e.jobTitle, foldedJobTitle)) return false

      // Equipment count filters
      if (equipmentCountMin !== null && e._count.equipmentAssignments < equipmentCountMin) return false
      if (equipmentCountMax !== null && e._count.equipmentAssignments > equipmentCountMax) return false

      // License count filters
      if (licenseCountMin !== null && e._count.licenseAssignments < licenseCountMin) return false
      if (licenseCountMax !== null && e._count.licenseAssignments > licenseCountMax) return false

      return true
    })

    // Only fetch audit logs if we need the onboardedBy filter (before pagination)
    // If no filter, we'll fetch audit logs only for paginated results (after pagination)
    const onboardedByMap = new Map<string, ReportEngineer>()
    if (needOnboardedByFilter && filteredEmployees.length > 0) {
      const employeeIds = filteredEmployees.map((e) => e.id)

      // Fetch audit logs for CREATE actions on these employees
      const auditLogs = await prisma.auditLog.findMany({
        where: {
          entity: 'Employee',
          action: 'CREATE',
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
        orderBy: { createdAt: 'asc' },
      })

      // Create a map of employeeId -> onboardedBy user name
      auditLogs.forEach((log) => {
        if (log.entityId && !onboardedByMap.has(log.entityId)) {
          onboardedByMap.set(log.entityId, resolveReportEngineer(log))
        }
      })

      // Apply onboardedBy filter
      const onboardedByLower = foldSearchText(onboardedBy)
      filteredEmployees = filteredEmployees.filter((e) => {
        const engineer = onboardedByMap.get(e.id) ?? UNATTRIBUTED_REPORT_ENGINEER
        return containsFoldedText(engineer.name, onboardedByLower)
      })
    }

    // Calculate total before pagination
    const total = filteredEmployees.length

    // Apply pagination
    const employees = filteredEmployees.slice(skip, skip + limit)

    // If we didn't fetch audit logs yet (no onboardedBy filter), fetch them only for paginated results
    if (!needOnboardedByFilter && employees.length > 0) {
      const employeeIdsForPage = employees.map((e) => e.id)
      const auditLogs = await prisma.auditLog.findMany({
        where: {
          entity: 'Employee',
          action: 'CREATE',
          entityId: { in: employeeIdsForPage },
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
        orderBy: { createdAt: 'asc' },
      })

      auditLogs.forEach((log) => {
        if (log.entityId && !onboardedByMap.has(log.entityId)) {
          onboardedByMap.set(log.entityId, resolveReportEngineer(log))
        }
      })
    }

    // Transform employees to include onboardedBy (using the map we already created)
    const result = employees.map((employee) => {
      const engineer = onboardedByMap.get(employee.id) ?? UNATTRIBUTED_REPORT_ENGINEER
      return {
        employeeId: employee.id,
        employeeName: employee.name,
        jobTitle: employee.jobTitle,
        office: {
          id: employee.office.id,
          name: employee.office.name,
        },
        startDate: employee.startDate.toISOString(),
        requestTicket: employee.requestTicket,
        equipmentCount: employee._count.equipmentAssignments,
        licenseCount: employee._count.licenseAssignments,
        onboardedBy: engineer.name,
        onboardedById: engineer.id,
        date: employee.startDate.toISOString(),
      }
    })

    return {
      employees: result,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    }
  } catch (error: any) {
    console.error('Error fetching onboards:', error)
    throw error
  }
}
