import 'server-only'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { dateInputToUtc } from '@/lib/history-time'
import { normalizeTicketSettingsConfig, TICKET_SETTINGS_INTEGRATION_NAME } from '@/lib/ticket-settings'
import { foldSearchText } from '@/lib/search-normalization'

const INVENTORY_EQUIPMENT_ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'RECOVER']
const INVENTORY_ENTITIES = ['InventoryAccessory', 'InventoryConsumable', 'InventoryComponent', 'License', 'NetworkingEquipment']
function parseDetails(details: string | null) {
  if (!details) return {}
  try {
    return JSON.parse(details)
  } catch {
    return {}
  }
}

function parsePositiveInt(value: string | null, fallback: number, max: number) {
  const parsed = Number.parseInt(value || '', 10)
  if (!Number.isFinite(parsed) || parsed < 1) return fallback
  return Math.min(parsed, max)
}

function parseCsv(value: string | null) {
  if (!value) return []
  return value.split(',').flatMap((item) => {
    const trimmed = item.trim()
    return trimmed ? [trimmed] : []
  })
}

function toDateKey(value: Date) {
  const year = value.getFullYear()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function isLegacyIntegrationConfigLog(entity: string, details: any) {
  return entity === 'Equipment' && Array.isArray(details?.configKeys) && typeof details?.name === 'string'
}

function formatStatusLabel(value: any) {
  if (!value || typeof value !== 'string') return value
  const labels: Record<string, string> = {
    IN_STOCK: 'In Stock',
    ASSIGNED: 'Assigned',
    TRANSFERRED: 'Needs Retrieval',
    NEEDS_RETRIEVAL: 'Needs Retrieval',
    IN_REPAIR: 'In Repair',
    RECOVERED: 'Recovered',
    RETIRED: 'Retired',
    OFFICE_EQUIPMENT: 'Office Equipment',
  }
  return labels[value] || value.replace(/_/g, ' ')
}

function getUpdateDiffs(details: any) {
  if (!details) return []

  const pairs = [
    { label: 'Serial Number', oldKey: 'oldSerialNumber', newKey: 'serialNumber' },
    { label: 'IMEI', oldKey: 'oldImei', newKey: 'imei' },
    { label: 'Office', oldKey: 'oldOfficeId', newKey: 'officeId', oldLabelKey: 'oldOfficeName', newLabelKey: 'officeName' },
    { label: 'Status', oldKey: 'oldStatus', newKey: 'newStatus' },
    { label: 'Lifecycle Start', oldKey: 'oldLifecycleStartDate', newKey: 'lifecycleStartDate' },
    { label: 'CPU', oldKey: 'oldCpu', newKey: 'cpu' },
    { label: 'RAM', oldKey: 'oldRam', newKey: 'ram' },
    { label: 'Storage', oldKey: 'oldStorage', newKey: 'storage' },
    { label: 'GPU', oldKey: 'oldGpu', newKey: 'gpu' },
    { label: 'Custom CPU', oldKey: 'oldCustomCpu', newKey: 'customCpu' },
    { label: 'Custom RAM', oldKey: 'oldCustomRam', newKey: 'customRam' },
    { label: 'Custom Storage', oldKey: 'oldCustomStorage', newKey: 'customStorage' },
    { label: 'Custom GPU', oldKey: 'oldCustomGpu', newKey: 'customGpu' },
  ]

  return pairs.flatMap((pair) => {
    const fromValue = pair.oldLabelKey ? details?.[pair.oldLabelKey] : details?.[pair.oldKey]
    const toValue = pair.newLabelKey ? details?.[pair.newLabelKey] : details?.[pair.newKey]
    if (fromValue === undefined && toValue === undefined) return []
    if (fromValue === toValue) return []

    return [{
      label: pair.label,
      from: pair.label === 'Status' ? formatStatusLabel(fromValue) : fromValue,
      to: pair.label === 'Status' ? formatStatusLabel(toValue) : toValue,
    }]
  })
}

function isValidInventoryChange(change: any) {
  if (isLegacyIntegrationConfigLog(change.entity, change.enrichedDetails)) return false
  if (change.entity === 'ConsumableTransaction') return Boolean(change.enrichedDetails?.consumableId)
  if (INVENTORY_ENTITIES.includes(change.entity)) return true

  if (['ASSIGN', 'TRANSFER', 'RECOVER'].includes(change.action)) {
    const details = change.enrichedDetails || {}
    return Boolean(details.equipmentId || details.equipmentTypeId || details.equipmentTypeName || change.equipment)
  }

  if (change.action === 'UPDATE') {
    return getUpdateDiffs(change.enrichedDetails).length > 0
  }

  return Boolean(change.equipment?.equipmentType?.name)
}

export async function getInventoryChangesReport(searchParams: URLSearchParams) {
  try {
    const requestedPage = parsePositiveInt(searchParams.get('page'), 1, 100000)
    const limit = parsePositiveInt(searchParams.get('limit'), 20, 100)
    const action = searchParams.get('action') || ''
    const officeIds = parseCsv(searchParams.get('offices'))
    const dateFrom = searchParams.get('dateFrom')
    const dateTo = searchParams.get('dateTo')
    const timezoneOffset = Number(searchParams.get('timezoneOffset') || '0')
    const search = foldSearchText(searchParams.get('search'))

    if (action && ![...INVENTORY_EQUIPMENT_ACTIONS, 'ASSIGN', 'TRANSFER'].includes(action)) {
      return {
        groups: [],
        offices: [],
        page: 1,
        totalPages: 1,
        totalGroups: 0,
        summary: {
          changedItems: 0,
          officeCount: 0,
          latestChangeDate: null,
        },
        jiraBaseUrl: null,
      }
    }

    const createdAtFrom = dateFrom
      ? dateInputToUtc(dateFrom, Number.isFinite(timezoneOffset) ? timezoneOffset : 0)
      : null
    const createdAtTo = dateTo
      ? dateInputToUtc(dateTo, Number.isFinite(timezoneOffset) ? timezoneOffset : 0, true)
      : null
    const indexWhere: Prisma.InventoryChangeIndexWhereInput = {
      ...(action ? { action, normalizedEntity: 'Equipment' } : {}),
      ...(officeIds.length > 0 ? { officeId: { in: officeIds } } : {}),
      ...(createdAtFrom || createdAtTo ? {
        changeDate: {
          ...(createdAtFrom ? { gte: createdAtFrom } : {}),
          ...(createdAtTo ? { lte: createdAtTo } : {}),
        },
      } : {}),
      ...(search ? { searchText: { contains: search } } : {}),
    }

    const sqlFilters: Prisma.Sql[] = [Prisma.sql`TRUE`]
    if (action) {
      sqlFilters.push(Prisma.sql`"action" = ${action}`)
      sqlFilters.push(Prisma.sql`"normalizedEntity" = 'Equipment'`)
    }
    if (officeIds.length > 0) sqlFilters.push(Prisma.sql`"officeId" IN (${Prisma.join(officeIds)})`)
    if (createdAtFrom) sqlFilters.push(Prisma.sql`"changeDate" >= ${createdAtFrom}`)
    if (createdAtTo) sqlFilters.push(Prisma.sql`"changeDate" <= ${createdAtTo}`)
    if (search) sqlFilters.push(Prisma.sql`"searchText" LIKE ${`%${search}%`}`)

    type InventoryChangeSummaryRow = {
      totalGroups: bigint
      changedItems: bigint
      officeCount: bigint
      latestChangeDate: Date | null
    }
    const combinedFilter = Prisma.join(sqlFilters, ' AND ')
    const summaryRows = search
      ? await prisma.$queryRaw<InventoryChangeSummaryRow[]>(Prisma.sql`
          SELECT
            COUNT(DISTINCT "groupKey")::bigint AS "totalGroups",
            COUNT(*)::bigint AS "changedItems",
            COUNT(DISTINCT "officeId")::bigint AS "officeCount",
            MAX("changeDate") AS "latestChangeDate"
          FROM "inventory_change_index"
          WHERE ${combinedFilter}
        `)
      : await prisma.$queryRaw<InventoryChangeSummaryRow[]>(Prisma.sql`
          SELECT
            (
              SELECT COUNT(*)::bigint
              FROM (
                SELECT "groupKey"
                FROM "inventory_change_index"
                WHERE ${combinedFilter}
                GROUP BY "groupKey"
              ) AS "groupedChanges"
            ) AS "totalGroups",
            (
              SELECT COUNT(*)::bigint
              FROM "inventory_change_index"
              WHERE ${combinedFilter}
            ) AS "changedItems",
            (
              SELECT COUNT(*)::bigint
              FROM (
                SELECT "officeId"
                FROM "inventory_change_index"
                WHERE ${combinedFilter} AND "officeId" IS NOT NULL
                GROUP BY "officeId"
              ) AS "changedOffices"
            ) AS "officeCount",
            (
              SELECT MAX("changeDate")
              FROM "inventory_change_index"
              WHERE ${combinedFilter}
            ) AS "latestChangeDate"
        `)
    const summaryRow = summaryRows[0]
    const totalGroups = Number(summaryRow?.totalGroups || 0)
    const totalPages = Math.max(1, Math.ceil(totalGroups / limit))
    const page = Math.min(requestedPage, totalPages)
    const indexedGroups = await prisma.inventoryChangeIndex.groupBy({
      by: ['groupKey'],
      where: indexWhere,
      _max: { changeDate: true },
      orderBy: [{ _max: { changeDate: 'desc' } }, { groupKey: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    })
    const selectedGroupKeys = indexedGroups.map(({ groupKey }) => groupKey)
    const indexedRows = selectedGroupKeys.length > 0
      ? await prisma.inventoryChangeIndex.findMany({
          where: { ...indexWhere, groupKey: { in: selectedGroupKeys } },
          select: { auditLogId: true, groupKey: true },
          orderBy: [{ changeDate: 'desc' }, { auditLogId: 'desc' }],
        })
      : []
    const selectedAuditIds = indexedRows.map(({ auditLogId }) => auditLogId)
    const groupKeyByAuditId = new Map(indexedRows.map(({ auditLogId, groupKey }) => [auditLogId, groupKey]))

    const [logs, offices, ticketIntegration] = await Promise.all([
      prisma.auditLog.findMany({
        where: { id: { in: selectedAuditIds } },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              username: true,
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      prisma.office.findMany({
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.integration.findUnique({
        where: { name: TICKET_SETTINGS_INTEGRATION_NAME },
        select: { enabled: true, config: true },
      }),
    ])

    const employeeIds = new Set<string>()
    const equipmentIds = new Set<string>()
    const detailOfficeIds = new Set<string>()
    const equipmentTypeIds = new Set<string>()
    const accessoryIds = new Set<string>()
    const consumableIds = new Set<string>()
    const componentIds = new Set<string>()
    const licenseIds = new Set<string>()
    const networkingIds = new Set<string>()
    const parsedDetailsByLogId = new Map<string, any>()

    for (const log of logs) {
      const details = parseDetails(log.details)
      parsedDetailsByLogId.set(log.id, details)

      for (const key of ['employeeId', 'fromEmployeeId', 'toEmployeeId']) {
        if (typeof details[key] === 'string') employeeIds.add(details[key])
      }

      for (const key of ['officeId', 'oldOfficeId', 'toOfficeId']) {
        if (typeof details[key] === 'string') detailOfficeIds.add(details[key])
      }

      if (typeof details.equipmentId === 'string') equipmentIds.add(details.equipmentId)
      if (log.entity === 'Equipment' && log.entityId) equipmentIds.add(log.entityId)
      if (typeof details.equipmentTypeId === 'string') equipmentTypeIds.add(details.equipmentTypeId)
      if (typeof details.consumableId === 'string') consumableIds.add(details.consumableId)
      if (log.entityId) {
        if (log.entity === 'InventoryAccessory') accessoryIds.add(log.entityId)
        if (log.entity === 'InventoryConsumable') consumableIds.add(log.entityId)
        if (log.entity === 'InventoryComponent') componentIds.add(log.entityId)
        if (log.entity === 'License') licenseIds.add(log.entityId)
        if (log.entity === 'NetworkingEquipment') networkingIds.add(log.entityId)
      }
    }

    const [employees, equipment, equipmentTypes, accessories, consumables, components, licenses, networking] = await Promise.all([
      employeeIds.size > 0
        ? prisma.employee.findMany({
            where: { id: { in: Array.from(employeeIds) } },
            select: {
              id: true,
              name: true,
              office: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve([]),
      equipmentIds.size > 0
        ? prisma.equipment.findMany({
            where: { id: { in: Array.from(equipmentIds) } },
            select: {
              id: true,
              assetTag: true,
              serialNumber: true,
              imei: true,
              office: { select: { id: true, name: true } },
              equipmentType: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve([]),
      equipmentTypeIds.size > 0
        ? prisma.equipmentType.findMany({
            where: { id: { in: Array.from(equipmentTypeIds) } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      prisma.inventoryAccessory.findMany({ where: { id: { in: Array.from(accessoryIds) } }, select: { id: true, name: true, assetTag: true, serialNumber: true, office: { select: { id: true, name: true } } } }),
      prisma.inventoryConsumable.findMany({ where: { id: { in: Array.from(consumableIds) } }, select: { id: true, name: true, assetTag: true, office: { select: { id: true, name: true } } } }),
      prisma.inventoryComponent.findMany({ where: { id: { in: Array.from(componentIds) } }, select: { id: true, name: true, assetTag: true, serialNumber: true, office: { select: { id: true, name: true } } } }),
      prisma.license.findMany({ where: { id: { in: Array.from(licenseIds) } }, select: { id: true, name: true, licenseKey: true, product: { select: { name: true } } } }),
      prisma.networkingEquipment.findMany({ where: { id: { in: Array.from(networkingIds) } }, select: { id: true, name: true, serialNumber: true, office: { select: { id: true, name: true } } } }),
    ])

    const employeeById = new Map(employees.map((employee) => [employee.id, employee]))
    const officeById = new Map(offices.map((office) => [office.id, office]))
    const equipmentById = new Map(equipment.map((item) => [item.id, item]))
    const equipmentTypeNameById = new Map(equipmentTypes.map((type) => [type.id, type.name]))
    const inventoryRecordById = new Map<string, any>([
      ...accessories.map((item) => [item.id, item] as [string, any]), ...consumables.map((item) => [item.id, item] as [string, any]), ...components.map((item) => [item.id, item] as [string, any]), ...licenses.map((item) => [item.id, item] as [string, any]), ...networking.map((item) => [item.id, item] as [string, any]),
    ])

    const enrichedChanges = logs.flatMap((log) => {
      const details = { ...(parsedDetailsByLogId.get(log.id) || {}) }
      if (isLegacyIntegrationConfigLog(log.entity, details)) return []

      let officeName = 'Unknown'
      let officeId = ''
      let equipmentRecord: any = null
      const inventoryLabels: Record<string, string> = {
        InventoryAccessory: 'Accessory',
        InventoryConsumable: 'Consumable',
        ConsumableTransaction: 'Consumable',
        InventoryComponent: 'Component',
        License: 'License',
        NetworkingEquipment: 'Networking Equipment',
      }
      if (inventoryLabels[log.entity]) details.inventoryType = inventoryLabels[log.entity]
      const inventoryRecordId = log.entity === 'ConsumableTransaction' && typeof details.consumableId === 'string'
        ? details.consumableId
        : log.entityId
      const inventoryRecord = inventoryRecordId ? inventoryRecordById.get(inventoryRecordId) : null
      if (inventoryRecord) {
        details.name = details.name || details.consumableName || inventoryRecord.product?.name || inventoryRecord.name
        details.productName = details.productName || inventoryRecord.product?.name
        details.assetTag = details.assetTag || inventoryRecord.assetTag
        details.serialNumber = details.serialNumber || inventoryRecord.serialNumber
        details.licenseKey = details.licenseKey || inventoryRecord.licenseKey
      }

      const setOffice = (office?: { id?: string; name?: string } | null) => {
        if (!office?.name) return
        if (officeName === 'Unknown') officeName = office.name
        if (!officeId && office.id) officeId = office.id
      }

      const employee = typeof details.employeeId === 'string' ? employeeById.get(details.employeeId) : null
      if (employee) {
        details.employee = { id: employee.id, name: employee.name }
        setOffice(employee.office)
      }

      const fromEmployee = typeof details.fromEmployeeId === 'string' ? employeeById.get(details.fromEmployeeId) : null
      if (fromEmployee) {
        details.fromEmployee = { id: fromEmployee.id, name: fromEmployee.name, office: fromEmployee.office }
        setOffice(fromEmployee.office)
      }

      const toEmployee = typeof details.toEmployeeId === 'string' ? employeeById.get(details.toEmployeeId) : null
      if (toEmployee) {
        details.toEmployee = { id: toEmployee.id, name: toEmployee.name, office: toEmployee.office }
        setOffice(toEmployee.office)
      }

      const office = typeof details.officeId === 'string' ? officeById.get(details.officeId) : null
      if (office) {
        officeName = office.name
        officeId = office.id
        details.officeName = details.officeName || office.name
      }
      if (inventoryRecord?.office) setOffice(inventoryRecord.office)

      const toOffice = typeof details.toOfficeId === 'string' ? officeById.get(details.toOfficeId) : null
      if (toOffice) {
        details.toOffice = { id: toOffice.id, name: toOffice.name }
        setOffice(toOffice)
      }

      const oldOffice = typeof details.oldOfficeId === 'string' ? officeById.get(details.oldOfficeId) : null
      if (oldOffice) {
        details.oldOfficeName = oldOffice.name
      }

      if (details.equipmentTypeId && !details.equipmentTypeName) {
        const typeName = equipmentTypeNameById.get(details.equipmentTypeId)
        if (typeName) details.equipmentTypeName = typeName
      }

      const equipmentId = typeof details.equipmentId === 'string'
        ? details.equipmentId
        : log.entity === 'Equipment'
          ? log.entityId
          : null

      if (equipmentId) {
        const foundEquipment = equipmentById.get(equipmentId)
        if (foundEquipment) {
          equipmentRecord = foundEquipment
          details.assetTag = details.assetTag || foundEquipment.assetTag
          details.serialNumber = details.serialNumber || foundEquipment.serialNumber
          details.imei = details.imei || foundEquipment.imei
          setOffice(foundEquipment.office)
        }
      }

      const officeFromDetails =
        details.officeName ||
        details.toOfficeName ||
        details.fromOfficeName ||
        details.destinationName ||
        details.office?.name ||
        details.employee?.office?.name ||
        details.fromEmployee?.office?.name ||
        details.toEmployee?.office?.name

      if (officeName === 'Unknown' && officeFromDetails) {
        officeName = officeFromDetails
      }
      if (officeName === 'Unknown' && log.entity === 'License') officeName = 'Global Inventory'

      if (!equipmentRecord && (details.equipmentType?.name || details.equipmentTypeName || details.equipmentTypeId)) {
        equipmentRecord = {
          equipmentType: {
            name: details.equipmentType?.name || details.equipmentTypeName || 'Unknown',
          },
          assetTag: details.assetTag || null,
          serialNumber: details.serialNumber || null,
          imei: details.imei || null,
        }
      }
      if (!equipmentRecord && inventoryLabels[log.entity]) {
        equipmentRecord = {
          equipmentType: { name: details.name || details.productName || inventoryLabels[log.entity] },
          assetTag: details.assetTag || null,
          serialNumber: details.serialNumber || details.assetTag || details.licenseKey || null,
          imei: details.imei || null,
        }
      }

      const normalizedChange = {
        id: log.id,
        inventoryGroupKey: groupKeyByAuditId.get(log.id) || '',
        user: log.user,
        action: log.action,
        entity: log.entity === 'Assignment' || log.entity === 'Transfer' ? 'Equipment' : log.entity,
        entityId: log.entityId,
        details: log.details,
        enrichedDetails: details,
        humanReadableDetails: null,
        createdAt: log.createdAt,
        office: {
          id: officeId || officeName,
          name: officeName,
        },
        equipment: equipmentRecord
            ? {
              equipmentType: { name: equipmentRecord.equipmentType?.name || 'Unknown' },
              assetTag: equipmentRecord.assetTag || null,
              serialNumber: equipmentRecord.serialNumber || null,
              imei: equipmentRecord.imei || null,
            }
          : null,
      }

      return isValidInventoryChange(normalizedChange) ? [normalizedChange] : []
    })

    const groupsByKey = new Map<string, any>()

    for (const change of enrichedChanges) {
      const createdAt = new Date(change.createdAt)
      const dateKey = toDateKey(createdAt)
      const employeeKey = change.action === 'ASSIGN'
        ? change.enrichedDetails?.employee?.id || change.enrichedDetails?.employeeId || ''
        : ''
      const groupOfficeId = change.office.id || change.office.name || 'Unknown'
      const fallbackKey = employeeKey
        ? `${groupOfficeId}-${change.entity}-${change.action}-${dateKey}-${employeeKey}`
        : `${groupOfficeId}-${change.entity}-${change.action}-${dateKey}`
      const key = change.inventoryGroupKey || fallbackKey

      if (!groupsByKey.has(key)) {
        groupsByKey.set(key, {
          officeId: groupOfficeId,
          office: change.office.name,
          action: change.action,
          changeDate: change.createdAt,
          changes: [],
          sortTime: createdAt.getTime(),
          stableKey: key,
        })
      }

      const group = groupsByKey.get(key)
      group.changes.push(change)
      if (createdAt.getTime() > group.sortTime) group.changeDate = change.createdAt
      group.sortTime = Math.max(group.sortTime, createdAt.getTime())
    }

    const groups = Array.from(groupsByKey.values())

    groups.sort((a, b) => b.sortTime - a.sortTime || b.stableKey.localeCompare(a.stableKey))

    let jiraBaseUrl: string | null = null
    if (ticketIntegration?.enabled && ticketIntegration.config) {
      try {
        const config = normalizeTicketSettingsConfig(JSON.parse(ticketIntegration.config))
        if (config.urlTemplate && typeof config.urlTemplate === 'string') {
          jiraBaseUrl = config.urlTemplate
        }
      } catch {
        jiraBaseUrl = null
      }
    }

    return {
      groups: groups.map(({ sortTime, stableKey, ...group }) => group),
      offices,
      page,
      totalPages,
      totalGroups,
      summary: {
        changedItems: Number(summaryRow?.changedItems || 0),
        officeCount: Number(summaryRow?.officeCount || 0),
        latestChangeDate: summaryRow?.latestChangeDate || null,
      },
      jiraBaseUrl,
    }
  } catch (error) {
    throw error
  }
}
