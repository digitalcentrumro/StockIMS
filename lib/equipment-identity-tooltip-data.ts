export interface EquipmentIdentifierValues {
  assetTag?: string | null
  serialNumber?: string | null
  imei?: string | null
}

function firstString(...values: unknown[]) {
  return values.find((value): value is string => typeof value === 'string' && value.trim().length > 0) || null
}

export function getEquipmentIdentifiers(enriched: Record<string, any>, prefix = 'equipment'): EquipmentIdentifierValues {
  const nested = enriched[`${prefix}Identifiers`] && typeof enriched[`${prefix}Identifiers`] === 'object'
    ? enriched[`${prefix}Identifiers`]
    : prefix === 'equipment' && enriched.equipmentIdentifiers && typeof enriched.equipmentIdentifiers === 'object'
      ? enriched.equipmentIdentifiers
      : null
  return {
    assetTag: firstString(nested?.assetTag, enriched[`${prefix}AssetTag`], enriched.assetTag),
    serialNumber: firstString(nested?.serialNumber, enriched[`${prefix}SerialNumber`], enriched.serialNumber),
    imei: firstString(nested?.imei, enriched[`${prefix}Imei`], enriched.imei),
  }
}

export function maskLicenseKey(value?: string | null) {
  const compact = typeof value === 'string' ? value.trim() : ''
  if (!compact) return 'Not available'
  return `****-${compact.slice(-4)}`
}
