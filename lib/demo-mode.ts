const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on'])

export function isDemoMode() {
  return TRUE_VALUES.has((process.env.STOCKIMS_DEMO_MODE || '').trim().toLowerCase())
}

export function getDemoUsername() {
  return (process.env.STOCKIMS_DEMO_USERNAME || 'Demo').trim()
}

export function getDemoPassword() {
  return process.env.STOCKIMS_DEMO_PASSWORD || process.env.ENTERPRISE_QA_ACCOUNT_PASSWORD || ''
}

export function getDemoResetMinutes() {
  const parsed = Number.parseInt(process.env.STOCKIMS_DEMO_RESET_MINUTES || '15', 10)
  return Number.isFinite(parsed) && parsed >= 5 && parsed <= 1440 ? parsed : 15
}

export function isDemoSessionOverlayEnabled() {
  return isDemoMode() && process.env.STOCKIMS_DEMO_SESSION_OVERLAY === 'true'
}

export function getDemoSessionTtlMinutes() {
  const parsed = Number.parseInt(process.env.STOCKIMS_DEMO_SESSION_TTL_MINUTES || '60', 10)
  return Number.isFinite(parsed) && parsed >= 15 && parsed <= 1440 ? parsed : 60
}

const BLOCKED_EXACT_PATHS = new Set([
  '/api/branding',
  '/api/import',
  '/api/integrations',
  '/api/roles',
  '/api/stocky/config',
  '/api/users',
])

const BLOCKED_PATH_PREFIXES = [
  '/api/backup',
  '/api/setup',
  '/api/users/',
]

const BLOCKED_UPLOAD_SEGMENTS = [
  '/attachments',
  '/avatar',
  '/batch-invoices',
  '/documents',
  '/image',
  '/invoices',
  '/upload',
]

export function getDemoMutationBlockReason(pathname: string, method: string): string | null {
  if (!isDemoMode()) return null

  if (pathname.startsWith('/api/export')) {
    return 'Backup and bulk data export access is disabled in the public demo.'
  }
  if (pathname.startsWith('/api/backup') && !(pathname === '/api/backup' && method.toUpperCase() === 'GET')) {
    return 'Backup creation, download, and restore are disabled in the public demo.'
  }
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())) return null

  if (BLOCKED_EXACT_PATHS.has(pathname) || BLOCKED_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return 'Platform administration is disabled in the public demo.'
  }
  if (BLOCKED_UPLOAD_SEGMENTS.some((segment) => pathname.includes(segment))) {
    return 'Uploads and image changes are disabled in the public demo.'
  }
  return null
}
