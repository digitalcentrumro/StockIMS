import { NextRequest, NextResponse } from 'next/server'

import { LOOKUP_LIMIT, lookupContext, type LookupItem } from '@/lib/lookup-contracts'
import { requireOfficeAccess, requirePermissionKey, officeScopeWhere } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { foldSearchText } from '@/lib/search-normalization'

const employeeSelect = {
  id: true,
  name: true,
  jobTitle: true,
  endDate: true,
  createdAt: true,
  office: { select: { id: true, name: true } },
} as const

function item(employee: any, group: LookupItem['group']): LookupItem {
  return {
    id: employee.id,
    label: employee.name,
    description: `${employee.jobTitle} · ${employee.office.name}`,
    group,
    metadata: {
      officeId: employee.office.id,
      office: employee.office.name,
      jobTitle: employee.jobTitle,
      active: !employee.endDate,
    },
  }
}

function employeeWhere(
  permissions: Awaited<ReturnType<typeof requirePermissionKey>>,
  params: { type: string; officeId: string | null; excludeId: string | null },
) {
  const where: any = {}
  const scope = officeScopeWhere(permissions)
  if (scope) where.officeId = scope
  if (params.officeId) {
    requireOfficeAccess(permissions, params.officeId)
    where.officeId = params.officeId
  }
  if (params.type === 'inactive') where.endDate = { not: null }
  else if (params.type !== 'all') where.endDate = null
  if (params.excludeId) where.AND = [...(where.AND || []), { id: { not: params.excludeId } }]
  return where
}

export async function GET(request: NextRequest) {
  try {
    const permissions = await requirePermissionKey('employees.view')
    const params = request.nextUrl.searchParams
    const query = foldSearchText(params.get('q') || '').trim()
    const context = lookupContext(params.get('context'))
    const selectedId = params.get('id')
    const requestedIds = (params.get('ids') || '').split(',').filter(Boolean).slice(0, 100)
    const officeId = params.get('officeId')
    const excludeId = params.get('excludeId')
    const type = params.get('type') || 'active'
    const requestedLimit = Number(params.get('limit') || LOOKUP_LIMIT)
    const limit = Math.min(LOOKUP_LIMIT, Math.max(1, Number.isFinite(requestedLimit) ? requestedLimit : LOOKUP_LIMIT))
    const where = employeeWhere(permissions, { type, officeId, excludeId })

    if (selectedId) {
      const selected = await prisma.employee.findFirst({
        where: { ...where, id: selectedId },
        select: employeeSelect,
      })
      return NextResponse.json({
        items: selected ? [item(selected, 'result')] : [],
        hasMore: false,
        nextCursor: null,
      })
    }

    if (requestedIds.length) {
      const selected = await prisma.employee.findMany({
        where: { ...where, AND: [...(where.AND || []), { id: { in: requestedIds } }] },
        select: employeeSelect,
      })
      return NextResponse.json({ items: selected.map((row) => item(row, 'result')), hasMore: false, nextCursor: null })
    }

    if (query) {
      const rows = await prisma.employee.findMany({
        where: {
          ...where,
          AND: [...(where.AND || []), { OR: [
            { searchText: { contains: query } },
            { office: { name: { contains: query, mode: 'insensitive' } } },
          ] }],
        },
        select: employeeSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: limit + 1,
      })
      const ranked = rows.slice(0, limit).sort((left, right) => {
        const leftName = foldSearchText(left.name)
        const rightName = foldSearchText(right.name)
        const score = (value: string) => value === query ? 0 : value.startsWith(query) ? 1 : 2
        return score(leftName) - score(rightName) || left.name.localeCompare(right.name)
      })
      return NextResponse.json({ items: ranked.map((row) => item(row, 'result')), hasMore: rows.length > limit, nextCursor: null })
    }

    const history = await prisma.userLookupHistory.findMany({
      where: { userId: permissions.userId, entityType: 'EMPLOYEE', context },
      orderBy: { selectedAt: 'desc' },
      take: 8,
      select: { entityId: true },
    })
    const recentIds = history.map(({ entityId }) => entityId)
    const recentRows = recentIds.length
      ? await prisma.employee.findMany({
          where: { ...where, AND: [...(where.AND || []), { id: { in: recentIds } }] },
          select: employeeSelect,
        })
      : []
    const recentById = new Map(recentRows.map((row) => [row.id, row]))
    const orderedRecent = recentIds.flatMap((id) => recentById.get(id) ? [recentById.get(id)!] : [])
    const selectedIds = new Set(orderedRecent.map(({ id }) => id))

    const suggested = await prisma.employee.findMany({
      where: {
        ...where,
        AND: [...(where.AND || []), ...(selectedIds.size ? [{ id: { notIn: Array.from(selectedIds) } }] : [])],
      },
      select: employeeSelect,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: Math.min(8, limit - orderedRecent.length),
    })
    suggested.forEach(({ id }) => selectedIds.add(id))
    const remaining = Math.max(0, limit - orderedRecent.length - suggested.length)
    const recentlyCreated = remaining
      ? await prisma.employee.findMany({
          where: {
            ...where,
            AND: [...(where.AND || []), ...(selectedIds.size ? [{ id: { notIn: Array.from(selectedIds) } }] : [])],
          },
          select: employeeSelect,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: remaining,
        })
      : []

    return NextResponse.json({
      items: [
        ...orderedRecent.map((row) => item(row, 'recent')),
        ...suggested.map((row) => item(row, 'suggested')),
        ...recentlyCreated.map((row) => item(row, 'recently-created')),
      ],
      hasMore: false,
      nextCursor: null,
    })
  } catch (error: any) {
    const status = error?.message?.startsWith('Forbidden') ? 403 : 400
    return NextResponse.json({ error: error?.message || 'Failed to load employees' }, { status })
  }
}

export async function POST(request: NextRequest) {
  try {
    const permissions = await requirePermissionKey('employees.view')
    const body = await request.json()
    const entityId = String(body?.entityId || '')
    const context = lookupContext(body?.context)
    if (!entityId) return NextResponse.json({ error: 'Employee is required' }, { status: 400 })

    const employee = await prisma.employee.findUnique({ where: { id: entityId }, select: { officeId: true } })
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    requireOfficeAccess(permissions, employee.officeId)
    await prisma.userLookupHistory.upsert({
      where: { userId_entityType_entityId_context: { userId: permissions.userId, entityType: 'EMPLOYEE', entityId, context } },
      create: { userId: permissions.userId, entityType: 'EMPLOYEE', entityId, context },
      update: { selectedAt: new Date() },
    })
    return NextResponse.json({ success: true })
  } catch (error: any) {
    const status = error?.message?.startsWith('Forbidden') ? 403 : 400
    return NextResponse.json({ error: error?.message || 'Failed to save employee selection' }, { status })
  }
}
