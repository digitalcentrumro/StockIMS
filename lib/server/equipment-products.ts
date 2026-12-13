import 'server-only'

import type { UserPermissions } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { buildEquipmentWhere } from '@/lib/server/equipment-list'

const GROUP_FIELDS = [
  'equipmentTypeId',
  'status',
  'cpu',
  'ram',
  'storage',
  'gpu',
  'customCpu',
  'customRam',
  'customStorage',
  'customGpu',
] as const

const SPEC_FIELDS = GROUP_FIELDS.slice(2)

type GroupRow = {
  equipmentTypeId: string
  status: string
  cpu: string | null
  ram: string | null
  storage: string | null
  gpu: string | null
  customCpu: string | null
  customRam: string | null
  customStorage: string | null
  customGpu: string | null
  _count: { _all: number }
}

function specsKey(row: GroupRow) {
  return JSON.stringify(SPEC_FIELDS.map((field) => row[field] || null))
}

function productKey(row: GroupRow) {
  return `${row.equipmentTypeId}:${specsKey(row)}`
}

function specsDisplay(row: GroupRow, category: string, isCustom: boolean) {
  const fields = isCustom
    ? [row.customCpu, row.customRam, row.customStorage, row.customGpu]
    : /^(laptop|workstation)s?$/i.test(category)
      ? [row.cpu, row.ram, row.storage, row.gpu]
      : /^(phone|tablet)s?$/i.test(category)
        ? [row.storage || row.customStorage]
        : []
  return fields.filter(Boolean).join('/')
}

function combineWhere(baseWhere: any, additionalWhere: any) {
  return { AND: [baseWhere, additionalWhere] }
}

async function grouped(where: any): Promise<GroupRow[]> {
  return (prisma.equipment.groupBy as any)({
    by: [...GROUP_FIELDS],
    where,
    _count: { _all: true },
  }) as Promise<GroupRow[]>
}

export async function getEquipmentProducts(searchParams: URLSearchParams, permissions: UserPermissions) {
  const where = buildEquipmentWhere(searchParams, permissions)
  const [rows, officeRows, retrievalRows] = await Promise.all([
    grouped(where),
    grouped(combineWhere(where, { officeAssignment: { isNot: null } })),
    grouped(combineWhere(where, {
      status: 'ASSIGNED',
      assignments: { some: { employee: { endDate: { not: null } } } },
      officeAssignment: { is: null },
    })),
  ])

  const equipmentTypeIds = Array.from(new Set(rows.map((row) => row.equipmentTypeId)))
  const equipmentTypes = await prisma.equipmentType.findMany({
    where: { id: { in: equipmentTypeIds } },
    select: {
      id: true,
      name: true,
      category: true,
      isCustom: true,
      imagePath: true,
      imageFileName: true,
      imageMimeType: true,
      equipmentCategory: {
        select: {
          id: true,
          name: true,
          requiresSerialNumber: true,
          requiresImei: true,
          iconType: true,
          iconKey: true,
          iconSvg: true,
        },
      },
    },
  })
  const typeMap = new Map(equipmentTypes.map((type) => [type.id, type]))
  const officeCounts = new Map(officeRows.map((row) => [productKey(row), row._count._all]))
  const retrievalCounts = new Map(retrievalRows.map((row) => [productKey(row), row._count._all]))
  const products = new Map<string, any>()

  for (const row of rows) {
    const type = typeMap.get(row.equipmentTypeId)
    if (!type) continue
    const key = productKey(row)
    const current = products.get(key) || {
      key,
      equipmentType: type,
      specsKey: specsKey(row),
      specsDisplay: specsDisplay(row, type.category, type.isCustom),
      quantity: 0,
      statusCounts: {
        IN_STOCK: 0,
        ASSIGNED: 0,
        OFFICE_EQUIPMENT: 0,
        NEEDS_RETRIEVAL: 0,
        IN_REPAIR: 0,
        RECOVERED: 0,
        RETIRED: 0,
      },
    }
    const count = row._count._all
    current.quantity += count
    current.statusCounts[row.status] = (current.statusCounts[row.status] || 0) + count
    products.set(key, current)
  }

  for (const row of rows) {
    const current = products.get(productKey(row))
    if (!current) continue
    const officeCount = officeCounts.get(productKey(row)) || 0
    const retrievalCount = retrievalCounts.get(productKey(row)) || 0
    current.statusCounts.OFFICE_EQUIPMENT += officeCount
    current.statusCounts.NEEDS_RETRIEVAL += retrievalCount
    current.statusCounts.ASSIGNED = Math.max(0, current.statusCounts.ASSIGNED - officeCount - retrievalCount)
  }

  return Array.from(products.values()).sort((left, right) =>
    left.equipmentType.name.localeCompare(right.equipmentType.name)
      || left.specsDisplay.localeCompare(right.specsDisplay),
  )
}
