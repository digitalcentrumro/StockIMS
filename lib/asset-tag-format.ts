export const ASSET_TAG_ENTITIES = ['EQUIPMENT', 'ACCESSORY', 'CONSUMABLE', 'COMPONENT', 'NETWORKING'] as const

export type AssetTagEntity = (typeof ASSET_TAG_ENTITIES)[number]

export interface AssetTagSettings {
  prefixes: Record<AssetTagEntity, string>
}

export const DEFAULT_ASSET_TAG_SETTINGS: AssetTagSettings = {
  prefixes: {
    EQUIPMENT: 'EQP',
    ACCESSORY: 'ACS',
    CONSUMABLE: 'CNS',
    COMPONENT: 'CMP',
    NETWORKING: 'NET',
  },
}

export const ASSET_TAG_LIMITS = {
  type: 99,
  category: 999,
  sequence: 999999,
} as const

const PREFIX_PATTERN = /^[A-Z][A-Z0-9]{1,4}$/
const STANDARD_TAG_PATTERN = /^([A-Z][A-Z0-9]{1,4})-(\d{2})-(\d{2,3})-(\d{2,6})$/

export function normalizeAssetTagPrefix(value: unknown, fallback: string) {
  const normalized = typeof value === 'string'
    ? value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
    : ''
  return normalized || fallback
}

export function normalizeAssetTagSettings(value: unknown): AssetTagSettings {
  const source = value && typeof value === 'object' ? value as Partial<AssetTagSettings> : {}
  const prefixes = (source.prefixes && typeof source.prefixes === 'object' ? source.prefixes : {}) as Partial<Record<AssetTagEntity, unknown>>
  return {
    prefixes: Object.fromEntries(ASSET_TAG_ENTITIES.map((entity) => [
      entity,
      normalizeAssetTagPrefix(prefixes[entity], DEFAULT_ASSET_TAG_SETTINGS.prefixes[entity]),
    ])) as Record<AssetTagEntity, string>,
  }
}

export function validateAssetTagSettings(settings: AssetTagSettings) {
  const prefixes = ASSET_TAG_ENTITIES.map((entity) => settings.prefixes[entity])
  const invalid = prefixes.find((prefix) => !PREFIX_PATTERN.test(prefix))
  if (invalid) {
    throw new Error('Prefixes must contain 2 to 5 uppercase letters or numbers and start with a letter.')
  }
  if (new Set(prefixes).size !== prefixes.length) {
    throw new Error('Each inventory type must use a different prefix.')
  }
  return settings
}

export function formatAssetTagNumber(value: number, minimumWidth: number, maximum: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${label} must be between 1 and ${maximum}.`)
  }
  return String(value).padStart(minimumWidth, '0')
}

export function formatStandardAssetTag(input: {
  prefix: string
  typeCode: number
  categoryCode: number
  sequence: number
}) {
  if (!PREFIX_PATTERN.test(input.prefix)) {
    throw new Error('Asset-tag prefix must contain 2 to 5 uppercase letters or numbers and start with a letter.')
  }
  return [
    input.prefix,
    formatAssetTagNumber(input.typeCode, 2, ASSET_TAG_LIMITS.type, 'Type code'),
    formatAssetTagNumber(input.categoryCode, 2, ASSET_TAG_LIMITS.category, 'Category code'),
    formatAssetTagNumber(input.sequence, 2, ASSET_TAG_LIMITS.sequence, 'Sequence'),
  ].join('-')
}

export function parseStandardAssetTag(value: string) {
  const normalized = value.trim().toUpperCase()
  const match = STANDARD_TAG_PATTERN.exec(normalized)
  if (!match) return null
  const typeCode = Number(match[2])
  const categoryCode = Number(match[3])
  const sequence = Number(match[4])
  if (
    typeCode < 1 || typeCode > ASSET_TAG_LIMITS.type
    || categoryCode < 1 || categoryCode > ASSET_TAG_LIMITS.category
    || sequence < 1 || sequence > ASSET_TAG_LIMITS.sequence
  ) return null
  return {
    tag: normalized,
    prefix: match[1],
    typeCode,
    categoryCode,
    sequence,
  }
}

export function replaceAssetTagSequence(currentTag: string, sequence: number) {
  const parsed = parseStandardAssetTag(currentTag)
  if (!parsed) {
    throw new Error('This legacy asset tag does not use the editable four-part format.')
  }
  return formatStandardAssetTag({ ...parsed, sequence })
}

export function getAssetTagSequenceForIdentity(
  requestedTag: string,
  identity: { prefix: string; typeCode: number; categoryCode: number },
) {
  const requested = parseStandardAssetTag(requestedTag)
  if (!requested) throw new Error('Asset tags must use the four-part format.')
  if (
    requested.prefix !== identity.prefix.trim().toUpperCase()
    || requested.typeCode !== identity.typeCode
    || requested.categoryCode !== identity.categoryCode
  ) {
    throw new Error('Only the final asset-tag sequence can be changed.')
  }
  return requested.sequence
}

export function getRequestedAssetTagSequence(currentTag: string, requestedTag: string | null | undefined) {
  if (requestedTag === undefined || requestedTag?.trim().toUpperCase() === currentTag.trim().toUpperCase()) return null
  if (!requestedTag?.trim()) throw new Error('Asset tags cannot be removed.')
  const current = parseStandardAssetTag(currentTag)
  if (!current) throw new Error('Asset tags must use the four-part format.')
  return getAssetTagSequenceForIdentity(requestedTag, current)
}
