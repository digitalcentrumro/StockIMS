export const LOOKUP_LIMIT = 20

export interface LookupItem {
  id: string
  label: string
  description?: string | null
  group?: 'recent' | 'suggested' | 'recently-created' | 'result'
  metadata?: Record<string, string | number | boolean | null>
}

export interface LookupResponse {
  items: LookupItem[]
  hasMore: boolean
  nextCursor: string | null
}

export function lookupContext(value: string | null | undefined) {
  const normalized = String(value || 'default').trim().toLowerCase().replace(/[^a-z0-9:_-]/g, '-')
  return normalized.slice(0, 80) || 'default'
}
