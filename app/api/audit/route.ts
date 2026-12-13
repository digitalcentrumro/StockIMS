import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { dateInputToUtc } from '@/lib/history-time'
import { formatAuditDate, formatInventoryConsumableAuditDetails, humanizeIsoDatesInAuditText } from '@/lib/audit-formatters'
import { isSecondaryEquipmentBatchDetails } from '@/lib/audit-batches'
import { maskLicenseKeyForAudit } from '@/lib/license-key-mask'
import { redactAuditDetailsJson } from '@/lib/audit-redaction'
import { ensureEquipmentSerialsInAuditText, formatEquipmentIdentity } from '@/lib/audit-equipment-details'
import { formatLicenseProductAuditDetails, formatOfficeEquipmentTransferAuditDetails } from '@/lib/audit-entity-details'

const LEGACY_NETWORKING_FILTER = {
  AND: [
    { entity: 'Equipment' },
    { details: { contains: '"fromEquipmentId":' } },
    { details: { contains: '"toEquipmentId":' } },
    { details: { contains: '"connectionType":' } },
  ],
}

function formatStatusLabel(status?: string | null): string {
  if (!status) return 'Unknown'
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
  return labels[status] || status.replace(/_/g, ' ')
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value
    }
  }
  return null
}

function isFailedLoginAction(action: string, details: any): boolean {
  return action === 'LOGIN_FAILED' || (action === 'LOGIN' && details?.success === false)
}

function isLegacyIntegrationConfigDetails(entity: string, details: any): boolean {
  return entity === 'Equipment' && Array.isArray(details?.configKeys) && typeof details?.name === 'string'
}

function formatIntegrationDisplayName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return 'Integration'
  const names: Record<string, string> = {
    azure_sso: 'Azure SSO',
    stocky_ai: 'Stocky AI',
    ticket_settings: 'Custom Ticket Settings',
    qr_protection: 'QR Protection',
    costs_currency: 'Costs and Currency',
    license_inventory_settings: 'License Inventory Settings',
  }
  return names[value] || value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams
    const permissions = await requireAuth()
    const requestedUserId = searchParams.get('userId')
    const canViewScopedUser = Boolean(requestedUserId && (
      requestedUserId === permissions.userId
      || permissions.hasFullAccess
      || permissions.permissions['manage.users'] === true
    ))
    if (!permissions.hasFullAccess && permissions.permissions['audit.view'] !== true && !canViewScopedUser) {
      throw new Error('Forbidden: Audit access is required unless you are viewing your own user activity.')
    }
    const entity = searchParams.get('entity')
    const entityId = searchParams.get('entityId')
    const entityIds = (searchParams.get('entityIds') || '').split(',').filter(Boolean).slice(0, 100)
    const userId = searchParams.get('userId')
    const enriched = searchParams.get('enriched') === 'true'
    const limit = parseInt(searchParams.get('limit') || '100')
    const offset = parseInt(searchParams.get('offset') || '0')
    const since = searchParams.get('since')
    const dateFrom = searchParams.get('dateFrom')
    const dateTo = searchParams.get('dateTo')
    const timezoneOffset = Number(searchParams.get('timezoneOffset') || '0')
    const search = searchParams.get('search')?.trim()

    const filters: any[] = []
    const activityCategory = searchParams.get('activityCategory')
    const legacyNetworkingEquipmentTypeIds = (
      await prisma.networkingEquipmentType.findMany({ select: { id: true } })
    ).map((type) => type.id)
    const legacyNetworkingEquipmentTypeIdSet = new Set(legacyNetworkingEquipmentTypeIds)
    const legacyNetworkingEquipmentTypeFilter = {
      entity: 'Equipment',
      entityId: { in: legacyNetworkingEquipmentTypeIds },
    }
    if (entity === 'NetworkingConnection') {
      filters.push({ OR: [{ entity: 'NetworkingConnection' }, LEGACY_NETWORKING_FILTER] })
    } else if (entity === 'NetworkingEquipmentType') {
      filters.push({ OR: [{ entity: 'NetworkingEquipmentType' }, legacyNetworkingEquipmentTypeFilter] })
    } else if (entity) {
      filters.push(entity === 'Equipment'
        ? { entity, NOT: { OR: [LEGACY_NETWORKING_FILTER, legacyNetworkingEquipmentTypeFilter] } }
        : { entity })
    }
    if (entityId) filters.push({ entityId })
    if (entityIds.length) filters.push({ entityId: { in: entityIds } })
    if (userId) filters.push({ userId })
    if (activityCategory === 'people') filters.push({ entity: { in: ['Employee', 'EmployeeNote', 'EmployeeDocument'] } })
    if (activityCategory === 'licenses') filters.push({ entity: { in: ['License', 'LicenseCategory', 'LicenseProduct'] } })
    if (activityCategory === 'networking') filters.push({ entity: { in: ['NetworkingEquipment', 'NetworkingEquipmentType', 'NetworkingConnection'] } })
    if (activityCategory === 'board') filters.push({ entity: 'BoardItem' })
    if (activityCategory === 'security') filters.push({ action: { in: ['LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'SECURITY_UPDATE'] } })
    if (activityCategory === 'asset-lifecycle') filters.push({ OR: [
      { entity: { in: ['Assignment', 'Transfer', 'OfficeEquipmentAssignment', 'MaintenanceRecord', 'MaintenanceAttachment'] } },
      { action: { in: ['ASSIGN', 'UNASSIGN', 'TRANSFER', 'RECOVER', 'RETURN', 'RETIRE', 'SEND_TO_REPAIR', 'RETURN_FROM_REPAIR'] } },
    ] })
    if (activityCategory === 'inventory') filters.push({
      entity: { in: ['Equipment', 'EquipmentNote', 'EquipmentQr', 'EquipmentCategory', 'EquipmentType', 'InventoryAccessory', 'AccessoryCategory', 'InventoryConsumable', 'ConsumableCategory', 'InventoryComponent', 'ComponentCategory'] },
      action: { notIn: ['ASSIGN', 'UNASSIGN', 'TRANSFER', 'RECOVER', 'RETURN', 'RETIRE', 'SEND_TO_REPAIR', 'RETURN_FROM_REPAIR'] },
    })
    if (activityCategory === 'administration') filters.push({ entity: { in: ['User', 'Role', 'UserInvite', 'Office', 'ImportJob', 'LabelTemplate', 'Integration', 'Backup', 'Settings'] } })
    if (activityCategory === 'other') filters.push({
      NOT: {
        OR: [
          { action: { in: ['LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'SECURITY_UPDATE', 'ASSIGN', 'UNASSIGN', 'TRANSFER', 'RECOVER', 'RETURN', 'RETIRE', 'SEND_TO_REPAIR', 'RETURN_FROM_REPAIR'] } },
          { entity: { in: ['Employee', 'EmployeeNote', 'EmployeeDocument', 'License', 'LicenseCategory', 'LicenseProduct', 'NetworkingEquipment', 'NetworkingEquipmentType', 'NetworkingConnection', 'BoardItem', 'Assignment', 'Transfer', 'OfficeEquipmentAssignment', 'MaintenanceRecord', 'MaintenanceAttachment', 'Equipment', 'EquipmentNote', 'EquipmentQr', 'EquipmentCategory', 'EquipmentType', 'InventoryAccessory', 'AccessoryCategory', 'InventoryConsumable', 'ConsumableCategory', 'InventoryComponent', 'ComponentCategory', 'User', 'Role', 'UserInvite', 'Office', 'ImportJob', 'LabelTemplate', 'Integration', 'Backup', 'Settings'] } },
        ],
      },
    })
    if (since) {
      const sinceDate = new Date(since)
      if (!Number.isNaN(sinceDate.getTime())) {
        filters.push({ createdAt: { gte: sinceDate } })
      }
    }
    if (dateFrom) {
      const fromDate = dateInputToUtc(dateFrom, Number.isFinite(timezoneOffset) ? timezoneOffset : 0)
      if (!Number.isNaN(fromDate.getTime())) filters.push({ createdAt: { gte: fromDate } })
    }
    if (dateTo) {
      const toDate = dateInputToUtc(dateTo, Number.isFinite(timezoneOffset) ? timezoneOffset : 0, true)
      if (!Number.isNaN(toDate.getTime())) filters.push({ createdAt: { lte: toDate } })
    }
    if (search) {
      // Details are returned through the redaction pipeline below, so it is safe
      // to search inventory identifiers and human-readable audit context here
      // without exposing credentials in the response.
      filters.push({ OR: [
        { action: { contains: search, mode: 'insensitive' } },
        { entity: { contains: search, mode: 'insensitive' } },
        { user: { is: { name: { contains: search, mode: 'insensitive' } } } },
        { user: { is: { username: { contains: search, mode: 'insensitive' } } } },
        { details: { contains: search, mode: 'insensitive' } },
      ] })
    }
    
    const action = searchParams.get('action')
    if (action === 'LOGIN_FAILED') {
      filters.push({ OR: [
        { action: 'LOGIN_FAILED' },
        { action: 'LOGIN', details: { contains: '"success":false' } },
      ] })
    } else if (action === 'LOGIN') {
      filters.push({ action: 'LOGIN', NOT: { details: { contains: '"success":false' } } })
    } else if (action === 'CONNECT') {
      filters.push({ OR: [
        { action: 'CONNECT' },
        { AND: [{ action: 'CREATE' }, LEGACY_NETWORKING_FILTER] },
      ] })
    } else if (action === 'DISCONNECT') {
      filters.push({ OR: [
        { action: 'DISCONNECT' },
        { AND: [{ action: 'DELETE' }, LEGACY_NETWORKING_FILTER] },
      ] })
    } else if (action) {
      filters.push(action === 'CREATE' || action === 'DELETE'
        ? { action, NOT: LEGACY_NETWORKING_FILTER }
        : { action })
    }
    const where: any = filters.length > 0 ? { AND: filters } : {}

    const batchCandidates = await prisma.auditLog.findMany({
      where: {
        AND: [
          where,
          {
            entity: 'Equipment',
            action: 'CREATE',
            details: { contains: '"itemNumber":' },
          },
        ],
      },
      select: { id: true, details: true },
    })
    const hiddenBatchIds = batchCandidates.reduce<string[]>((ids, candidate) => {
      if (isSecondaryEquipmentBatchDetails(candidate.details)) ids.push(candidate.id)
      return ids
    }, [])
    const paginationWhere = hiddenBatchIds.length > 0
      ? { AND: [where, { id: { notIn: hiddenBatchIds } }] }
      : where

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where: paginationWhere,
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
        take: limit,
        skip: offset,
      }),
      prisma.auditLog.count({ where: paginationWhere }),
    ])
    const sanitizedLogs = logs.map((log) => ({
      ...log,
      details: redactAuditDetailsJson(log.details),
    }))

    // If enriched is requested, add detailed information
    if (enriched) {
      const enrichedLogs = await Promise.all(
        sanitizedLogs.map(async (log) => {
          const enriched: any = {
            ...log,
            enrichedDetails: null,
            humanReadableDetails: '',
          }

          try {
            const details = log.details ? JSON.parse(log.details) : {}
            const isLegacyNetworkingConnection =
              log.entity === 'Equipment' &&
              typeof details.fromEquipmentId === 'string' &&
              typeof details.toEquipmentId === 'string' &&
              typeof details.connectionType === 'string'
            const isNetworkingConnectionLog = log.entity === 'NetworkingConnection' || isLegacyNetworkingConnection
            const isLegacyNetworkingEquipmentType =
              log.entity === 'Equipment' &&
              typeof log.entityId === 'string' &&
              legacyNetworkingEquipmentTypeIdSet.has(log.entityId)

            if (isNetworkingConnectionLog) {
              enriched.entity = 'NetworkingConnection'
              if (log.action === 'CREATE') enriched.action = 'CONNECT'
              if (log.action === 'DELETE') enriched.action = 'DISCONNECT'
            }
            if (isLegacyNetworkingEquipmentType) enriched.entity = 'NetworkingEquipmentType'

            if (log.entity === 'User' && isFailedLoginAction(log.action, details)) {
              enriched.action = 'LOGIN_FAILED'
              enriched.enrichedDetails = details
              enriched.humanReadableDetails = `Failed login for ${details.username || 'unknown user'}${details.reason ? `: ${details.reason}` : ''}`
            } else if (log.entity === 'User' && log.action === 'LOGIN') {
              enriched.enrichedDetails = details
              enriched.humanReadableDetails = 'Logged in'
            } else if (log.entity === 'User' && log.action === 'LOGOUT') {
              enriched.enrichedDetails = details
              enriched.humanReadableDetails = 'Logged out'
            } else if (log.entity === 'User' && log.action === 'DELETE') {
              const deletedName = firstString(details.targetUserName, details.userName, details.name) || 'Unknown user'
              enriched.enrichedDetails = { ...details, deletedUserName: deletedName }
              enriched.humanReadableDetails = `Deleted user account: ${deletedName}${details.targetUsername ? ` (@${details.targetUsername})` : ''}`
            }

            if (log.entity === 'EquipmentQr' || (log.entity === 'Equipment' && details.qrMode)) {
              enriched.enrichedDetails = details
              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = details.qrMode === 'group'
                  ? `Created shared equipment QR${details.groupName ? `: ${details.groupName}` : ''}`
                  : `Created individual equipment QR code${Array.isArray(details.equipmentIds) && details.equipmentIds.length > 1 ? `s for ${details.equipmentIds.length} items` : ''}`
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = details.qrMode === 'group'
                  ? `Revoked shared equipment QR${details.groupName ? `: ${details.groupName}` : ''}`
                  : `Revoked individual equipment QR${details.assetTag ? ` for ${details.assetTag}` : ''}`
              }
            }

            // Legacy QR protection logs were stored as Equipment entries.
            if (log.entity === 'Equipment' && details.integration === 'qr_protection') {
              enriched.entity = 'Integration'
              enriched.enrichedDetails = {
                ...details,
                integrationName: 'QR Protection',
              }

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = 'Configured QR Protection integration'
              } else if (log.action === 'UPDATE') {
                const statusText = details.enabled === true ? 'Enabled' : details.enabled === false ? 'Disabled' : 'Updated'
                enriched.humanReadableDetails = `${statusText} QR Protection integration`
              }
            }

            if (isLegacyIntegrationConfigDetails(log.entity, details)) {
              enriched.entity = 'Integration'
              enriched.enrichedDetails = {
                ...details,
                integrationName: formatIntegrationDisplayName(details.name),
              }
              const statusText = details.enabled === true ? 'Enabled' : details.enabled === false ? 'Disabled' : 'Updated'
              enriched.humanReadableDetails = `${statusText} ${formatIntegrationDisplayName(details.name)} integration`
            }

            // Equipment CREATE actions - handle batch items
            if (
              log.entity === 'Equipment' &&
              log.action === 'CREATE' &&
              !details.integration &&
              !details.qrMode &&
              !isLegacyNetworkingConnection &&
              !isLegacyNetworkingEquipmentType &&
              !isLegacyIntegrationConfigDetails(log.entity, details)
            ) {
              const [equipmentRecord, office, equipmentType] = await Promise.all([
                log.entityId
                  ? prisma.equipment.findUnique({
                      where: { id: log.entityId },
                      include: {
                        office: { select: { id: true, name: true } },
                        equipmentType: { select: { id: true, name: true } },
                      },
                    })
                  : Promise.resolve(null),
                details.officeId
                  ? prisma.office.findUnique({
                      where: { id: details.officeId },
                      select: { id: true, name: true },
                    })
                  : Promise.resolve(null),
                details.equipmentTypeId
                  ? prisma.equipmentType.findUnique({
                      where: { id: details.equipmentTypeId },
                      select: { id: true, name: true },
                    })
                  : Promise.resolve(null),
              ])
              const officeName = firstString(equipmentRecord?.office?.name, office?.name, details.officeName, details.office?.name)
              const equipmentTypeName = firstString(equipmentRecord?.equipmentType?.name, equipmentType?.name, details.equipmentTypeName, details.equipmentType?.name)
              const resolvedOfficeId = firstString(equipmentRecord?.officeId, office?.id, details.officeId)
              const resolvedEquipmentTypeId = firstString(equipmentRecord?.equipmentTypeId, equipmentType?.id, details.equipmentTypeId)

              // Check if this is part of a batch - detect by quantity and itemNumber in details
              // If quantity > 1, this is part of a batch
              const isPartOfBatch = details.quantity && details.quantity > 1 && details.itemNumber
              
              if (isPartOfBatch) {
                // This is part of a batch - find all items in the batch
                const logTime = new Date(log.createdAt)
                const timeWindowStart = new Date(logTime.getTime() - 10000) // 10 seconds before
                const timeWindowEnd = new Date(logTime.getTime() + 10000) // 10 seconds after

                // Find other equipment creation logs in the same batch
                const batchLogs = await prisma.auditLog.findMany({
                  where: {
                    userId: log.userId,
                    entity: 'Equipment',
                    action: 'CREATE',
                    createdAt: {
                      gte: timeWindowStart,
                      lte: timeWindowEnd,
                    },
                  },
                  orderBy: { createdAt: 'asc' },
                  take: 500,
                })

                // Filter logs that belong to the same batch (same office, equipment type, and quantity)
                const sameBatchLogs = batchLogs.filter((batchLog) => {
                  try {
                    const batchDetails = batchLog.details ? JSON.parse(batchLog.details) : {}
                    return batchDetails.officeId === details.officeId && 
                           batchDetails.equipmentTypeId === details.equipmentTypeId &&
                           batchDetails.quantity === details.quantity
                  } catch {
                    return false
                  }
                })

                // Only treat as batch if we have multiple items
                if (sameBatchLogs.length > 1) {
                // Create a consistent batch identifier using user, office, equipment type, quantity, and rounded timestamp
                const batchIdentifier = `${log.userId}_${details.officeId}_${details.equipmentTypeId}_${details.quantity}_${Math.floor(logTime.getTime() / 5000)}`
                
                const batchItems = (
                  await Promise.all(
                    sameBatchLogs.map(async (batchLog) => {
                      try {
                        const batchDetails = batchLog.details ? JSON.parse(batchLog.details) : {}
                        if (!batchLog.entityId) {
                          return null
                        }

                        const [batchEquipmentType, equipment] = await Promise.all([
                          batchDetails.equipmentTypeId
                            ? prisma.equipmentType.findUnique({
                                where: { id: batchDetails.equipmentTypeId },
                                select: { name: true },
                              })
                            : Promise.resolve(null),
                          prisma.equipment.findUnique({
                            where: { id: batchLog.entityId },
                            select: {
                              serialNumber: true,
                              imei: true,
                              equipmentType: {
                                select: { name: true },
                              },
                            },
                          }),
                        ])

                        return {
                          id: batchLog.entityId,
                          equipmentType: firstString(equipment?.equipmentType?.name, batchEquipmentType?.name, batchDetails.equipmentTypeName, batchDetails.equipmentType?.name) || 'Equipment',
                          serialNumber: equipment?.serialNumber || batchDetails.serialNumber || null,
                          imei: equipment?.imei || batchDetails.imei || null,
                        }
                      } catch {
                        return null
                      }
                    })
                  )
                ).filter((item): item is { id: string; equipmentType: string; serialNumber: string | null; imei: string | null } => item !== null)

                  // Only mark the FIRST item (itemNumber === 1) as the batch representative
                  const isBatchRepresentative = details.itemNumber === 1
                  
                  // Assign the same batch identifier to all items in the batch
                  enriched.enrichedDetails = {
                    ...details,
                    officeName,
                    officeId: resolvedOfficeId,
                    equipmentTypeId: resolvedEquipmentTypeId,
                    equipmentTypeName,
                    isBatch: true,
                    batchIdentifier: batchIdentifier,
                    isBatchRepresentative: isBatchRepresentative,
                  }
                  
                  if (isBatchRepresentative) {
                    // First item gets the batch items list and full details
                    enriched.enrichedDetails.batchItems = batchItems
                    enriched.enrichedDetails.batchSize = batchItems.length
                    enriched.humanReadableDetails = `Added to Inventory: ${batchItems.length} item${batchItems.length !== 1 ? 's' : ''} for ${officeName || 'Unknown Office'}`
                  } else {
                    // Other items in batch - mark as batch but no details (will be filtered out)
                    enriched.humanReadableDetails = '' // Will be skipped in display
                  }
                } else {
                  // Single item
                  enriched.enrichedDetails = {
                    ...details,
                    officeName,
                    officeId: resolvedOfficeId,
                    equipmentTypeId: resolvedEquipmentTypeId,
                    equipmentTypeName,
                    serialNumber: equipmentRecord?.serialNumber || details.serialNumber || null,
                    isBatch: false,
                  }

                  enriched.humanReadableDetails = `Added ${formatEquipmentIdentity(equipmentTypeName || 'Equipment', equipmentRecord?.serialNumber || details.serialNumber)} to ${officeName || 'Unknown Office'} Inventory`
                }
              } else {
                // Single item (no quantity or quantity = 1)
                enriched.enrichedDetails = {
                  ...details,
                  officeName,
                  officeId: details.officeId,
                  equipmentTypeName,
                  serialNumber: equipmentRecord?.serialNumber || details.serialNumber || null,
                  isBatch: false,
                }

                enriched.humanReadableDetails = `Added ${formatEquipmentIdentity(equipmentTypeName || 'Equipment', equipmentRecord?.serialNumber || details.serialNumber)} to ${officeName || 'Unknown Office'} Inventory`
              }
            }

            // Transfer actions
            if (log.entity === 'Transfer') {
              const equipment = details.equipmentId
                ? await prisma.equipment.findUnique({
                    where: { id: details.equipmentId },
                    select: {
                      id: true,
                      assetTag: true,
                      serialNumber: true,
                      imei: true,
                      equipmentType: { select: { name: true } },
                    },
                  })
                : null
              const fromEmployee = details.fromEmployeeId
                ? await prisma.employee.findUnique({
                    where: { id: details.fromEmployeeId },
                    select: { id: true, name: true, office: { select: { name: true } } },
                  })
                : null
              const toEmployee = details.toEmployeeId
                ? await prisma.employee.findUnique({
                    where: { id: details.toEmployeeId },
                    select: { id: true, name: true, office: { select: { name: true } } },
                  })
                : null

              const fromEmployeeName = firstString(fromEmployee?.name, details.fromEmployeeName, details.fromEmployee?.name)
              const fromOfficeName = firstString(fromEmployee?.office?.name, details.fromOfficeName, details.fromEmployee?.office?.name)
              const toEmployeeName = firstString(toEmployee?.name, details.toEmployeeName, details.toEmployee?.name)
              const toOfficeName = firstString(toEmployee?.office?.name, details.toOfficeName, details.toEmployee?.office?.name)
              const equipmentTypeName = firstString(equipment?.equipmentType?.name, details.equipmentTypeName, details.equipment?.equipmentType?.name) || 'Equipment'
              const assetTag = firstString(equipment?.assetTag, details.assetTag)
              const serialNumber = firstString(equipment?.serialNumber, details.serialNumber)
              const imei = firstString(equipment?.imei, details.imei)
              const equipmentDisplayName = equipmentTypeName
              const equipmentCount = Number(details.equipmentCount) || 1

              enriched.enrichedDetails = {
                ...details,
                equipmentId: equipment?.id || details.equipmentId,
                equipmentTypeName,
                equipmentDisplayName,
                assetTag,
                serialNumber,
                imei,
                equipmentCount,
                fromEmployeeId: fromEmployee?.id || details.fromEmployeeId,
                fromEmployeeName,
                fromOfficeName,
                toEmployeeId: toEmployee?.id || details.toEmployeeId,
                toEmployeeName,
                toOfficeName,
              }

              enriched.humanReadableDetails = equipmentCount > 1
                ? `Transferred ${equipmentCount} equipment items from ${fromEmployeeName || 'Unknown'} to ${toEmployeeName || 'Unknown'}`
                : `Transferred ${equipmentDisplayName} from ${fromEmployeeName || 'Unknown'} to ${toEmployeeName || 'Unknown'}`
            }

            // License actions
            if (log.entity === 'License') {
              const licenseRecord = log.entityId ? await prisma.license.findUnique({ where: { id: log.entityId }, select: { licenseKey: true, name: true, product: { select: { name: true } } } }) : null
              details.licenseKey = maskLicenseKeyForAudit(details.licenseKey || licenseRecord?.licenseKey)
              details.productName = details.productName || licenseRecord?.product?.name || licenseRecord?.name
              enriched.enrichedDetails = { ...details, ...(enriched.enrichedDetails || {}) }
              if (log.action === 'BULK_RECLAIM') {
                enriched.humanReadableDetails = `Reclaimed bulk assigned licenses from inactive employees back into stock${details.reclaimed ? ` (${details.reclaimed} licenses)` : ''}`
              } else if (log.action === 'ASSIGN') {
                const employee = details.employeeId
                  ? await prisma.employee.findUnique({
                      where: { id: details.employeeId },
                      select: { id: true, name: true, office: { select: { name: true } } },
                    })
                  : null

                const licenseName = details.productName || details.licenseName || 'Unknown License'

                const employeeName = firstString(employee?.name, details.employeeName, details.employee?.name)
                const officeName = firstString(employee?.office?.name, details.officeName, details.employee?.office?.name)

                enriched.enrichedDetails = {
                  ...details,
                  employeeId: employee?.id || details.employeeId,
                  employeeName,
                  officeName,
                }

                enriched.humanReadableDetails = `Assigned license "${licenseName}" to ${employeeName || 'Unknown Employee'}`
              } else if (log.action === 'TRANSFER') {
                const fromEmployee = details.fromEmployeeId
                  ? await prisma.employee.findUnique({
                      where: { id: details.fromEmployeeId },
                      select: { id: true, name: true },
                    })
                  : null
                const toEmployee = details.toEmployeeId
                  ? await prisma.employee.findUnique({
                      where: { id: details.toEmployeeId },
                      select: { id: true, name: true },
                    })
                  : null

                const licenseName = details.productName || details.licenseName || 'Unknown License'

                const fromEmployeeName = firstString(fromEmployee?.name, details.fromEmployeeName, details.fromEmployee?.name)
                const toEmployeeName = firstString(toEmployee?.name, details.toEmployeeName, details.toEmployee?.name)

                enriched.enrichedDetails = {
                  ...details,
                  fromEmployeeName,
                  toEmployeeName,
                }

                enriched.humanReadableDetails = `Transferred license "${licenseName}" from ${fromEmployeeName || 'Unknown Employee'} to ${toEmployeeName || 'Unknown Employee'}`
              } else if (log.action === 'RECOVER') {
                const employee = details.employeeId
                  ? await prisma.employee.findUnique({
                      where: { id: details.employeeId },
                      select: { id: true, name: true },
                    })
                  : null

                const licenseName = details.productName || details.licenseName || 'Unknown License'

                const employeeName = firstString(employee?.name, details.employeeName, details.employee?.name)

                enriched.enrichedDetails = {
                  ...details,
                  employeeName,
                }

                enriched.humanReadableDetails = `Recovered license "${licenseName}" from ${employeeName || 'Unknown Employee'} back in stock`
              } else if (log.action === 'UNASSIGN') {
                const employee = details.employeeId
                  ? await prisma.employee.findUnique({
                      where: { id: details.employeeId },
                      select: { id: true, name: true },
                    })
                  : null
                const licenseName = details.productName || details.licenseName || 'Unknown License'
                const employeeName = firstString(employee?.name, details.employeeName, details.employee?.name)

                enriched.enrichedDetails = {
                  ...details,
                  employeeName,
                }

                enriched.humanReadableDetails = `Unassigned license "${licenseName}" from ${employeeName || 'Unknown Employee'}`
              }
            }

            // Recovery actions
            if (log.action === 'RECOVER' && log.entity === 'Equipment') {
              const fromEmployeeId = details.fromEmployeeId || null
              const fromEmployee = fromEmployeeId
                ? await prisma.employee.findUnique({
                    where: { id: fromEmployeeId },
                    select: { id: true, name: true, office: { select: { name: true } } },
                  })
                : null
              
              const recoveryEquipmentId = details.equipmentId || log.entityId
              const recoveryEquipment = recoveryEquipmentId
                ? await prisma.equipment.findUnique({
                    where: { id: recoveryEquipmentId },
                    select: {
                      equipmentType: { select: { name: true } },
                      serialNumber: true,
                    },
                  })
                : null

              let destinationName = firstString(details.destinationName, details.toOfficeName, details.toEmployeeName)
              let toEmployeeId = null
              let toOfficeId = null
              if (details.recoveryType === 'office' && details.toOfficeId) {
                toOfficeId = details.toOfficeId
                const destOffice = await prisma.office.findUnique({
                  where: { id: details.toOfficeId },
                  select: { name: true },
                })
                destinationName = firstString(destOffice?.name, destinationName)
              } else if (details.recoveryType === 'employee' && details.toEmployeeId) {
                toEmployeeId = details.toEmployeeId
                const destEmployee = await prisma.employee.findUnique({
                  where: { id: details.toEmployeeId },
                  select: { id: true, name: true },
                })
                destinationName = firstString(destEmployee?.name, destinationName)
              }

              const employeeName = firstString(fromEmployee?.name, details.employeeName, details.fromEmployeeName, details.fromEmployee?.name)
              const officeName = firstString(fromEmployee?.office?.name, details.officeName, details.fromOfficeName, details.fromEmployee?.office?.name)
              const equipmentTypeName = firstString(recoveryEquipment?.equipmentType?.name, details.equipmentTypeName, details.equipmentType?.name)
              
              enriched.enrichedDetails = {
                ...details,
                fromEmployeeId: fromEmployee?.id || fromEmployeeId,
                employeeName,
                officeName,
                toEmployeeId: toEmployeeId,
                toOfficeId: toOfficeId,
                destinationName: destinationName,
                recoveryType: details.recoveryType,
                equipmentDisplayName: equipmentTypeName,
                equipmentTypeName,
                serialNumber: recoveryEquipment?.serialNumber || details.serialNumber,
              }

              const recoveredName = equipmentTypeName || 'Unknown Equipment'
              enriched.humanReadableDetails = `Recovered ${recoveredName} from ${employeeName || 'Unknown'} and sent to ${destinationName || 'Unknown'}`
            }

            // Employee actions
            if (log.entity === 'Employee') {
              const employee = log.entityId
                ? await prisma.employee.findUnique({
                    where: { id: log.entityId },
                    select: { id: true, name: true, office: { select: { name: true } } },
                  })
                : null

              const employeeName = firstString(employee?.name, details.employeeName, details.name, details.newName)
              const officeName = firstString(employee?.office?.name, details.officeName, details.office?.name)
              const changes = Array.isArray(details.changes)
                ? details.changes.filter((change: any) => change && (change.label || change.field))
                : []
              const assignmentCounts = details.assignmentCounts || {}
              const assignmentSummary = [
                Number(assignmentCounts.equipment) > 0 ? `${assignmentCounts.equipment} equipment assignment${Number(assignmentCounts.equipment) === 1 ? '' : 's'}` : null,
                Number(assignmentCounts.licenses) > 0 ? `${assignmentCounts.licenses} license assignment${Number(assignmentCounts.licenses) === 1 ? '' : 's'}` : null,
                Number(assignmentCounts.accessories) > 0 ? `${assignmentCounts.accessories} accessory assignment${Number(assignmentCounts.accessories) === 1 ? '' : 's'}` : null,
              ].filter(Boolean)

              enriched.enrichedDetails = {
                ...details,
                employeeId: employee?.id || log.entityId,
                employeeName,
                officeName,
              }

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Created employee: ${employeeName || 'Unknown'}`
              } else if (log.action === 'UPDATE') {
                if (changes.length > 0) {
                  const changeSummary = changes
                    .map((change: any) => `${change.label || change.field} from "${change.from ?? 'Not set'}" to "${change.to ?? 'Not set'}"`)
                    .join('; ')
                  enriched.humanReadableDetails = `Updated employee ${employeeName || 'Unknown'}: ${changeSummary}`
                } else {
                  enriched.humanReadableDetails = `Updated employee: ${employeeName || 'Unknown'}`
                }
              } else if (log.action === 'DELETE') {
                const officeSuffix = officeName ? ` from ${officeName}` : ''
                const assignmentSuffix = assignmentSummary.length > 0 ? `; previous records: ${assignmentSummary.join(', ')}` : ''
                enriched.humanReadableDetails = `Deleted employee ${employeeName || 'Unknown'}${officeSuffix}${assignmentSuffix}`
              } else if (log.action === 'TRACK') {
                enriched.humanReadableDetails = `Started tracking ${employeeName || 'Unknown employee'}`
              } else if (log.action === 'UNTRACK') {
                enriched.humanReadableDetails = `Stopped tracking ${employeeName || 'Unknown employee'}`
              }
              if (log.action === 'BULK_RECLAIM') {
                enriched.humanReadableDetails = `Reclaimed ${details.reclaimed || 0} assigned license${details.reclaimed === 1 ? '' : 's'} back into stock from inactive employees`
              }
            }

            // User UPDATE actions - show what changed
            if (log.entity === 'User' && log.action === 'UPDATE') {
              const user = log.entityId
                ? await prisma.user.findUnique({
                    where: { id: log.entityId },
                    select: { id: true, name: true, username: true, role: true },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                userId: user?.id,
                userName: user?.name,
                userUsername: user?.username,
              }

              // Determine what was updated by checking which fields are in details
              // Note: Details may contain all fields even if not changed, but we'll show what's present
              const changes: string[] = []
              if (details.name !== undefined && details.name !== null && details.name !== '') {
                changes.push('Name')
              }
              if (details.password !== undefined && details.password !== null && details.password !== '') {
                changes.push('Password')
              }
              if (details.role !== undefined && details.role !== null) {
                changes.push('Role')
              }
              if (details.officeIds !== undefined && details.officeIds !== null && Array.isArray(details.officeIds)) {
                changes.push('Office Assignments')
              }

              if (changes.length === 1) {
                // Single change
                enriched.humanReadableDetails = `Updated ${changes[0].toLowerCase()} for ${user?.name || user?.username || 'Unknown'}`
              } else if (changes.length > 1) {
                // Multiple changes - format nicely
                const changesList = changes.map(c => c.toLowerCase()).join(', ')
                enriched.humanReadableDetails = `Updated ${changesList} for ${user?.name || user?.username || 'Unknown'}`
              } else {
                enriched.humanReadableDetails = `Updated user: ${user?.name || user?.username || 'Unknown'}`
              }
              
              // Store individual changes for frontend display
              enriched.enrichedDetails.changes = changes
            }

            // User CREATE actions
            if (log.entity === 'User' && log.action === 'CREATE') {
              const user = log.entityId
                ? await prisma.user.findUnique({
                    where: { id: log.entityId },
                    select: { name: true, username: true },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                userName: user?.name,
                userUsername: user?.username,
              }

              enriched.humanReadableDetails = `Created user: ${user?.name || user?.username || 'Unknown'}`
            }

            // Equipment UPDATE actions
            if (
              log.entity === 'Equipment' &&
              log.action === 'UPDATE' &&
              !isLegacyIntegrationConfigDetails(log.entity, details)
            ) {
              const equipment = log.entityId
                ? await prisma.equipment.findUnique({
                    where: { id: log.entityId },
                    include: {
                      equipmentType: { select: { name: true } },
                      office: { select: { name: true } },
                    },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                equipmentId: log.entityId,
                equipmentTypeName: firstString(equipment?.equipmentType?.name, details.equipmentTypeName, details.equipmentType?.name) || 'Equipment',
                serialNumber: equipment?.serialNumber || details.serialNumber,
                officeName: firstString(equipment?.office?.name, details.officeName, details.office?.name),
              }

              const equipmentTypeName = firstString(equipment?.equipmentType?.name, details.equipmentTypeName, details.equipmentType?.name) || 'Equipment'
              const serialNumber = equipment?.serialNumber || details.serialNumber
              const equipmentDisplay = equipmentTypeName

              // Build list of changes
              const changes: string[] = []
              
              // Check for lifecycle start date
              if (details.lifecycleStartDate !== undefined) {
                if (details.lifecycleStartDate && (!details.oldLifecycleStartDate || details.lifecycleStartDate !== details.oldLifecycleStartDate)) {
                  changes.push(`Lifecycle start date has been set to ${formatAuditDate(details.lifecycleStartDate) || 'an unknown date'}`)
                } else if (!details.lifecycleStartDate && details.oldLifecycleStartDate) {
                  changes.push('Lifecycle start date has been removed')
                }
              }
              
              // Check for status change
              if (details.newStatus && details.oldStatus && details.newStatus !== details.oldStatus) {
                changes.push(
                  `Status changed from ${formatStatusLabel(details.oldStatus)} to ${formatStatusLabel(details.newStatus)}`
                )
              }
              
              // Check for status reason
              if (details.statusReason !== undefined && details.statusReason) {
                changes.push(`Status reason: ${details.statusReason}`)
              }
              
              // Check for serial number change
              if (details.serialNumber !== undefined && details.oldSerialNumber !== undefined && details.serialNumber !== details.oldSerialNumber) {
                changes.push(`Serial number changed from "${details.oldSerialNumber || 'N/A'}" to "${details.serialNumber || 'N/A'}"`)
              }
              
              // Check for IMEI change
              if (details.imei !== undefined && details.oldImei !== undefined && details.imei !== details.oldImei) {
                changes.push(`IMEI changed from "${details.oldImei || 'N/A'}" to "${details.imei || 'N/A'}"`)
              }
              
              // Check for note changes
              if (details.note !== undefined && details.oldNote !== undefined && details.note !== details.oldNote) {
                const oldNotePreview = details.oldNote ? (typeof details.oldNote === 'string' ? details.oldNote.substring(0, 50) : String(details.oldNote).substring(0, 50)) : ''
                const newNotePreview = details.note ? (typeof details.note === 'string' ? details.note.substring(0, 50) : String(details.note).substring(0, 50)) : ''
                changes.push(`Note "${oldNotePreview}${oldNotePreview.length >= 50 ? '...' : ''}" has been edited to "${newNotePreview}${newNotePreview.length >= 50 ? '...' : ''}"`)
              }

              if (changes.length > 0) {
                enriched.humanReadableDetails = `${equipmentDisplay}: ${changes.join(', ')}`
              } else {
                enriched.humanReadableDetails = `Updated ${equipmentDisplay}`
              }
            }

            // Equipment DELETE actions
            if (
              log.entity === 'Equipment' &&
              log.action === 'DELETE' &&
              !isLegacyIntegrationConfigDetails(log.entity, details)
            ) {
              // First try to get names from nested objects in details (common case)
              let officeName = firstString(details.officeName, details.office?.name)
              let equipmentTypeName = firstString(details.equipmentTypeName, details.equipmentType?.name)
              
              // If not found in nested objects, query database
              if (!officeName && (details.officeId || details.officeld)) {
                const office = await prisma.office.findUnique({
                  where: { id: details.officeId || details.officeld },
                  select: { name: true },
                })
                officeName = office?.name || null
              }
              
              if (!equipmentTypeName && (details.equipmentTypeId || details.equipmentTypeld)) {
                const equipmentType = await prisma.equipmentType.findUnique({
                  where: { id: details.equipmentTypeId || details.equipmentTypeld },
                  select: { name: true },
                })
                equipmentTypeName = equipmentType?.name || null
              }

              const equipmentName = equipmentTypeName || 'Equipment'
              const finalOfficeName = officeName || 'Unknown Office'
              const serialNumber = details.serialNumber || null

              // Create human-readable text
              const detailText = `Removed ${equipmentName} from ${finalOfficeName} inventory`

              enriched.enrichedDetails = {
                ...details,
                officeName: finalOfficeName,
                equipmentTypeName: equipmentName,
                serialNumber: serialNumber,
              }

              enriched.humanReadableDetails = detailText
            }

            // License actions
            if (log.entity === 'License') {
              const license = log.entityId
                ? await prisma.license.findUnique({
                    where: { id: log.entityId },
                  include: {
                    category: { select: { name: true } },
                    product: { select: { name: true } },
                  },
                })
                : null

              const category = details.categoryId
                ? await prisma.licenseCategory.findUnique({
                    where: { id: details.categoryId },
                    select: { name: true },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                licenseName: license?.product?.name || details.productName || license?.name || details.name,
                categoryName: license?.category?.name || category?.name || details.categoryName,
                categoryId: details.categoryId || license?.categoryId,
              }

              if (log.action === 'CREATE') {
                if (details.bulk && details.count) {
                  enriched.humanReadableDetails = `Added ${details.count} license${details.count > 1 ? 's' : ''} to ${category?.name || license?.category?.name || details.categoryName || 'Unknown Category'} category`
                } else {
                  enriched.humanReadableDetails = `Added license "${license?.product?.name || details.productName || license?.name || details.name || 'Unknown'}" to ${category?.name || license?.category?.name || details.categoryName || 'Unknown Category'} category`
                }
              } else if (log.action === 'UPDATE') {
                enriched.humanReadableDetails = `Updated license "${license?.product?.name || details.productName || license?.name || details.name || 'Unknown'}" in ${category?.name || license?.category?.name || details.categoryName || 'Unknown Category'} category`
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Deleted license "${license?.product?.name || details.productName || license?.name || details.name || 'Unknown'}" from ${category?.name || license?.category?.name || details.categoryName || 'Unknown Category'} category`
              }
            }

            if (log.entity === 'InventoryAccessory') {
              const accessory = log.entityId
                ? await prisma.inventoryAccessory.findUnique({
                    where: { id: log.entityId },
                    include: {
                      office: { select: { id: true, name: true } },
                      accessoryCategory: { select: { name: true } },
                    },
                  })
                : null
              const employeeId = firstString(details.toEmployeeId, details.employeeId)
              const employee = employeeId
                ? await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, name: true } })
                : null
              const fromEmployee = details.fromEmployeeId
                ? await prisma.employee.findUnique({ where: { id: details.fromEmployeeId }, select: { id: true, name: true } })
                : null
              const accessoryName = firstString(accessory?.name, details.accessoryName, details.name) || 'Unknown Accessory'
              const officeName = firstString(accessory?.office?.name, details.officeName) || 'Unknown Office'
              const employeeName = firstString(employee?.name, details.toEmployeeName, details.employeeName) || 'Unknown Employee'
              const fromEmployeeName = firstString(fromEmployee?.name, details.fromEmployeeName) || 'Unknown Employee'

              enriched.enrichedDetails = {
                ...details,
                accessoryName,
                officeId: accessory?.office?.id || details.officeId,
                officeName,
                categoryName: accessory?.accessoryCategory?.name || details.categoryName || details.category,
                employeeId: employee?.id || employeeId,
                employeeName,
                fromEmployeeId: fromEmployee?.id || details.fromEmployeeId,
                fromEmployeeName,
              }

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Created accessory "${accessoryName}" in ${officeName}`
              } else if (log.action === 'UPDATE') {
                enriched.humanReadableDetails = `Updated accessory "${accessoryName}" in ${officeName}`
              } else if (log.action === 'ASSIGN') {
                enriched.humanReadableDetails = `Assigned accessory "${accessoryName}" to ${employeeName}`
              } else if (log.action === 'UNASSIGN' || log.action === 'RECOVER') {
                enriched.humanReadableDetails = `Unassigned accessory "${accessoryName}" from ${employeeName}`
              } else if (log.action === 'TRANSFER') {
                enriched.humanReadableDetails = `Transferred accessory "${accessoryName}" from ${fromEmployeeName} to ${employeeName}`
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Deleted accessory "${accessoryName}" from ${officeName}`
              }
            }

            if (log.entity === 'InventoryConsumable' || log.entity === 'ConsumableTransaction') {
              const transaction = log.entity === 'ConsumableTransaction' && log.entityId
                ? await prisma.consumableTransaction.findUnique({
                    where: { id: log.entityId },
                    include: {
                      consumable: {
                        include: {
                          office: { select: { id: true, name: true } },
                          consumableCategory: { select: { name: true } },
                        },
                      },
                    },
                  })
                : null
              const consumableId = firstString(transaction?.consumableId, details.consumableId, log.entity === 'InventoryConsumable' ? log.entityId : null)
              const consumable = transaction?.consumable || (consumableId
                ? await prisma.inventoryConsumable.findUnique({
                    where: { id: consumableId },
                    include: {
                      office: { select: { id: true, name: true } },
                      consumableCategory: { select: { name: true } },
                    },
                  })
                : null)
              const consumableName = firstString(consumable?.name, details.consumableName, details.name) || 'Unknown Consumable'
              const officeName = firstString(consumable?.office?.name, details.officeName) || 'Unknown Office'
              let categoryName = firstString(
                consumable?.consumableCategory?.name,
                details.categoryName,
                consumable?.category,
                details.category,
              )
              if (!categoryName && log.action === 'DELETE' && log.entityId) {
                const previousCategoryLog = await prisma.auditLog.findFirst({
                  where: {
                    entity: 'InventoryConsumable',
                    entityId: log.entityId,
                    createdAt: { lt: log.createdAt },
                    details: { contains: '"categoryName":' },
                  },
                  orderBy: { createdAt: 'desc' },
                  select: { details: true },
                })
                try {
                  const previousDetails = previousCategoryLog?.details
                    ? JSON.parse(previousCategoryLog.details)
                    : {}
                  categoryName = firstString(previousDetails.categoryName, previousDetails.category)
                } catch {
                  // Keep the safe fallback below when a legacy audit payload is malformed.
                }
              }
              categoryName ||= 'Uncategorized'
              const displayAction = log.action === 'UPSERT'
                ? details.operation === 'updated' ? 'UPDATE' : 'CREATE'
                : transaction?.action || log.action

              enriched.enrichedDetails = {
                ...details,
                consumableId,
                consumableName,
                officeId: consumable?.office?.id || details.officeId,
                officeName,
                categoryName,
                assetTag: consumable?.assetTag || details.assetTag,
              }
              enriched.action = displayAction
              enriched.humanReadableDetails = formatInventoryConsumableAuditDetails(displayAction, {
                name: consumableName,
                category: categoryName,
                officeName,
                quantity: transaction?.quantity ?? details.quantity,
                nextQuantity: details.nextQuantity ?? consumable?.quantity,
                unit: firstString(consumable?.unit, details.unit),
              })
            }

            if (log.entity === 'InventoryComponent') {
              const component = log.entityId
                ? await prisma.inventoryComponent.findUnique({
                    where: { id: log.entityId },
                    include: {
                      office: { select: { id: true, name: true } },
                      componentCategory: { select: { name: true } },
                      installedEquipment: { include: { equipmentType: { select: { name: true } } } },
                    },
                  })
                : null
              const componentName = firstString(component?.name, details.componentName, details.name) || 'Unknown Component'
              const officeName = firstString(component?.office?.name, details.officeName) || 'Unknown Office'
              const equipmentName = firstString(
                component?.installedEquipment?.equipmentType?.name,
                details.equipmentTypeName,
                details.previousEquipmentName,
              )

              enriched.enrichedDetails = {
                ...details,
                componentName,
                officeId: component?.office?.id || details.officeId,
                officeName,
                categoryName: component?.componentCategory?.name || details.categoryName || component?.componentType,
                equipmentName,
                equipmentDisplayName: equipmentName,
              }

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Created component "${componentName}" in ${officeName}`
              } else if (log.action === 'UPDATE') {
                enriched.humanReadableDetails = `Updated component "${componentName}" in ${officeName}`
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Deleted component "${componentName}" from ${officeName}`
              } else if (log.action === 'INSTALL') {
                enriched.humanReadableDetails = `Installed component "${componentName}" on ${equipmentName || 'equipment'}`
              } else if (log.action === 'RETURN' || (log.action === 'UNINSTALL' && details.destination === 'RETURN_TO_STOCK')) {
                enriched.humanReadableDetails = `Returned component "${componentName}"${equipmentName ? ` from ${equipmentName}` : ''} to stock in ${officeName}`
              } else if (log.action === 'RETIRE' || (log.action === 'UNINSTALL' && details.destination === 'RETIRE')) {
                enriched.humanReadableDetails = `Retired component "${componentName}"${equipmentName ? ` from ${equipmentName}` : ''} in ${officeName}`
              }
            }

            // Assignment actions (equipment assignments and license assignments)
            if (log.entity === 'Assignment') {
              if (details.licenseId) {
                const employeeId = details.employeeId || null
                const employee = employeeId
                  ? await prisma.employee.findUnique({
                      where: { id: employeeId },
                      select: { id: true, name: true },
                    })
                  : null

                const license = await prisma.license.findUnique({
                  where: { id: details.licenseId },
                  select: {
                    name: true,
                    product: { select: { name: true } },
                    category: { select: { name: true } },
                  },
                })

                const fromEmployee = details.fromEmployeeId
                  ? await prisma.employee.findUnique({
                      where: { id: details.fromEmployeeId },
                      select: { id: true, name: true },
                    })
                  : null
                const toEmployee = details.toEmployeeId
                  ? await prisma.employee.findUnique({
                      where: { id: details.toEmployeeId },
                      select: { id: true, name: true },
                    })
                  : null

                const licenseName = firstString(
                  license?.product?.name,
                  details.productName,
                  license?.name,
                  details.licenseName,
                  details.license?.name,
                ) || 'Unknown License'
                const employeeName = firstString(employee?.name, details.employeeName, details.employee?.name) || 'Unknown Employee'
                const fromEmployeeName = firstString(fromEmployee?.name, details.fromEmployeeName, details.fromEmployee?.name) || 'Unknown Employee'
                const toEmployeeName = firstString(toEmployee?.name, details.toEmployeeName, details.toEmployee?.name) || 'Unknown Employee'

                enriched.enrichedDetails = {
                  ...details,
                  employeeId: employee?.id || employeeId,
                  employeeName,
                  fromEmployeeName,
                  toEmployeeName,
                  licenseId: details.licenseId,
                  licenseName,
                  categoryName: firstString(license?.category?.name, details.categoryName),
                }

                if (log.action === 'TRANSFER') {
                  enriched.humanReadableDetails = `Transferred ${licenseName} from ${fromEmployeeName} to ${toEmployeeName}`
                } else if (log.action === 'RECOVER') {
                  enriched.humanReadableDetails = `Recovered ${licenseName} from ${employeeName}`
                } else if (log.action === 'UNASSIGN' || log.action === 'DELETE') {
                  enriched.humanReadableDetails = `Unassigned ${licenseName} from ${employeeName}`
                } else {
                  enriched.humanReadableDetails = `Assigned ${licenseName} to ${employeeName}`
                }
              } else {
                let assignmentData: any = null
                if (log.entityId) {
                  try {
                    assignmentData = await prisma.equipmentAssignment.findUnique({
                      where: { id: log.entityId },
                      include: {
                        equipment: {
                          include: {
                            equipmentType: {
                              select: { id: true, name: true },
                            },
                          },
                        },
                        employee: {
                          select: { id: true, name: true, office: { select: { name: true } } },
                        },
                      },
                    })
                  } catch (error) {
                    // Assignment might have been deleted, continue with details only
                  }
                }

              // Get employee info - prefer from assignment, then details, then fetch
              let employeeId = assignmentData?.employee?.id || details.employeeId || null
              let employeeName = firstString(assignmentData?.employee?.name, details.employeeName, details.employee?.name)
              
              if (!employeeName && employeeId) {
                const employee = await prisma.employee.findUnique({
                  where: { id: employeeId },
                  select: { id: true, name: true, office: { select: { name: true } } },
                })
                employeeName = employee?.name || null
              }

              // Get equipment info - prefer from assignment, then details, then fetch
              let equipmentId = assignmentData?.equipment?.id || details.equipmentId || null
              let equipmentTypeName = firstString(
                assignmentData?.equipment?.equipmentType?.name,
                details.equipmentTypeName,
                details.equipment?.equipmentType?.name,
                details.equipmentType?.name,
                details.equipment?.name,
                details.name,
              )
              
              if (!equipmentTypeName && equipmentId) {
                const equipment = await prisma.equipment.findUnique({
                  where: { id: equipmentId },
                  include: {
                    equipmentType: {
                      select: { name: true },
                    },
                  },
                })
                equipmentTypeName = equipment?.equipmentType?.name || null
              }

              // Fallback values
              employeeName = employeeName || 'Unknown Employee'
              equipmentTypeName = equipmentTypeName || 'Unknown Equipment'

              enriched.enrichedDetails = {
                ...details,
                employeeId: employeeId,
                employeeName: employeeName,
                equipmentId: equipmentId,
                equipmentTypeName: equipmentTypeName,
                serialNumber: assignmentData?.equipment?.serialNumber || details.serialNumber || null,
              }

                if (log.action === 'ASSIGN') {
                  enriched.humanReadableDetails = `Assigned ${equipmentTypeName} to ${employeeName}`
                } else if (log.action === 'UNASSIGN' || log.action === 'DELETE') {
                  enriched.humanReadableDetails = `Unassigned ${equipmentTypeName} from ${employeeName}`
                } else {
                  enriched.humanReadableDetails = `${log.action} ${equipmentTypeName} for ${employeeName}`
                }
              }
            }

            // OfficeEquipmentAssignment actions
            if (log.entity === 'OfficeEquipmentAssignment') {
              // Try to get assignment data from database if we have entityId
              let assignmentData: any = null
              if (log.entityId) {
                try {
                  assignmentData = await prisma.officeEquipmentAssignment.findUnique({
                    where: { id: log.entityId },
                    include: {
                      equipment: {
                        include: {
                          equipmentType: {
                            select: { id: true, name: true },
                          },
                        },
                      },
                      office: {
                        select: { id: true, name: true },
                      },
                    },
                  })
                } catch (error) {
                  // Assignment might have been deleted, continue with details only
                }
              }

              // Get office name - prefer from assignment, then details, then fetch
              let officeName = firstString(assignmentData?.office?.name, details.officeName, details.office?.name)
              if (!officeName && (details.officeId || assignmentData?.officeId)) {
                const office = await prisma.office.findUnique({
                  where: { id: details.officeId || assignmentData?.officeId },
                  select: { name: true },
                })
                officeName = office?.name || null
              }
              
              // Get equipment type name - prefer from assignment, then details, then fetch
              let equipmentTypeName = firstString(
                assignmentData?.equipment?.equipmentType?.name,
                details.equipmentTypeName,
                details.equipment?.equipmentType?.name,
                details.equipmentType?.name
              )
              if (!equipmentTypeName) {
                // Try to get from equipmentTypeId in details
                if (details.equipmentTypeId) {
                  const equipmentType = await prisma.equipmentType.findUnique({
                    where: { id: details.equipmentTypeId },
                    select: { name: true },
                  })
                  equipmentTypeName = equipmentType?.name || null
                } else if (assignmentData?.equipment?.equipmentType?.id) {
                  const equipmentType = await prisma.equipmentType.findUnique({
                    where: { id: assignmentData.equipment.equipmentType.id },
                    select: { name: true },
                  })
                  equipmentTypeName = equipmentType?.name || null
                }
              }

              // Fallback values
              equipmentTypeName = equipmentTypeName || 'Unknown Equipment'
              officeName = officeName || 'Unknown Office'
              const serialNumber = firstString(assignmentData?.equipment?.serialNumber, details.serialNumber)
              const equipmentDisplay = formatEquipmentIdentity(equipmentTypeName, serialNumber)
              const fromOfficeName = firstString(details.fromOfficeName)
              const toOfficeName = firstString(details.toOfficeName, assignmentData?.office?.name, officeName)

              enriched.enrichedDetails = {
                ...details,
                officeName: officeName,
                officeId: details.officeId || assignmentData?.officeId,
                equipmentTypeName: equipmentTypeName,
                equipmentTypeId: details.equipmentTypeId || assignmentData?.equipment?.equipmentType?.id,
                equipmentId: details.equipmentId || assignmentData?.equipmentId,
                serialNumber,
                fromOfficeName,
                toOfficeName,
              }

              if (log.action === 'ASSIGN') {
                enriched.humanReadableDetails = `Assigned ${equipmentDisplay} to ${officeName}`
              } else if (log.action === 'UNASSIGN' || log.action === 'DELETE') {
                enriched.humanReadableDetails = `Removed ${equipmentDisplay} from ${officeName}`
              } else if (log.action === 'TRANSFER') {
                enriched.humanReadableDetails = formatOfficeEquipmentTransferAuditDetails({
                  equipmentName: equipmentTypeName,
                  serialNumber,
                  fromOfficeName,
                  toOfficeName,
                })
              } else {
                enriched.humanReadableDetails = `${log.action} ${equipmentDisplay} for ${officeName}`
              }
            }

            // Accessory actions
            if (log.entity === 'InventoryAccessory') {
              const accessory = log.entityId
                ? await prisma.inventoryAccessory.findUnique({
                    where: { id: log.entityId },
                    include: {
                      office: { select: { id: true, name: true } },
                      accessoryCategory: { select: { name: true } },
                    },
                  })
                : null
              const name = details.name || details.accessoryName || accessory?.name || 'Accessory'
              const category = details.categoryName || details.category || accessory?.accessoryCategory?.name || accessory?.category || 'Uncategorized'
              const officeName = details.officeName || details.toOfficeName || accessory?.office?.name || 'Unknown Office'
              const employeeName = details.toEmployeeName || details.employeeName || 'Unknown employee'
              enriched.enrichedDetails = {
                ...details,
                name,
                categoryName: category,
                officeId: details.officeId || accessory?.officeId,
                officeName,
              }
              enriched.humanReadableDetails = log.action === 'CREATE'
                ? details.quantity && Number(details.quantity) > 1
                  ? `Added ${details.quantity} units of ${name} to Accessories Inventory in category ${category} at ${officeName}`
                  : `Added ${name} to Accessories Inventory in category ${category} at ${officeName}`
                : log.action === 'ASSIGN'
                  ? `Assigned ${name} to ${employeeName} at ${officeName}`
                  : log.action === 'TRANSFER'
                    ? `Transferred ${name} from ${details.fromEmployeeName || 'Unknown employee'} to ${employeeName} at ${officeName}`
                    : log.action === 'RECOVER'
                      ? `Recovered ${name} from ${details.employeeName || 'Unknown employee'} to ${officeName}`
                      : `${formatStatusLabel(log.action)} ${name} in Accessories Inventory at ${officeName}`
            }

            if (log.entity === 'InventoryComponent') {
              const component = log.entityId
                ? await prisma.inventoryComponent.findUnique({
                    where: { id: log.entityId },
                    include: {
                      componentCategory: { select: { name: true } },
                      office: { select: { name: true } },
                    },
                  })
                : null
              const name = component?.name || details.componentName || details.name || 'Component'
              const role = details.componentRole || component?.role
              const category = component?.componentCategory?.name || details.categoryName || details.componentType || component?.componentType || 'Uncategorized'
              const officeName = component?.office?.name || details.officeName || 'Unknown Office'
              const equipmentName = details.equipmentTypeName || details.previousEquipmentName || 'equipment'
              enriched.enrichedDetails = {
                ...details,
                componentName: name,
                componentRole: role,
                categoryName: category,
                officeName,
                equipmentName,
                equipmentDisplayName: equipmentName,
              }

              if (log.action === 'INSTALL') {
                if (details.pcBuild && Array.isArray(details.components)) {
                  enriched.humanReadableDetails = `Installed ${details.components.length} PC build components on ${equipmentName}`
                } else if (details.replacedComponentName) {
                  const replacementOutcome = details.replacementDestination === 'RETIRED'
                    ? ' The replaced unit was retired.'
                    : details.replacementDestination === 'RETURN_TO_STOCK'
                      ? ' The replaced unit was returned to stock.'
                      : ''
                  enriched.humanReadableDetails = `Replaced ${details.replacedComponentName} with ${name}${role ? ` (${role})` : ''} on ${equipmentName}.${replacementOutcome}`
                } else {
                  enriched.humanReadableDetails = `Installed ${name}${role ? ` as ${role}` : ''} on ${equipmentName}`
                }
              } else if (log.action === 'RETURN' || log.action === 'RETIRE') {
                enriched.humanReadableDetails = `Removed ${name}${role ? ` (${role})` : ''} from ${equipmentName} and ${log.action === 'RETURN' ? 'returned it to stock' : 'retired it'}`
              } else {
                enriched.humanReadableDetails = log.action === 'UPDATE'
                  ? `Edited and updated ${name} in Components Inventory in category ${category} at ${officeName}`
                  : log.action === 'DELETE'
                    ? `Deleted ${name} from Components Inventory at ${officeName}`
                    : details.quantity && Number(details.quantity) > 1
                      ? `Added ${details.quantity} units of ${name} to Components Inventory in category ${category} at ${officeName}`
                      : `Added ${name} to Components Inventory in category ${category} at ${officeName}`
              }
            }

            if (log.entity === 'LicenseProduct') {
              const productName = firstString(details.productName, details.name) || 'Unknown License'
              enriched.enrichedDetails = { ...details, productName }
              enriched.humanReadableDetails = formatLicenseProductAuditDetails(log.action, productName, {
                archived: details.archived === true,
              })
            }

            if (log.entity === 'EmployeeDocument') {
              const employeeName = details.employeeName || 'Unknown employee'
              const documentName = details.fileName || details.documentType || 'document'
              enriched.enrichedDetails = details
              enriched.humanReadableDetails = typeof details.summary === 'string' && details.summary.trim()
                ? details.summary
                : log.action === 'DELETE'
                  ? `Deleted ${documentName} from ${employeeName}`
                  : `Generated ${documentName} for ${employeeName}`
            }

            if (log.entity === 'ComponentCategory') {
              const categoryName = details.name || 'Component category'
              enriched.enrichedDetails = details
              enriched.humanReadableDetails = log.action === 'DELETE'
                ? `Deleted component category "${categoryName}"`
                : log.action === 'UPDATE'
                  ? `Updated component category "${categoryName}"`
                  : `Created component category "${categoryName}"`
            }

            // NetworkingEquipment actions
            if (log.entity === 'NetworkingEquipment') {
              const equipment = log.entityId
                ? await prisma.networkingEquipment.findUnique({
                    where: { id: log.entityId },
                    include: {
                      type: { select: { name: true } },
                      office: { select: { name: true } },
                    },
                  })
                : null

              const type = details.typeId
                ? await prisma.networkingEquipmentType.findUnique({
                    where: { id: details.typeId },
                    select: { name: true },
                  })
                : null

              const office = details.officeId
                ? await prisma.office.findUnique({
                    where: { id: details.officeId },
                    select: { name: true },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                equipmentName: equipment?.name || details.name,
                equipmentAssetTag: equipment?.assetTag || details.assetTag,
                equipmentSerialNumber: equipment?.serialNumber || details.serialNumber,
                equipmentImei: details.imei,
                typeName: equipment?.type?.name || type?.name || details.typeName,
                officeName: equipment?.office?.name || office?.name || details.officeName,
                status: equipment?.status || details.status,
                ipAddress: equipment?.ipAddress || details.ipAddress,
                macAddress: equipment?.macAddress || details.macAddress,
              }

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Added ${equipment?.type?.name || type?.name || 'Networking Equipment'} "${equipment?.name || details.name || 'Unknown'}" to ${equipment?.office?.name || office?.name || 'Unknown Office'}`
              } else if (log.action === 'UPDATE') {
                enriched.humanReadableDetails = `Updated ${equipment?.type?.name || type?.name || 'Networking Equipment'} "${equipment?.name || details.name || 'Unknown'}" at ${equipment?.office?.name || office?.name || 'Unknown Office'}`
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Removed ${equipment?.type?.name || type?.name || 'Networking Equipment'} "${equipment?.name || details.name || 'Unknown'}" from ${equipment?.office?.name || office?.name || 'Unknown Office'}`
              }
            }

            // Integration actions
            if (log.entity === 'Integration') {
              const integration = log.entityId
                ? await prisma.integration.findUnique({
                    where: { id: log.entityId },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                integrationName: integration?.name || details.name,
                enabled: integration?.enabled !== undefined ? integration.enabled : details.enabled,
                configKeys: details.configKeys || [],
              }

              const integrationName = integration?.name || details.name || details.integration
              const integrationDisplayName = formatIntegrationDisplayName(integrationName)
              
              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Configured ${integrationDisplayName} integration`
              } else if (log.action === 'UPDATE') {
                const statusText = integration?.enabled !== undefined 
                  ? (integration.enabled ? 'enabled' : 'disabled')
                  : details.enabled !== undefined
                  ? (details.enabled ? 'enabled' : 'disabled')
                  : 'updated'
                enriched.humanReadableDetails = `${statusText.charAt(0).toUpperCase() + statusText.slice(1)} ${integrationDisplayName} integration`
              }
            }

            // EquipmentSpec actions
            if (log.entity === 'EquipmentSpec') {
              const spec = log.entityId
                ? await prisma.equipmentSpec.findUnique({
                    where: { id: log.entityId },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                specType: spec?.type || details.type,
                specValue: spec?.value || details.value,
              }

              const typeDisplay = spec?.type || details.type || 'Specification'
              const valueDisplay = spec?.value || details.value || 'Unknown'

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Added ${typeDisplay} specification: ${valueDisplay}`
              } else if (log.action === 'UPDATE') {
                enriched.humanReadableDetails = `Updated ${typeDisplay} specification to: ${valueDisplay}`
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Removed ${typeDisplay} specification: ${valueDisplay}`
              }
            }

            // EmployeeNote actions
            if (log.entity === 'EmployeeNote') {
              const note = log.entityId
                ? await prisma.employeeNote.findUnique({
                    where: { id: log.entityId },
                    include: {
                      employee: { select: { id: true, name: true } },
                      user: { select: { id: true, name: true, username: true } },
                    },
                  })
                : null

              const employee = details.employeeId
                ? await prisma.employee.findUnique({
                    where: { id: details.employeeId },
                    select: { id: true, name: true },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                employeeId: note?.employeeId || details.employeeId,
                employeeName: note?.employee?.name || employee?.name || details.employeeName,
                notePreview: note?.note ? note.note.substring(0, 100) : details.note ? (typeof details.note === 'string' ? details.note.substring(0, 100) : String(details.note).substring(0, 100)) : null,
                userName: note?.user?.name || note?.user?.username || details.userName,
              }

              const employeeName = note?.employee?.name || employee?.name || details.employeeName || 'Unknown Employee'
              const notePreview = note?.note ? note.note.substring(0, 50) : details.note ? (typeof details.note === 'string' ? details.note.substring(0, 50) : String(details.note).substring(0, 50)) : ''

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Added note to ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
              } else if (log.action === 'UPDATE') {
                enriched.humanReadableDetails = `Updated note for ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Deleted note from ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
              }
            }

            // EquipmentType actions
            if (log.entity === 'EquipmentType') {
              const equipmentType = log.entityId
                ? await prisma.equipmentType.findUnique({
                    where: { id: log.entityId },
                    select: { name: true, category: true, isCustom: true },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                equipmentTypeName: equipmentType?.name || details.name,
                category: equipmentType?.category || details.category,
                isCustom: equipmentType?.isCustom !== undefined ? equipmentType.isCustom : details.isCustom,
              }

              const typeName = equipmentType?.name || details.name || 'Equipment Type'
              const category = equipmentType?.category || details.category || 'Unknown Category'
              const isCustom = equipmentType?.isCustom !== undefined ? equipmentType.isCustom : details.isCustom

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Created equipment type "${typeName}" in ${category} category${isCustom ? ' (Custom)' : ''}`
              } else if (log.action === 'UPDATE') {
                // Check for specific changes
                const changes: string[] = []
                if (details.name && details.oldName && details.name !== details.oldName) {
                  changes.push(`name from "${details.oldName}" to "${details.name}"`)
                }
                if (details.category && details.oldCategory && details.category !== details.oldCategory) {
                  changes.push(`category from "${details.oldCategory}" to "${details.category}"`)
                }
                if (details.isCustom !== undefined && details.oldIsCustom !== undefined && details.isCustom !== details.oldIsCustom) {
                  changes.push(`type from ${details.oldIsCustom ? 'Custom' : 'Standard'} to ${details.isCustom ? 'Custom' : 'Standard'}`)
                }
                if (details.defaultCpu !== undefined) changes.push('default CPU')
                if (details.defaultRam !== undefined) changes.push('default RAM')
                if (details.defaultStorage !== undefined) changes.push('default Storage')
                if (details.defaultGpu !== undefined) changes.push('default GPU')

                if (changes.length > 0) {
                  enriched.humanReadableDetails = `Updated equipment type "${typeName}": ${changes.join(', ')}`
                } else {
                  enriched.humanReadableDetails = `Updated equipment type "${typeName}"`
                }
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Deleted equipment type "${typeName}" from ${category} category`
              }
            }

            // Role actions
            if (log.entity === 'Role') {
              const role = log.entityId
                ? await prisma.role.findUnique({
                    where: { id: log.entityId },
                    select: { name: true },
                  })
                : null

              const roleName = log.action === 'CREATE'
                ? firstString(details.name, role?.name)
                : log.action === 'UPDATE'
                  ? firstString(details.newName, details.name, role?.name)
                  : firstString(details.name, details.newName, role?.name)

              enriched.enrichedDetails = {
                ...details,
                roleName,
                oldRoleName: details.oldName,
              }

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Created role "${roleName || 'Unknown Role'}"`
              } else if (log.action === 'UPDATE') {
                if (details.oldName && details.newName && details.oldName !== details.newName) {
                  enriched.humanReadableDetails = `Renamed role from "${details.oldName}" to "${details.newName}"`
                } else {
                  enriched.humanReadableDetails = `Updated role "${roleName || 'Unknown Role'}"`
                }
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Deleted role "${roleName || 'Unknown Role'}"`
              }
            }

            // Office actions
            if (log.entity === 'Office') {
              const office = log.entityId
                ? await prisma.office.findUnique({
                    where: { id: log.entityId },
                    select: { name: true, country: true },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                officeName: office?.name || details.name || details.newName,
                country: office?.country || details.country,
              }

              const officeName = office?.name || details.name || details.newName || 'Unknown Office'

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `Created office "${officeName}"`
              } else if (log.action === 'UPDATE') {
                const changes: string[] = []
                // Check for name change (handle both 'name' and 'newName' fields)
                const oldName = details.oldName
                const newName = details.name || details.newName
                if (oldName && newName && oldName !== newName) {
                  changes.push(`name from "${oldName}" to "${newName}"`)
                }
                // Check for address change
                if (details.address !== undefined && details.oldAddress !== undefined && details.address !== details.oldAddress) {
                  changes.push('address')
                } else if (details.address !== undefined && details.oldAddress === undefined) {
                  changes.push('address')
                }
                // Check for country change
                // First check if country info exists in details
                const hasCountryInDetails = details.country !== undefined
                const hasOldCountryInDetails = details.oldCountry !== undefined
                const currentCountry = office?.country || details.country
                
                if (hasCountryInDetails && hasOldCountryInDetails) {
                  // Both old and new country are in details - compare them
                  if (details.country !== details.oldCountry) {
                    const oldCountry = details.oldCountry || 'Not specified'
                    const newCountry = details.country || 'Not specified'
                    changes.push(`country from "${oldCountry}" to "${newCountry}"`)
                  }
                } else if (hasCountryInDetails && !hasOldCountryInDetails && details.country !== null) {
                  // Country was added (new country in details but no old country)
                  changes.push(`country set to "${details.country}"`)
                } else if (!hasCountryInDetails && currentCountry) {
                  // Country info not in audit log details, but office has a country now
                  // This means country was likely added in a previous update
                  // We can't determine the exact change, but we can note it
                  changes.push(`country set to "${currentCountry}"`)
                }
                
                // Always generate human-readable details, even if no changes detected
                if (changes.length > 0) {
                  enriched.humanReadableDetails = `Updated office "${officeName}": ${changes.join(', ')}`
                } else {
                  // Even if no changes detected, show a human-readable message
                  enriched.humanReadableDetails = `Updated office "${officeName}"`
                }
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Deleted office "${officeName}"`
              }
            }

            // EquipmentNote actions
            if (log.entity === 'EquipmentNote' || (log.entity === 'Equipment' && log.action === 'NOTE')) {
              const note = log.entityId
                ? await prisma.equipmentNote.findUnique({
                    where: { id: log.entityId },
                    include: {
                      equipment: { 
                        select: { 
                          id: true, 
                          serialNumber: true,
                          equipmentType: { select: { name: true } },
                          office: { select: { id: true, name: true } },
                        } 
                      },
                      user: { select: { id: true, name: true, username: true } },
                    },
                  })
                : null

              const equipment = details.equipmentId
                ? await prisma.equipment.findUnique({
                    where: { id: details.equipmentId },
                    include: {
                      equipmentType: { select: { name: true } },
                      office: { select: { id: true, name: true } },
                    },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                equipmentId: note?.equipmentId || details.equipmentId,
                equipmentTypeName: note?.equipment?.equipmentType?.name || equipment?.equipmentType?.name || 'Equipment',
                serialNumber: note?.equipment?.serialNumber || equipment?.serialNumber,
                officeId: note?.equipment?.office?.id || equipment?.office?.id || details.officeId,
                officeName: note?.equipment?.office?.name || equipment?.office?.name || details.officeName,
                notePreview: note?.note ? note.note.substring(0, 100) : details.note ? (typeof details.note === 'string' ? details.note.substring(0, 100) : String(details.note).substring(0, 100)) : null,
                userName: note?.user?.name || note?.user?.username || details.userName,
              }

              const equipmentTypeName = note?.equipment?.equipmentType?.name || equipment?.equipmentType?.name || 'Equipment'
              const notePreview = note?.note ? note.note.substring(0, 50) : details.note ? (typeof details.note === 'string' ? details.note.substring(0, 50) : String(details.note).substring(0, 50)) : ''
              const officeName = note?.equipment?.office?.name || equipment?.office?.name || details.officeName
              const officeSuffix = officeName ? ` from ${officeName}` : ''

              if (log.action === 'CREATE' || log.action === 'NOTE') {
                enriched.humanReadableDetails = `Added a note to ${equipmentTypeName}${officeSuffix}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
              } else if (log.action === 'UPDATE') {
                enriched.humanReadableDetails = `Edited a note for ${equipmentTypeName}${officeSuffix}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
              } else if (log.action === 'DELETE') {
                enriched.humanReadableDetails = `Deleted a note from ${equipmentTypeName}${officeSuffix}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
              }
            }

            // EquipmentStatusHistory actions (these are usually created automatically, but we'll handle them)
            if (log.entity === 'EquipmentStatusHistory') {
              const statusHistory = log.entityId
                ? await prisma.equipmentStatusHistory.findUnique({
                    where: { id: log.entityId },
                    include: {
                      equipment: { 
                        select: { 
                          serialNumber: true,
                          equipmentType: { select: { name: true } }
                        } 
                      },
                    },
                  })
                : null

              const equipment = details.equipmentId
                ? await prisma.equipment.findUnique({
                    where: { id: details.equipmentId },
                    include: {
                      equipmentType: { select: { name: true } },
                    },
                  })
                : null

              enriched.enrichedDetails = {
                ...details,
                equipmentId: statusHistory?.equipmentId || details.equipmentId,
                equipmentTypeName: statusHistory?.equipment?.equipmentType?.name || equipment?.equipmentType?.name || 'Equipment',
                serialNumber: statusHistory?.equipment?.serialNumber || equipment?.serialNumber,
                fromStatus: statusHistory?.fromStatus || details.fromStatus,
                toStatus: statusHistory?.toStatus || details.toStatus,
                reason: statusHistory?.reason || details.reason,
              }

              const equipmentTypeName = statusHistory?.equipment?.equipmentType?.name || equipment?.equipmentType?.name || 'Equipment'
              const fromStatus = formatStatusLabel(statusHistory?.fromStatus || details.fromStatus)
              const toStatus = formatStatusLabel(statusHistory?.toStatus || details.toStatus)
              const reason = statusHistory?.reason || details.reason

              const equipmentDisplay = equipmentTypeName
              const statusChange = `Changed status from ${fromStatus} to ${toStatus}`
              const reasonText = reason ? `: ${reason}` : ''

              if (log.action === 'CREATE') {
                enriched.humanReadableDetails = `${equipmentDisplay} - ${statusChange}${reasonText}`
              } else {
                enriched.humanReadableDetails = `${equipmentDisplay} - ${statusChange}${reasonText}`
              }
            }

            // NetworkingConnection actions
            if (isNetworkingConnectionLog) {
              const [fromEquipment, toEquipment] = await Promise.all([
                details.fromEquipmentId
                  ? prisma.networkingEquipment.findUnique({
                      where: { id: details.fromEquipmentId },
                      include: {
                        type: { select: { name: true } },
                        office: { select: { name: true } },
                      },
                    }).catch(() => null)
                  : Promise.resolve(null),
                details.toEquipmentId
                  ? prisma.networkingEquipment.findUnique({
                      where: { id: details.toEquipmentId },
                      include: {
                        type: { select: { name: true } },
                        office: { select: { name: true } },
                      },
                    }).catch(() => null)
                  : Promise.resolve(null),
              ])

              const fromName = firstString(fromEquipment?.name, details.fromEquipmentName) || `Equipment (${details.fromEquipmentId?.substring(0, 8)}...)`
              const toName = firstString(toEquipment?.name, details.toEquipmentName) || `Equipment (${details.toEquipmentId?.substring(0, 8)}...)`
              const fromType = firstString(fromEquipment?.type?.name, details.fromEquipmentType)
              const toType = firstString(toEquipment?.type?.name, details.toEquipmentType)
              const officeName = firstString(fromEquipment?.office?.name, toEquipment?.office?.name, details.officeName)
              const connectionType = firstString(details.connectionType) || 'Ethernet'

              enriched.enrichedDetails = {
                ...details,
                fromEquipmentId: details.fromEquipmentId,
                toEquipmentId: details.toEquipmentId,
                fromEquipmentName: fromName,
                toEquipmentName: toName,
                fromEquipmentType: fromType,
                toEquipmentType: toType,
                officeName,
                connectionType,
              }

              if (enriched.action === 'CONNECT') {
                enriched.humanReadableDetails = `Connected "${fromName}" to "${toName}" via ${connectionType}`
              } else if (enriched.action === 'DISCONNECT') {
                enriched.humanReadableDetails = `Disconnected "${fromName}" from "${toName}"`
              } else if (enriched.action === 'UPDATE') {
                enriched.humanReadableDetails = `Updated connection between "${fromName}" and "${toName}" to ${connectionType}`
              }
            }

            if (log.entity === 'NetworkingEquipmentType' || isLegacyNetworkingEquipmentType) {
              const typeName = firstString(details.name) || 'Network equipment type'
              enriched.enrichedDetails = { ...details, typeName }
              enriched.humanReadableDetails = log.action === 'DELETE'
                ? `Deleted network equipment type "${typeName}"`
                : log.action === 'UPDATE'
                  ? `Updated network equipment type "${typeName}"`
                  : `Created network equipment type "${typeName}"`
            }

            if (log.entity === 'BoardItem') {
              const boardItem = log.entityId
                ? await prisma.kanbanItem.findUnique({
                    where: { id: log.entityId },
                    select: {
                      title: true,
                      createdBy: { select: { id: true, name: true, username: true } },
                      assignee: { select: { id: true, name: true, username: true } },
                    },
                  }).catch(() => null)
                : null
              const title = firstString(details.title, boardItem?.title) || 'Board item'
              enriched.enrichedDetails = {
                ...details,
                title,
                creatorId: boardItem?.createdBy.id || details.creatorId || null,
                creatorName: boardItem?.createdBy.name || boardItem?.createdBy.username || details.creatorName || null,
                assigneeId: boardItem?.assignee?.id || details.assigneeId || details.after?.assigneeId || null,
                assigneeName: boardItem?.assignee?.name || boardItem?.assignee?.username || details.assigneeName || null,
              }
              enriched.humanReadableDetails = firstString(details.summary) || `${log.action} Board item "${title}"`
            }


          } catch (error) {
            // If parsing fails, try to generate basic human-readable format
            try {
              const details = log.details ? JSON.parse(log.details) : {}
              // Generate a basic human-readable message based on entity and action
              if (log.entity && log.action) {
                const entityName = details.name || details.newName || log.entity
                if (log.action === 'UPDATE') {
                  enriched.humanReadableDetails = `Updated ${log.entity.toLowerCase()} "${entityName}"`
                } else if (log.action === 'CREATE') {
                  enriched.humanReadableDetails = `Created ${log.entity.toLowerCase()} "${entityName}"`
                } else if (log.action === 'DELETE') {
                  enriched.humanReadableDetails = `Deleted ${log.entity.toLowerCase()} "${entityName}"`
                } else {
                  enriched.humanReadableDetails = `${log.action} ${log.entity.toLowerCase()}`
                }
              } else {
                enriched.humanReadableDetails = log.details || '-'
              }
            } catch {
              // Last resort - use action and entity
              enriched.humanReadableDetails = `${log.action || 'Action'} ${log.entity || 'Entity'}`
            }
          }

          // Ensure humanReadableDetails is always set for Office UPDATE
          if (log.entity === 'Office' && log.action === 'UPDATE' && (!enriched.humanReadableDetails || enriched.humanReadableDetails.trim() === '')) {
            const details = log.details ? JSON.parse(log.details) : {}
            const officeName = enriched.enrichedDetails?.officeName || details.name || details.newName || 'Unknown Office'
            enriched.humanReadableDetails = `Updated office "${officeName}"`
          }

          // Apply the equipment-serial rule at the final display boundary so it
          // covers every action/entity, including legacy audit records and new
          // formatters that only provide an equipmentId.
          if (typeof enriched.humanReadableDetails === 'string' && enriched.humanReadableDetails.trim()) {
            let parsedDetails: any = {}
            try {
              parsedDetails = log.details ? JSON.parse(log.details) : {}
            } catch {
              // The formatter above already provides a safe fallback for malformed details.
            }

            const currentEnrichedDetails = enriched.enrichedDetails || parsedDetails
            const isNetworkingConnectionLog = enriched.entity === 'NetworkingConnection' || log.entity === 'NetworkingConnection'
            const component = log.entity === 'InventoryComponent' && log.entityId
              ? await prisma.inventoryComponent.findUnique({
                  where: { id: log.entityId },
                  select: { name: true, assetTag: true, serialNumber: true, installedEquipmentId: true },
                }).catch(() => null)
              : null
            const accessory = log.entity === 'InventoryAccessory' && log.entityId
              ? await prisma.inventoryAccessory.findUnique({
                  where: { id: log.entityId },
                  select: { name: true, assetTag: true, serialNumber: true },
                }).catch(() => null)
              : null
            const batchSerials = Array.isArray(currentEnrichedDetails.batchItems)
              ? currentEnrichedDetails.batchItems.map((item: any) => item?.serialNumber)
              : []
            const directIdentifierEntities = new Set([
              'Equipment',
              'Transfer',
              'Assignment',
              'EquipmentAssignment',
              'OfficeEquipmentAssignment',
              'EquipmentNote',
              'EquipmentStatusHistory',
            ])
            const equipmentId = firstString(
              currentEnrichedDetails.equipmentId,
              parsedDetails.equipmentId,
              parsedDetails.installedEquipmentId,
              parsedDetails.targetEquipmentId,
              component?.installedEquipmentId,
              log.entity === 'Equipment' ? log.entityId : null,
            )
            const equipment = equipmentId
              ? await prisma.equipment.findUnique({
                  where: { id: equipmentId },
                  select: {
                    assetTag: true,
                    serialNumber: true,
                    imei: true,
                    equipmentType: { select: { name: true } },
                  },
                }).catch(() => null)
              : null
            const networkingEquipment = log.entity === 'NetworkingEquipment' && log.entityId
              ? await prisma.networkingEquipment.findUnique({
                  where: { id: log.entityId },
                  select: { assetTag: true, serialNumber: true },
                }).catch(() => null)
              : null
            const equipmentAssetTag = firstString(
              currentEnrichedDetails.equipmentAssetTag,
              directIdentifierEntities.has(log.entity) ? currentEnrichedDetails.assetTag : null,
              directIdentifierEntities.has(log.entity) ? parsedDetails.assetTag : null,
              equipment?.assetTag,
              networkingEquipment?.assetTag,
            )
            const equipmentSerialNumber = firstString(
              currentEnrichedDetails.equipmentSerialNumber,
              directIdentifierEntities.has(log.entity) ? currentEnrichedDetails.serialNumber : null,
              directIdentifierEntities.has(log.entity) ? parsedDetails.serialNumber : null,
              equipment?.serialNumber,
              networkingEquipment?.serialNumber,
            )
            const equipmentImei = firstString(
              currentEnrichedDetails.equipmentImei,
              directIdentifierEntities.has(log.entity) ? currentEnrichedDetails.imei : null,
              directIdentifierEntities.has(log.entity) ? parsedDetails.imei : null,
              equipment?.imei,
            )
            const componentAssetTag = firstString(currentEnrichedDetails.componentAssetTag, currentEnrichedDetails.assetTag, parsedDetails.assetTag, component?.assetTag)
            const componentSerialNumber = firstString(currentEnrichedDetails.componentSerialNumber, currentEnrichedDetails.serialNumber, parsedDetails.serialNumber, component?.serialNumber)
            const accessoryAssetTag = firstString(currentEnrichedDetails.accessoryAssetTag, currentEnrichedDetails.assetTag, parsedDetails.assetTag, accessory?.assetTag)
            const accessorySerialNumber = firstString(currentEnrichedDetails.accessorySerialNumber, currentEnrichedDetails.serialNumber, parsedDetails.serialNumber, accessory?.serialNumber)
            const serialNumbers: unknown[] = [equipmentSerialNumber, ...batchSerials]

            enriched.enrichedDetails = {
              ...currentEnrichedDetails,
              ...(equipmentId ? { equipmentId } : {}),
              equipmentAssetTag,
              equipmentSerialNumber,
              equipmentImei,
              equipmentIdentifiers: {
                assetTag: equipmentAssetTag,
                serialNumber: equipmentSerialNumber,
                imei: equipmentImei,
              },
              ...(equipment?.equipmentType?.name ? {
                equipmentName: firstString(currentEnrichedDetails.equipmentTypeName, equipment.equipmentType.name, currentEnrichedDetails.equipmentName),
                equipmentDisplayName: firstString(currentEnrichedDetails.equipmentTypeName, equipment.equipmentType.name, currentEnrichedDetails.equipmentDisplayName, currentEnrichedDetails.equipmentName),
              } : {}),
              ...(log.entity === 'InventoryComponent' ? {
                componentName: firstString(currentEnrichedDetails.componentName, component?.name),
                componentAssetTag,
                componentSerialNumber,
                componentIdentifiers: { assetTag: componentAssetTag, serialNumber: componentSerialNumber, imei: null },
              } : {}),
              ...(log.entity === 'InventoryAccessory' ? {
                accessoryName: firstString(currentEnrichedDetails.accessoryName, currentEnrichedDetails.name, accessory?.name),
                accessoryAssetTag,
                accessorySerialNumber,
                accessoryIdentifiers: { assetTag: accessoryAssetTag, serialNumber: accessorySerialNumber, imei: null },
              } : {}),
            }

            if (isNetworkingConnectionLog) {
              const fromEquipmentId = firstString(currentEnrichedDetails.fromEquipmentId, parsedDetails.fromEquipmentId)
              const toEquipmentId = firstString(currentEnrichedDetails.toEquipmentId, parsedDetails.toEquipmentId)
              const [fromEquipment, toEquipment] = await Promise.all([
                fromEquipmentId
                  ? prisma.networkingEquipment.findUnique({ where: { id: fromEquipmentId }, select: { assetTag: true, serialNumber: true } }).catch(() => null)
                  : Promise.resolve(null),
                toEquipmentId
                  ? prisma.networkingEquipment.findUnique({ where: { id: toEquipmentId }, select: { assetTag: true, serialNumber: true } }).catch(() => null)
                  : Promise.resolve(null),
              ])
              const fromEquipmentAssetTag = firstString(currentEnrichedDetails.fromEquipmentAssetTag, fromEquipment?.assetTag)
              const fromEquipmentSerialNumber = firstString(currentEnrichedDetails.fromEquipmentSerialNumber, fromEquipment?.serialNumber)
              const toEquipmentAssetTag = firstString(currentEnrichedDetails.toEquipmentAssetTag, toEquipment?.assetTag)
              const toEquipmentSerialNumber = firstString(currentEnrichedDetails.toEquipmentSerialNumber, toEquipment?.serialNumber)
              enriched.enrichedDetails = {
                ...enriched.enrichedDetails,
                fromEquipmentAssetTag,
                fromEquipmentSerialNumber,
                toEquipmentAssetTag,
                toEquipmentSerialNumber,
              }
            }

            enriched.humanReadableDetails = humanizeIsoDatesInAuditText(ensureEquipmentSerialsInAuditText(
              enriched.humanReadableDetails,
              serialNumbers,
            ))
          }

          return enriched
        })
      )

      return NextResponse.json({ logs: enrichedLogs, total })
    }

    return NextResponse.json({ 
      logs: sanitizedLogs,
      total,
      page: Math.floor(offset / limit) + 1,
      limit,
      totalPages: Math.ceil(total / limit),
    })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch audit logs' },
      { status: 403 }
    )
  }
}
