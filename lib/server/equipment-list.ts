import 'server-only'

import { officeScopeWhere, requireOfficeAccess, type UserPermissions } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { dateInputToUtc } from '@/lib/history-time'

export const equipmentInclude: any = {
  equipmentType: {
    include: {
      equipmentCategory: true,
    },
  },
  office: true,
  assignments: {
    select: {
      id: true,
      employeeId: true,
      endDate: true,
      employee: {
        select: { id: true, name: true, endDate: true },
      },
    },
  },
  officeAssignment: {
    select: {
      id: true,
      assignedDate: true,
      office: { select: { id: true, name: true } },
    },
  },
  invoices: {
    select: { id: true, fileName: true, fileSize: true, mimeType: true, createdAt: true },
  },
}

function parseSpecsKey(value: string | null) {
  if (!value) return null
  try {
    const parsed = JSON.parse(value)
    if (!Array.isArray(parsed) || parsed.length !== 8) return null
    return parsed.map((entry) => typeof entry === 'string' && entry.length > 0 ? entry : null)
  } catch {
    return null
  }
}

export function buildEquipmentWhere(searchParams: URLSearchParams, permissions: UserPermissions) {
  const officeId = searchParams.get('officeId')
  const status = searchParams.get('status')
  const serialNumber = searchParams.get('serialNumber')
  const serialImei = searchParams.get('serialImei')?.trim()
  const assetTag = searchParams.get('assetTag')
  const employeeName = searchParams.get('employeeName')
  const search = searchParams.get('search')?.trim()
  const equipmentTypeId = searchParams.get('equipmentTypeId')
  const category = searchParams.get('category')
  const assignedTo = searchParams.get('assignedTo')
  const officeName = searchParams.get('officeName')?.trim()
  const specsKey = parseSpecsKey(searchParams.get('specsKey'))
  const lifecycleStatus = searchParams.get('lifecycleStatus')
  const createdFrom = searchParams.get('createdFrom')
  const createdTo = searchParams.get('createdTo')
  const timezoneOffset = Number(searchParams.get('timezoneOffset') || '0')

  const where: any = {}

  // Office filtering (if specified)
  if (officeId) {
    requireOfficeAccess(permissions, officeId)
    where.officeId = officeId
  } else {
    const officeScope = officeScopeWhere(permissions)
    if (officeScope) where.officeId = officeScope
  }

  if (status === 'OFFICE_EQUIPMENT') {
    where.officeAssignment = { isNot: null }
  } else if (status === 'NEEDS_RETRIEVAL') {
    where.status = 'ASSIGNED'
    where.assignments = { some: { employee: { endDate: { not: null } } } }
  } else if (status && status !== 'ALL') {
    where.status = status
  }

  if (serialNumber) {
    where.serialNumber = {
      contains: serialNumber,
      mode: 'insensitive',
    }
  }

  if (serialImei) {
    where.AND = [...(where.AND || []), { OR: [
      { serialNumber: { contains: serialImei, mode: 'insensitive' } },
      { imei: { contains: serialImei, mode: 'insensitive' } },
    ] }]
  }

  if (assetTag) {
    where.assetTag = {
      contains: assetTag,
      mode: 'insensitive',
    }
  }
  if (search) {
    where.OR = [
      { assetTag: { contains: search, mode: 'insensitive' } },
      { serialNumber: { contains: search, mode: 'insensitive' } },
      { imei: { contains: search, mode: 'insensitive' } },
      { equipmentType: { name: { contains: search, mode: 'insensitive' } } },
      { equipmentType: { category: { contains: search, mode: 'insensitive' } } },
      { office: { name: { contains: search, mode: 'insensitive' } } },
    ]
  }

  // Equipment type filtering
  if (equipmentTypeId) {
    where.equipmentTypeId = equipmentTypeId
  }

  // Category filtering (through equipment type)
  if (category) {
    where.AND = [...(where.AND || []), { equipmentType: { category } }]
  }

  if (assignedTo) {
    where.AND = [...(where.AND || []), { assignments: { some: { employeeId: assignedTo, endDate: null } } }]
  }

  if (officeName) {
    where.AND = [...(where.AND || []), { OR: [
      { office: { name: { contains: officeName, mode: 'insensitive' } } },
      { officeAssignment: { office: { name: { contains: officeName, mode: 'insensitive' } } } },
    ] }]
  }

  if (specsKey) {
    const [cpu, ram, storage, gpu, customCpu, customRam, customStorage, customGpu] = specsKey
    Object.assign(where, { cpu, ram, storage, gpu, customCpu, customRam, customStorage, customGpu })
  }

  // Date range filtering
  if (createdFrom || createdTo) {
    where.createdAt = {}
    if (createdFrom) {
      where.createdAt.gte = dateInputToUtc(createdFrom, Number.isFinite(timezoneOffset) ? timezoneOffset : 0)
    }
    if (createdTo) {
      const parsedCreatedTo = createdTo.includes('T')
        ? new Date(createdTo)
        : dateInputToUtc(createdTo, Number.isFinite(timezoneOffset) ? timezoneOffset : 0, true)
      where.createdAt.lte = parsedCreatedTo
    }
  }

  // Lifecycle status filtering
  if (lifecycleStatus) {
    const now = new Date()
    if (lifecycleStatus === 'expired') {
      // Lifecycle ended (4+ years)
      where.lifecycleStartDate = {
        lte: new Date(now.getFullYear() - 4, now.getMonth(), now.getDate()),
      }
    } else if (lifecycleStatus === 'expiring_soon') {
      // Expiring in 3 months (3.75 years)
      const threeMonthsFromNow = new Date(now.getFullYear() - 3, now.getMonth() - 9, now.getDate())
      const fourYearsAgo = new Date(now.getFullYear() - 4, now.getMonth(), now.getDate())
      where.lifecycleStartDate = {
        gte: fourYearsAgo,
        lte: threeMonthsFromNow,
      }
    } else if (lifecycleStatus === 'expiring_6months') {
      // Expiring in 6 months (3.5 years)
      const sixMonthsFromNow = new Date(now.getFullYear() - 3, now.getMonth() - 6, now.getDate())
      const threeMonthsFromNow = new Date(now.getFullYear() - 3, now.getMonth() - 9, now.getDate())
      where.lifecycleStartDate = {
        gte: threeMonthsFromNow,
        lte: sixMonthsFromNow,
      }
    } else if (lifecycleStatus === 'expiring_1year') {
      // Expiring in 1 year (3 years)
      const oneYearFromNow = new Date(now.getFullYear() - 3, now.getMonth(), now.getDate())
      const sixMonthsFromNow = new Date(now.getFullYear() - 3, now.getMonth() - 6, now.getDate())
      where.lifecycleStartDate = {
        gte: sixMonthsFromNow,
        lte: oneYearFromNow,
      }
    }
  }

  if (employeeName) {
    where.AND = [...(where.AND || []), { OR: [
      { assignments: { some: { employee: { name: { contains: employeeName, mode: 'insensitive' } } } } },
      { transfers: { some: { OR: [
        { fromEmployee: { name: { contains: employeeName, mode: 'insensitive' } } },
        { toEmployee: { name: { contains: employeeName, mode: 'insensitive' } } },
      ] } } },
    ] }]
  }

  return where
}

export async function getEquipmentList(searchParams: URLSearchParams, permissions: UserPermissions) {
  const page = Math.max(1, parseInt(searchParams.get('page') || '1'))
  const limit = Math.min(500, Math.max(1, parseInt(searchParams.get('limit') || '50')))
  const skip = (page - 1) * limit
  const where = buildEquipmentWhere(searchParams, permissions)

  const sort = searchParams.get('sort') || 'created'
  const direction = searchParams.get('direction') === 'asc' ? 'asc' : 'desc'
  const orderByMap: Record<string, any> = {
    type: { equipmentType: { name: direction } },
    category: { equipmentType: { category: direction } },
    status: { status: direction },
    office: { office: { name: direction } },
    serial: { serialNumber: direction },
    created: { createdAt: direction },
  }

  const equipmentQuery = prisma.equipment.findMany({
    where,
    skip,
    take: limit,
    include: equipmentInclude,
    orderBy: [orderByMap[sort] || orderByMap.created, { id: direction }],
  })

  const countQuery = prisma.equipment.count({ where })

  const [equipment, total] = await Promise.all([
    equipmentQuery,
    countQuery,
  ])

  return { equipment, total, page, limit }
}
