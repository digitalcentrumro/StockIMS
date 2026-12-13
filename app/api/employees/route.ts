import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { checkRateLimit, getClientIp } from '@/lib/security'
import { getTicketFormat, formatPatternToRegex } from '@/lib/integrations'
import { z } from 'zod'
import { pageResult, parsePageParams } from '@/lib/server-pagination'
import { foldSearchText } from '@/lib/search-normalization'

const EMPLOYEE_DIRECTORY_INCLUDE = {
  office: true,
  equipmentAssignments: {
    select: {
      id: true,
      equipment: { select: { id: true, assetTag: true, equipmentType: { select: { name: true } } } },
    },
  },
} as const

// Dynamic schema creation based on integration config
async function createEmployeeSchema() {
  const [onboardingFormat, offboardingFormat] = await Promise.all([
    getTicketFormat('onboarding'),
    getTicketFormat('offboarding'),
  ])
  
  const onboardingPattern = onboardingFormat ? formatPatternToRegex(onboardingFormat) : /^REQ-\d+$/
  const offboardingPattern = offboardingFormat ? formatPatternToRegex(offboardingFormat) : /^REQ-\d+$/
  
  return z.object({
    name: z.string().min(1),
    jobTitle: z.string().min(1),
    department: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? null : val),
      z.string().max(255).nullable().optional()
    ),
    officeId: z.string(),
    entity: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? null : val),
      z.string().nullable().optional()
    ),
    startDate: z.string().transform((str) => new Date(str)),
    endDate: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? null : val),
      z.string().transform((str) => {
        if (!str || !str.trim()) return null
        const date = new Date(str)
        return isNaN(date.getTime()) ? null : date
      }).nullable().optional()
    ),
    requestTicket: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? null : val),
      z.string().regex(onboardingPattern).nullable().optional()
    ),
    offboardingTicket: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? null : val),
      z.string().regex(offboardingPattern).nullable().optional()
    ),
  })
}

export async function GET(req: NextRequest) {
  try {
    // Rate limiting
    const ip = getClientIp(req)
    const rateLimit = checkRateLimit(`employees:${ip}`, 600, 60000)
    
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        { 
          status: 429,
          headers: {
            'Retry-After': String(Math.ceil((rateLimit.resetTime - Date.now()) / 1000)),
          }
        }
      )
    }

    const permissions = await requirePermissionKey('employees.view')
    const searchParams = req.nextUrl.searchParams
    const officeId = searchParams.get('officeId')
    
    const where: any = {}
    if (officeId) {
      requireOfficeAccess(permissions, officeId)
      where.officeId = officeId
    } else {
      const officeScope = officeScopeWhere(permissions)
      if (officeScope) where.officeId = officeScope
    }

    // The directory contract is always server paginated. Keeping filtering and
    // summary work here prevents large tenants from downloading every employee.
    const { page: requestedPage, pageSize, skip: requestedSkip } = parsePageParams(searchParams, { defaultPageSize: 15, maxPageSize: 100 })
    const search = foldSearchText(searchParams.get('search') || '')
    const officeIds = searchParams.getAll('officeId').concat(
      (searchParams.get('officeIds') || '').split(',').filter(Boolean),
    )
    if (officeIds.length) {
      officeIds.forEach((id) => requireOfficeAccess(permissions, id))
      where.officeId = { in: Array.from(new Set(officeIds)) }
    }
    if (search) where.searchText = { contains: search }
    const jobTitle = searchParams.get('jobTitle')?.trim()
    if (jobTitle) where.jobTitle = { contains: jobTitle, mode: 'insensitive' }
    const status = searchParams.get('status') || 'all'
    const trackedOnly = searchParams.get('tracked') === 'true'
    const dateFilters: Array<Record<string, Date>> = []
    const addDate = (field: 'startDate' | 'endDate', key: 'gte' | 'lte', value: string | null) => {
      if (!value) return
      const parsed = new Date(value)
      if (!Number.isNaN(parsed.getTime())) dateFilters.push({ [field]: { [key]: parsed } } as any)
    }
    addDate('startDate', 'gte', searchParams.get('startDateFrom'))
    addDate('startDate', 'lte', searchParams.get('startDateTo'))
    addDate('endDate', 'gte', searchParams.get('endDateFrom'))
    addDate('endDate', 'lte', searchParams.get('endDateTo'))
    if (dateFilters.length) where.AND = [...(where.AND || []), ...dateFilters]

    // Keep the status and tracked-tab filters separate from the shared
    // directory scope. The tab badges must remain stable while the selected
    // tab changes, while the page and overview still reflect the active tab.
    const baseWhere = { ...where, ...(where.AND ? { AND: [...where.AND] } : {}) }
    if (status === 'active') where.endDate = null
    if (status === 'inactive') where.endDate = { not: null }
    if (trackedOnly) where.tracking = { some: { userId: permissions.userId } }

    const activeWhere = { ...where, AND: [...(where.AND || []), { endDate: null }] }
    const formerWhere = { ...where, AND: [...(where.AND || []), { endDate: { not: null } }] }
    const baseActiveWhere = { ...baseWhere, AND: [...(baseWhere.AND || []), { endDate: null }] }
    const baseFormerWhere = { ...baseWhere, AND: [...(baseWhere.AND || []), { endDate: { not: null } }] }
    const trackedWhere = { ...baseWhere, tracking: { some: { userId: permissions.userId } } }
    const [
      employeesPage,
      totalItems,
      active,
      former,
      allEmployees,
      allActive,
      allFormer,
      trackedEmployees,
      statsEmployees,
      equipmentAssignments,
      accessoryAssignments,
      licenseAssignments,
    ] = await Promise.all([
      prisma.employee.findMany({
        where,
        skip: requestedSkip,
        take: pageSize,
        include: EMPLOYEE_DIRECTORY_INCLUDE,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      prisma.employee.count({ where }),
      prisma.employee.count({ where: activeWhere }),
      prisma.employee.count({ where: formerWhere }),
      prisma.employee.count({ where: baseWhere }),
      prisma.employee.count({ where: baseActiveWhere }),
      prisma.employee.count({ where: baseFormerWhere }),
      prisma.employee.count({ where: trackedWhere }),
      prisma.employee.findMany({
        where,
        select: {
          id: true,
          endDate: true,
          remoteWork: true,
          office: { select: { id: true, name: true } },
        },
      }),
      prisma.equipmentAssignment.groupBy({
        by: ['employeeId'],
        where: { employee: where },
        _count: { _all: true },
      }),
      prisma.accessoryAssignment.groupBy({
        by: ['employeeId'],
        where: { returnedAt: null, employee: where },
        _count: { _all: true },
      }),
      prisma.licenseAssignment.groupBy({
        by: ['employeeId'],
        where: { employee: where },
        _count: { _all: true },
      }),
    ])

    const assetCountByEmployee = new Map<string, number>()
    for (const group of [...equipmentAssignments, ...accessoryAssignments, ...licenseAssignments]) {
      assetCountByEmployee.set(group.employeeId, (assetCountByEmployee.get(group.employeeId) || 0) + group._count._all)
    }

    const workMode = { office: 0, hybrid: 0, remote: 0 }
    const officeMap = new Map<string, { id: string; name: string; active: number; total: number; assets: number }>()
    for (const employee of statsEmployees) {
      const mode = String(employee.remoteWork || '').trim().toLowerCase()
      if (mode.includes('hybrid')) workMode.hybrid += 1
      else if (mode === 'yes' || mode === 'remote' || mode.includes('remote')) workMode.remote += 1
      else workMode.office += 1

      const { id: officeId, name: officeName } = employee.office
      const existing = officeMap.get(officeId) || {
        id: officeId,
        name: officeName,
        active: 0,
        total: 0,
        assets: 0,
      }
      existing.total += 1
      if (!employee.endDate) existing.active += 1
      existing.assets += assetCountByEmployee.get(employee.id) || 0
      officeMap.set(officeId, existing)
    }

    const largestOffices = Array.from(officeMap.values())
      .sort((left, right) => right.total - left.total || left.name.localeCompare(right.name))
      .slice(0, 5)
    const assignedAssets = Array.from(assetCountByEmployee.values()).reduce((sum, count) => sum + count, 0)
    const result = pageResult(employeesPage, requestedPage, pageSize, totalItems, {
      summary: {
        active,
        former,
        officeCount: officeMap.size,
        assignedAssets,
        workMode,
        largestOffices,
      },
    })
    const response = NextResponse.json({
      ...result,
      tabCounts: {
        all: allEmployees,
        active: allActive,
        former: allFormer,
        tracked: trackedEmployees,
      },
    })
    response.headers.set('X-RateLimit-Limit', '600')
    response.headers.set('X-RateLimit-Remaining', String(rateLimit.remaining))
    response.headers.set('X-RateLimit-Reset', String(rateLimit.resetTime))
    return response

  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch employees' },
      { status: 403 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const [permissions, body, schema] = await Promise.all([
      requirePermissionKey('employees.manage'),
      req.json(),
      createEmployeeSchema(),
    ])
    const data = schema.parse(body)

    requireOfficeAccess(permissions, data.officeId)

    const employee = await prisma.employee.create({
      data: {
        name: data.name,
        jobTitle: data.jobTitle,
        department: data.department || null,
        officeId: data.officeId,
        entity: data.entity || null,
        startDate: data.startDate,
        endDate: data.endDate || null,
        requestTicket: data.requestTicket || null,
        offboardingTicket: data.offboardingTicket || null,
      },
      include: {
        office: true,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'Employee',
      entityId: employee.id,
      details: { name: employee.name, officeId: employee.officeId },
    })

    return NextResponse.json(employee, { status: 201 })
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      const errorMessages = error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ')
      console.error('Validation error creating employee:', error.errors)
      return NextResponse.json({ error: `Validation failed: ${errorMessages}` }, { status: 400 })
    }
    console.error('Error creating employee:', error)
    const status = error?.message?.startsWith('Forbidden')
      ? 403
      : error?.message === 'Unauthorized'
        ? 401
        : 400
    return NextResponse.json(
      { error: error.message || 'Failed to create employee' },
      { status }
    )
  }
}
