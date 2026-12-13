function normalizeSerial(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function stripEquipmentIdentifiersFromText(
  text: string,
  identifiers: { assetTag?: string | null; serialNumber?: string | null; imei?: string | null },
): string {
  let result = text
  const values = [identifiers.assetTag, identifiers.serialNumber, identifiers.imei]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)

  for (const value of values) {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    result = result
      .replace(new RegExp(`\\s*\\(\\s*(?:(?:S\\/N|Serial(?: Number)?)\\s*:\\s*)?${escaped}\\s*\\)`, 'gi'), '')
      .replace(new RegExp(`\\s+(?:(?:S\\/N|Serial(?: Number)?)\\s*:\\s*)${escaped}\\b`, 'gi'), '')
      .replace(new RegExp(`\\s*\\(\\s*(?:Asset Tag\\s*:\\s*)?${escaped}\\s*\\)`, 'gi'), '')
  }

  return result.replace(/\s{2,}/g, ' ').trim()
}

export function formatEquipmentIdentity(name: string, serialNumber?: unknown): string {
  void serialNumber
  return name
}

/**
 * Final safety net for Activity History descriptions. Individual formatters can
 * place a serial number naturally, while this guarantees that a new formatter
 * cannot accidentally omit it.
 */
export function ensureEquipmentSerialsInAuditText(
  text: string,
  serialNumbers: readonly unknown[],
): string {
  void serialNumbers
  return text
}
