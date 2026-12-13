import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { officeScopeWhere, requirePermissionKey } from '@/lib/permissions'
import { foldSearchText } from '@/lib/search-normalization'

export const dynamic = 'force-dynamic'

function containsFoldedText(value: unknown, foldedNeedle: string) {
  return foldSearchText(value).includes(foldedNeedle)
}


export async function GET(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('employees.view')

    const searchParams = req.nextUrl.searchParams
    const query = searchParams.get('q') || ''
    const employeeType = searchParams.get('type') || 'active' // 'active' or 'inactive'
    const picker = searchParams.get('picker') === 'line-manager'
    const normalizedQuery = query.trim()
    const foldedNormalizedQuery = foldSearchText(normalizedQuery)

    if (!picker && normalizedQuery.length < 2) {
      return NextResponse.json({ results: [] })
    }

    // Build where clause based on employee type
    const where: any = {}
    const officeScope = officeScopeWhere(permissions)
    if (officeScope) where.officeId = officeScope

    // Filter by employee type
    if (employeeType === 'inactive') {
      // Inactive employees: those with an endDate set (regardless of date)
      where.endDate = { not: null }
    } else if (employeeType !== 'all') {
      // Active employees: those without an endDate
      where.endDate = null
    }

    let matchingEmployees = await prisma.employee.findMany({
      where: {
        ...where,
        ...(normalizedQuery ? {
          OR: [
            { searchText: { contains: foldedNormalizedQuery } },
            { office: { is: { name: { contains: normalizedQuery, mode: 'insensitive' } } } },
          ],
        } : {}),
      },
      select: {
        id: true,
        name: true,
        jobTitle: true,
        requestTicket: true,
        offboardingTicket: true,
        endDate: true,
        office: {
          select: {
            id: true,
            name: true,
          },
        },
        equipmentAssignments: {
          select: {
            id: true,
          },
        },
      },
      orderBy: {
        name: 'asc',
      },
      take: 10,
    })

    console.log(`[SEARCH] Found ${matchingEmployees.length} matching employees`)

    const results = matchingEmployees.map((employee) => ({
      id: employee.id,
      name: employee.name,
      jobTitle: employee.jobTitle,
      type: 'employee',
      office: employee.office.name,
      officeId: employee.office.id,
      onboardingTicket: employee.requestTicket,
      offboardingTicket: employee.offboardingTicket,
      endDate: employee.endDate,
      matchType: containsFoldedText(employee.name, foldedNormalizedQuery)
        ? 'name'
        : containsFoldedText(employee.requestTicket, foldedNormalizedQuery)
        ? 'onboarding'
        : 'offboarding',
    }))

    return NextResponse.json({ results })
  } catch (error: any) {
    console.error('Search error:', error)
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 500
    return NextResponse.json({ error: error.message || 'Search failed' }, { status })
  }
}
