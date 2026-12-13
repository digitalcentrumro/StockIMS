const HISTORY_SUFFIX = '-history'
const MAX_WORKSHEET_NAME_LENGTH = 31

function sanitizeIdentityPart(value: string | null | undefined) {
  return String(value || '')
    .trim()
    .replace(/[<>:"/\\|?*\[\]]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function getAssetHistoryExportIdentity(options: {
  assetTag?: string | null
  serialNumber?: string | null
  fallbackName: string
}) {
  const assetTag = sanitizeIdentityPart(options.assetTag)
  const serialNumber = sanitizeIdentityPart(options.serialNumber)
  const fallbackName = sanitizeIdentityPart(options.fallbackName) || 'asset'
  const assetIdentity = [assetTag, serialNumber].filter(Boolean).join('-') || fallbackName
  const maxWorksheetIdentityLength = MAX_WORKSHEET_NAME_LENGTH - HISTORY_SUFFIX.length
  const worksheetIdentity = assetIdentity.slice(0, maxWorksheetIdentityLength).replace(/-+$/g, '') || 'asset'

  return {
    assetIdentity,
    fileName: `${assetIdentity}${HISTORY_SUFFIX}.xlsx`,
    worksheetName: `${worksheetIdentity}${HISTORY_SUFFIX}`,
  }
}
