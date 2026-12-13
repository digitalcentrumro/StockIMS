import { foldSearchText } from '@/lib/search-normalization'

function containsFoldedText(value: unknown, foldedNeedle: string) {
  return foldSearchText(value).includes(foldedNeedle)
}

const SAFE_DETAIL_KEYS = [
  'assetTag',
  'serialNumber',
  'imei',
  'ipAddress',
  'macAddress',
  'equipmentTypeName',
  'equipmentDisplayName',
  'name',
  'productName',
  'licenseName',
  'accessoryName',
  'consumableName',
  'componentName',
  'equipmentName',
  'typeName',
  'categoryName',
  'officeName',
  'employeeName',
  'fromEmployeeName',
  'toEmployeeName',
  'userName',
  'userUsername',
  'roleName',
  'integrationName',
  'fileName',
  'requestTicket',
  'purchaseTicket',
  'relatedJiraTicket',
  'offboardingTicket',
  'onboardingTicket',
] as const

function safeDetailValues(details: Record<string, unknown>) {
  const values = SAFE_DETAIL_KEYS.map((key) => details[key])
  const batchItems = Array.isArray(details.batchItems) ? details.batchItems : []

  for (const item of batchItems) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    values.push(
      record.assetTag,
      record.serialNumber,
      record.imei,
      record.equipmentTypeName,
      record.equipmentDisplayName,
    )
  }

  return values
}

export function matchesAuditSearch(log: any, query: unknown, actorName?: unknown) {
  const needle = foldSearchText(query)
  if (!needle) return true

  const details = log?.enrichedDetails && typeof log.enrichedDetails === 'object'
    ? log.enrichedDetails as Record<string, unknown>
    : {}
  const values = [
    actorName,
    log?.humanReadableDetails,
    log?.action,
    log?.entity,
    ...safeDetailValues(details),
  ]

  return values.some((value) => containsFoldedText(value, needle))
}
