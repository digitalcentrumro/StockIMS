import { addYears, format } from 'date-fns'
import { prisma } from '@/lib/prisma'
import { equipmentHref, employeeHref, licenseHref } from '@/lib/app-links'
import { categoryRequiresImei, categoryRequiresSerialNumber } from '@/lib/equipment-display'
import { formatLifecycleStage } from '@/lib/equipment-lifecycle'
import { isLicenseExpired } from '@/lib/license-availability'

export type DashboardInsightId =
  | 'offboarded-unrecovered-equipment'
  | 'offboarded-active-licenses'
  | 'expired-assigned-licenses'
  | 'expired-licenses'
  | 'renewal-needed-licenses'
  | 'equipment-missing-identity'
  | 'equipment-missing-asset-tag'
  | 'equipment-missing-serial'
  | 'equipment-missing-imei'
  | 'lifecycle-overdue-equipment'
  | 'network-inactive'
  | 'network-disconnected'
  | 'network-attention'

export interface DashboardInsightColumn {
  key: string
  label: string
}

export interface DashboardInsightAction {
  label: string
  href: string
}

export interface DashboardInsightRow {
  id: string
  values: Record<string, string | number | null>
  links?: Record<string, string>
  actions: DashboardInsightAction[]
}

export interface DashboardInsightResult {
  id: DashboardInsightId
  title: string
  description: string
  count: number
  columns: DashboardInsightColumn[]
  rows: DashboardInsightRow[]
}

function dateValue(value: Date | string | null | undefined) {
  if (!value) return '-'
  return format(new Date(value), 'dd MMM yyyy')
}

function equipmentLabel(equipment: {
  assetTag?: string | null
  serialNumber?: string | null
  imei?: string | null
  equipmentType?: { name?: string | null } | null
}) {
  const identity = equipment.assetTag || equipment.serialNumber || equipment.imei || 'No tag'
  return `${equipment.equipmentType?.name || 'Equipment'} (${identity})`
}

function licenseSeatLabel(value?: string | null) {
  if (!value) return 'Seat license'
  return `Key ending ${value.replace(/\s+/g, '').slice(-5)}`
}

export async function getDashboardInsight(id: DashboardInsightId): Promise<DashboardInsightResult> {
  if (id === 'offboarded-unrecovered-equipment') {
    const assignments = await prisma.equipmentAssignment.findMany({
      where: { employee: { endDate: { not: null } } },
      include: {
        employee: { include: { office: true } },
        equipment: { include: { equipmentType: true } },
      },
      orderBy: { assignedDate: 'desc' },
      take: 100,
    })

    return {
      id,
      title: 'Offboarded employees with unrecovered equipment',
      description: 'Former employees that still have equipment assignments.',
      count: assignments.length,
      columns: [
        { key: 'employee', label: 'Employee' },
        { key: 'office', label: 'Office' },
        { key: 'equipment', label: 'Equipment' },
        { key: 'offboarded', label: 'Offboarded' },
      ],
      rows: assignments.map((assignment) => ({
        id: assignment.id,
        values: {
          employee: assignment.employee.name,
          office: assignment.employee.office.name,
          equipment: equipmentLabel(assignment.equipment),
          offboarded: dateValue(assignment.employee.endDate),
        },
        links: { employee: employeeHref(assignment.employeeId) },
        actions: [
          { label: 'Open employee', href: employeeHref(assignment.employeeId) },
          { label: 'Open equipment', href: equipmentHref(assignment.equipment) },
        ],
      })),
    }
  }

  if (id === 'offboarded-active-licenses') {
    const assignments = await prisma.licenseAssignment.findMany({
      where: { employee: { endDate: { not: null } } },
      include: {
        employee: { include: { office: true } },
        license: { include: { product: true, category: true } },
      },
      orderBy: { assignedAt: 'desc' },
      take: 100,
    })

    return {
      id,
      title: 'Offboarded employees with active licenses',
      description: 'Former employees that still have software license assignments.',
      count: assignments.length,
      columns: [
        { key: 'employee', label: 'Employee' },
        { key: 'office', label: 'Office' },
        { key: 'license', label: 'License' },
        { key: 'assignedAt', label: 'Assigned' },
      ],
      rows: assignments.map((assignment) => ({
        id: assignment.id,
        values: {
          employee: assignment.employee.name,
          office: assignment.employee.office.name,
          license: assignment.license.product?.name || assignment.license.name,
          assignedAt: dateValue(assignment.assignedAt),
        },
        links: { employee: employeeHref(assignment.employeeId) },
        actions: [
          { label: 'Open employee', href: employeeHref(assignment.employeeId) },
          { label: 'Retrieve License', href: `${licenseHref(assignment.licenseId)}&action=retrieve&employeeId=${encodeURIComponent(assignment.employeeId)}` },
        ],
      })),
    }
  }

  if (id === 'expired-assigned-licenses') {
    const assignments = (await prisma.license.findMany({
      include: {
        product: true,
        category: true,
        assignedEmployees: { include: { employee: true } },
      },
      take: 300,
    }))
      .flatMap((license) => {
        if (!isLicenseExpired(license) || license.assignedEmployees.length === 0) {
          return []
        }

        return license.assignedEmployees.map((assignment) => ({ license, assignment }))
      })

    return {
      id,
      title: 'Expired licenses still assigned',
      description: 'Expired software records that still have employee assignments.',
      count: assignments.length,
      columns: [
        { key: 'license', label: 'License' },
        { key: 'category', label: 'Category' },
        { key: 'assignedTo', label: 'Assigned to' },
        { key: 'expires', label: 'Expired' },
      ],
      rows: assignments.slice(0, 100).map(({ license, assignment }) => ({
        id: assignment.id,
        values: {
          license: license.product?.name || license.name,
          category: license.category.name,
          assignedTo: assignment.employee.name,
          expires: dateValue(license.expirationDate),
        },
        links: { assignedTo: employeeHref(assignment.employeeId) },
        actions: [{ label: 'Retrieve License', href: `${licenseHref(license.id)}&action=retrieve&employeeId=${encodeURIComponent(assignment.employeeId)}` }],
      })),
    }
  }

  if (id === 'expired-licenses') {
    const now = new Date()
    const where = {
      OR: [
        { status: 'EXPIRED' },
        { expirationDate: { lt: now } },
      ],
    }
    const [count, licenses] = await Promise.all([
      prisma.license.count({ where }),
      prisma.license.findMany({
        where,
        include: {
          product: true,
          category: true,
          assignedEmployees: { include: { employee: true } },
        },
        orderBy: { expirationDate: 'asc' },
        take: 100,
      }),
    ])

    return {
      id,
      title: 'Expired licenses',
      description: 'Licenses that are already expired by status or expiration date.',
      count,
      columns: [
        { key: 'license', label: 'License' },
        { key: 'category', label: 'Category' },
        { key: 'holder', label: 'Assigned / Stock' },
        { key: 'expired', label: 'Expired' },
      ],
      rows: licenses.map((license) => {
        const employees = license.assignedEmployees.flatMap((assignment) => (
          assignment.employee ? [assignment.employee] : []
        ))
        return {
          id: license.id,
          values: {
            license: license.product?.name || license.name,
            category: license.category.name,
            holder: employees.length > 0 ? employees.map((employee) => employee.name).join(', ') : 'In stock',
            expired: dateValue(license.expirationDate),
          },
          links: employees.length === 1 ? { holder: employeeHref(employees[0].id) } : undefined,
          actions: [{ label: 'Edit license', href: `${licenseHref(license.id)}&action=edit` }],
        }
      }),
    }
  }

  if (id === 'renewal-needed-licenses') {
    const licenses = await prisma.license.findMany({
      where: { status: 'RENEWAL_NEEDED' },
      include: {
        product: true,
        category: true,
        _count: { select: { assignedEmployees: true } },
      },
      orderBy: { expirationDate: 'asc' },
      take: 100,
    })

    return {
      id,
      title: 'Renewal-needed licenses',
      description: 'Licenses marked for renewal review.',
      count: licenses.length,
      columns: [
        { key: 'license', label: 'License' },
        { key: 'seat', label: 'Key / Seat' },
        { key: 'state', label: 'State' },
        { key: 'expires', label: 'Expires' },
      ],
      rows: licenses.map((license) => {
        const isAssigned = license._count.assignedEmployees > 0
        return {
          id: license.id,
          values: {
            license: license.product?.name || license.name,
            seat: licenseSeatLabel(license.licenseKey),
            state: isAssigned ? 'Assigned' : 'In stock',
            expires: dateValue(license.expirationDate),
          },
          actions: [{ label: 'Edit license', href: `${licenseHref(license.id)}&action=edit` }],
        }
      }),
    }
  }

  if (
    id === 'equipment-missing-identity' ||
    id === 'equipment-missing-asset-tag' ||
    id === 'equipment-missing-serial' ||
    id === 'equipment-missing-imei'
  ) {
    const missingField = id === 'equipment-missing-asset-tag'
      ? 'assetTag'
      : id === 'equipment-missing-imei'
        ? 'imei'
        : 'serialNumber'
    const equipment = await prisma.equipment.findMany({
      where: {
        [missingField]: null,
      },
      include: {
        equipmentType: { include: { equipmentCategory: true } },
        office: true,
      },
      orderBy: { createdAt: 'desc' },
    })
    const filteredEquipment = equipment
      .filter((item) => {
        if (missingField === 'serialNumber') return categoryRequiresSerialNumber(item.equipmentType)
        if (missingField === 'imei') return categoryRequiresImei(item.equipmentType)
        return true
      })
      .slice(0, 100)

    const config = {
      assetTag: {
        title: 'Equipment missing asset tag',
        description: 'Assets that need an internal asset tag.',
        column: { key: 'missing', label: 'Missing Field' },
        value: 'Asset Tag',
      },
      serialNumber: {
        title: 'Equipment missing serial number',
        description: 'Assets in categories that require serial number but do not have one.',
        column: { key: 'missing', label: 'Missing Field' },
        value: 'Serial Number',
      },
      imei: {
        title: 'Equipment missing IMEI',
        description: 'Mobile/tablet assets that require IMEI but do not have one.',
        column: { key: 'missing', label: 'Missing Field' },
        value: 'IMEI',
      },
    }[missingField]

    return {
      id,
      title: config.title,
      description: config.description,
      count: filteredEquipment.length,
      columns: [
        { key: 'equipment', label: 'Equipment' },
        { key: 'category', label: 'Category' },
        { key: 'office', label: 'Office' },
        config.column,
      ],
      rows: filteredEquipment.map((item) => ({
        id: item.id,
        values: {
          equipment: item.equipmentType.name,
          category: item.equipmentType.category,
          office: item.office.name,
          missing: config.value,
        },
        actions: [{ label: 'Open equipment', href: equipmentHref(item) }],
      })),
    }
  }

  if (id === 'lifecycle-overdue-equipment') {
    const cutoff = addYears(new Date(), -4)
    const equipment = await prisma.equipment.findMany({
      where: { lifecycleStartDate: { lte: cutoff } },
      include: { equipmentType: true, office: true },
      orderBy: { lifecycleStartDate: 'asc' },
      take: 100,
    })

    return {
      id,
      title: 'Lifecycle overdue equipment',
      description: 'Equipment at or beyond the default four-year lifecycle.',
      count: equipment.length,
      columns: [
        { key: 'equipment', label: 'Equipment' },
        { key: 'office', label: 'Office' },
        { key: 'lifecycleStage', label: 'Lifecycle' },
        { key: 'startDate', label: 'Start' },
      ],
      rows: equipment.map((item) => ({
        id: item.id,
        values: {
          equipment: equipmentLabel(item),
          office: item.office.name,
          lifecycleStage: formatLifecycleStage(item.lifecycleStage),
          startDate: dateValue(item.lifecycleStartDate),
        },
        actions: [{ label: 'Open equipment', href: equipmentHref(item) }],
      })),
    }
  }

  if (id === 'network-attention' || id === 'network-inactive' || id === 'network-disconnected') {
    const disconnectedWhere = {
      connectionsFrom: { none: {} },
      connectionsTo: { none: {} },
    }
    const where = id === 'network-inactive'
      ? { status: 'INACTIVE' }
      : id === 'network-disconnected'
        ? disconnectedWhere
        : { OR: [{ status: 'INACTIVE' }, disconnectedWhere] }
    const equipment = await prisma.networkingEquipment.findMany({
      where,
      include: {
        office: true,
        type: true,
        _count: { select: { connectionsFrom: true, connectionsTo: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    })

    const title = id === 'network-inactive' ? 'Inactive network equipment' : id === 'network-disconnected' ? 'Disconnected network equipment' : 'Network attention'
    const description = id === 'network-inactive'
      ? 'Equipment marked inactive, whether it remains connected or not.'
      : id === 'network-disconnected'
        ? 'Equipment with no incoming or outgoing topology connections, regardless of operational status.'
        : 'Inactive equipment and equipment without topology connections.'

    return {
      id,
      title,
      description,
      count: equipment.length,
      columns: [
        { key: 'name', label: 'Name' },
        { key: 'type', label: 'Type' },
        { key: 'office', label: 'Office' },
        { key: 'status', label: 'Status' },
      ],
      rows: equipment.map((item) => ({
        id: item.id,
        values: {
          name: item.name,
          type: item.type.name,
          office: item.office.name,
          status: [
            item.status === 'INACTIVE' ? 'Inactive' : 'Active',
            item._count.connectionsFrom + item._count.connectionsTo === 0 ? 'Disconnected' : 'Connected',
          ].join(' / '),
        },
        actions: [{ label: 'Open Networking', href: `/inventory/networking?office=${encodeURIComponent(item.officeId)}&search=${encodeURIComponent(item.name)}` }],
      })),
    }
  }

  throw new Error('Unknown dashboard insight')
}

