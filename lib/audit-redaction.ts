import { maskLicenseKeyForAudit } from './license-key-mask'

const SECRET_FIELD_NAMES = new Set([
  'password',
  'passwordhash',
  'secret',
  'clientsecret',
  'apikey',
  'accesskey',
  'secretaccesskey',
  'encryptionkey',
  'databaseurl',
  'storagekey',
  'bootstraptoken',
  'token',
  'refreshtoken',
  'accesstoken',
])

function normalizedFieldName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function redactAuditDetails(value: unknown, fieldName = ''): unknown {
  const normalizedName = normalizedFieldName(fieldName)
  if (normalizedName === 'licensekey') return maskLicenseKeyForAudit(value)
  if (SECRET_FIELD_NAMES.has(normalizedName)) return value == null ? value : '[REDACTED]'
  if (Array.isArray(value)) return value.map((item) => redactAuditDetails(item))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, redactAuditDetails(entry, key)]),
    )
  }
  return value
}

export function redactAuditDetailsJson(details: string | null): string | null {
  if (!details) return details
  try {
    return JSON.stringify(redactAuditDetails(JSON.parse(details)))
  } catch {
    return details
  }
}
