export function maskLicenseKeyForAudit(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const compact = value.trim().replace(/\s+/g, '')
  if (!compact) return null
  if (/^\*{4}[^*]*$/.test(compact)) return compact

  const visibleCount = Math.min(4, Math.max(0, compact.length - 4))
  return `****${visibleCount > 0 ? compact.slice(-visibleCount) : ''}`
}
