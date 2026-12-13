import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { checkRateLimit, getClientIp } from '@/lib/security'
import { createErrorResponse } from '@/lib/error-handler'

export const dynamic = 'force-dynamic'

type EquipmentStats = {
  total: number
  inStock: number
  assigned: number
  transferred: number
  recovered: number
  retired: number
  officeEquipment: number
}

function emptyStats(): EquipmentStats {
  return {
    total: 0,
    inStock: 0,
    assigned: 0,
    transferred: 0,
    recovered: 0,
    retired: 0,
    officeEquipment: 0,
  }
}

function addStatusCount(stats: EquipmentStats, status: string, count: number) {
  stats.total += count
  if (status === 'IN_STOCK') stats.inStock += count
  if (status === 'ASSIGNED') stats.assigned += count
  if (status === 'RECOVERED') stats.recovered += count
  if (status === 'RETIRED') stats.retired += count
}

function withRateLimitHeaders(response: NextResponse, rateLimit: { remaining: number; resetTime: number }) {
  response.headers.set('X-RateLimit-Limit', '300')
  response.headers.set('X-RateLimit-Remaining', String(rateLimit.remaining))
  response.headers.set('X-RateLimit-Reset', String(rateLimit.resetTime))
  return response
}

export async function GET(req: NextRequest) {
  try {
    // Rate limiting
    const ip = getClientIp(req)
    const rateLimit = checkRateLimit(`equipment-stats:${ip}`, 300, 60000)
    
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

    const permissions = await requirePermissionKey('equipment.view')
    const searchParams = req.nextUrl.searchParams
    const officeId = searchParams.get('officeId')

    // Build where clause based on permissions and officeId
    const where: Prisma.EquipmentWhereInput = {}
    let scopedOfficeIds: string[] | undefined
    
    if (officeId) {
      requireOfficeAccess(permissions, officeId)
      where.officeId = officeId
    } else {
      const officeScope = officeScopeWhere(permissions)
      if (officeScope) {
        scopedOfficeIds = officeScope.in
        where.officeId = officeScope
      }
    }

    const needsRetrievalWhere = {
      ...where,
      status: 'ASSIGNED',
      assignments: {
        some: {
          employee: {
            endDate: { not: null },
          },
        },
      },
    }

    const officeWhere: Prisma.OfficeWhereInput | undefined = officeId
      ? { id: officeId }
      : scopedOfficeIds
        ? { id: { in: scopedOfficeIds } }
        : undefined
    const officeAssignmentWhere: Prisma.OfficeEquipmentAssignmentWhereInput | undefined = officeId
      ? { officeId }
      : scopedOfficeIds
        ? { officeId: { in: scopedOfficeIds } }
        : undefined

    const [statusGroups, retrievalGroups, officeEquipmentGroups, offices] = await Promise.all([
      prisma.equipment.groupBy({
        by: ['officeId', 'status'],
        where,
        _count: { _all: true },
      }),
      prisma.equipment.groupBy({
        by: ['officeId'],
        where: needsRetrievalWhere,
        _count: { _all: true },
      }),
      prisma.officeEquipmentAssignment.groupBy({
        by: ['officeId'],
        where: officeAssignmentWhere,
        _count: { _all: true },
      }),
      prisma.office.findMany({
        where: officeWhere,
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ])

    const summary = emptyStats()
    const statsByOffice = new Map<string, EquipmentStats>()
    const getOfficeStats = (id: string) => {
      const existing = statsByOffice.get(id)
      if (existing) return existing
      const created = emptyStats()
      statsByOffice.set(id, created)
      return created
    }

    for (const group of statusGroups) {
      const count = group._count._all
      addStatusCount(summary, group.status, count)
      addStatusCount(getOfficeStats(group.officeId), group.status, count)
    }
    for (const group of retrievalGroups) {
      summary.transferred += group._count._all
      getOfficeStats(group.officeId).transferred += group._count._all
    }
    for (const group of officeEquipmentGroups) {
      summary.officeEquipment += group._count._all
      getOfficeStats(group.officeId).officeEquipment += group._count._all
    }

    // If officeId is provided, also include office name
    if (officeId) {
      const office = offices[0]

      if (!office) {
        return NextResponse.json({ error: 'Office not found' }, { status: 404 })
      }

      return withRateLimitHeaders(NextResponse.json({
        officeId: office.id,
        officeName: office.name,
        ...(statsByOffice.get(office.id) || emptyStats()),
      }), rateLimit)
    }

    const officeStats = offices.map((office) => {
      const equipmentStats = statsByOffice.get(office.id) || emptyStats()
      return {
        officeId: office.id,
        officeName: office.name,
        total: equipmentStats.total,
        inStock: equipmentStats.inStock,
        assigned: equipmentStats.assigned,
        transferred: equipmentStats.transferred,
        recovered: equipmentStats.recovered,
        retired: equipmentStats.retired,
      }
    })

    return withRateLimitHeaders(NextResponse.json({
      summary,
      offices: officeStats,
    }), rateLimit)
  } catch (error: any) {
    return createErrorResponse(error, 403)
  }
}
