export const REALTIME_SCOPES = [
  'all',
  'audit',
  'dashboard',
  'employees',
  'equipment',
  'assignments',
  'transfers',
  'recovery',
  'reports',
  'inventory-changes',
  'accessories',
  'components',
  'consumables',
  'licenses',
  'networking',
  'board',
  'offices',
  'roles',
  'users',
  'profile',
  'settings',
  'integrations',
  'backups',
  'notifications',
] as const

export type RealtimeScope = (typeof REALTIME_SCOPES)[number]

const COMMON_SCOPES: RealtimeScope[] = ['audit', 'dashboard', 'profile']

const QUERY_FAMILIES_BY_SCOPE: Record<Exclude<RealtimeScope, 'all'>, readonly string[]> = {
  audit: ['audit-logs'],
  dashboard: [
    'dashboard',
    'dashboard-insight',
    'system-health-footer',
    'global-search',
    'smart-suggestions',
    'export-page-data',
  ],
  employees: [
    'employees',
    'employee-details',
    'employee-summary',
    'offboarding-employee-search',
    'recover-current-employees-search',
    'recover-employees-search',
    'onboarding',
  ],
  equipment: [
    'equipment',
    'equipment-categories',
    'equipment-history',
    'equipment-qr',
    'equipment-specs',
    'equipment-types',
    'install-equipment',
    'asset-qr',
  ],
  assignments: ['assignments', 'assignment-related-assets'],
  transfers: ['transfer-history-data', 'transfer-history-related-assets', 'transfer-dialog'],
  recovery: [
    'recovery-history-data',
    'recovery-history-related-assets',
    'recover-current-employees-search',
    'recover-employees-search',
  ],
  reports: ['reports', 'equipment-history', 'assignments', 'transfer-history-data', 'recovery-history-data'],
  'inventory-changes': ['inventory-changes'],
  accessories: ['accessories', 'accessory-categories'],
  components: ['components', 'component-categories', 'install-equipment'],
  consumables: ['consumables', 'consumable-categories'],
  licenses: ['licenses', 'license-inventory', 'license-categories'],
  networking: ['networking'],
  board: ['board', 'board-item', 'board-users'],
  offices: ['offices', 'offboarding-offices'],
  roles: ['roles'],
  users: ['users', 'board-users', 'current-user-avatar', 'current-user-mfa-status'],
  profile: [
    'profile-identity',
    'profile-activity',
    'profile-statistics',
    'user-activity-summary',
    'current-user-avatar',
    'current-user-mfa-status',
  ],
  settings: [
    'settings',
    'audit-event-settings',
    'branding-settings',
    'cost-settings',
    'license-inventory-settings',
    'notification-routing',
    'qr-protection-config',
    'qr-protection-status',
    'ticket-settings',
    'workflow-field-settings',
  ],
  integrations: ['integration', 'integrations', 'stocky-config', 'stocky-status'],
  backups: ['backups', 'backup-config'],
  notifications: ['notifications', 'notification-routing'],
}

function uniqueScopes(scopes: RealtimeScope[]) {
  return Array.from(new Set(scopes))
}

export function scopesForAuditEntity(entity: string): RealtimeScope[] {
  const normalized = entity.toLowerCase()
  const scopes = [...COMMON_SCOPES]

  if (normalized.includes('employee')) {
    scopes.push('employees', 'assignments', 'reports', 'inventory-changes')
  }
  if (normalized.includes('assignment')) {
    scopes.push('assignments', 'employees', 'equipment', 'reports', 'inventory-changes')
  }
  if (normalized.includes('transfer')) {
    scopes.push('transfers', 'employees', 'equipment', 'reports', 'inventory-changes')
  }
  if (normalized.includes('recovery')) {
    scopes.push('recovery', 'employees', 'equipment', 'reports', 'inventory-changes')
  }
  if (normalized.includes('accessor')) scopes.push('accessories', 'employees', 'inventory-changes')
  if (normalized.includes('component')) scopes.push('components', 'equipment', 'inventory-changes')
  if (normalized.includes('consumable')) scopes.push('consumables', 'inventory-changes')
  if (normalized.includes('license')) scopes.push('licenses', 'employees', 'reports', 'inventory-changes')
  if (normalized.includes('network')) scopes.push('networking', 'inventory-changes')
  if (normalized.includes('equipment')) {
    scopes.push('equipment', 'assignments', 'transfers', 'recovery', 'reports', 'inventory-changes')
  }
  if (normalized.includes('kanban') || normalized.includes('boarditem') || normalized === 'board') {
    scopes.push('board')
  }
  if (normalized.includes('backup')) scopes.push('backups', 'integrations')
  if (normalized.includes('integration')) scopes.push('integrations', 'settings')
  if (normalized.includes('notification')) scopes.push('notifications', 'settings')
  if (normalized.includes('setting') || normalized.includes('template') || normalized.includes('branding')) {
    scopes.push('settings')
  }
  if (normalized.includes('office')) {
    scopes.push(
      'offices',
      'employees',
      'equipment',
      'accessories',
      'components',
      'consumables',
      'networking',
      'reports',
    )
  }
  if (normalized.includes('role')) scopes.push('roles', 'users')
  if (normalized.includes('user')) scopes.push('users', 'roles', 'profile')
  return uniqueScopes(scopes)
}

export function scopesForApiUrl(url: string): RealtimeScope[] {
  let path: string
  try {
    path = new URL(url, 'http://stockims.local').pathname.toLowerCase()
  } catch {
    path = url.toLowerCase().split('?')[0]
  }
  const scopes = [...COMMON_SCOPES]
  if (path.includes('/employees/onboard') || path.includes('/employees/offboard')) {
    scopes.push('employees', 'equipment', 'assignments', 'reports', 'inventory-changes', 'accessories', 'licenses')
  }
  if (path.includes('recover') || path.includes('recovery')) {
    scopes.push('equipment', 'recovery', 'employees', 'reports', 'inventory-changes')
  }
  if (path.includes('transfer')) scopes.push('transfers', 'equipment', 'employees', 'reports', 'inventory-changes')
  if (path.includes('assignment')) scopes.push('assignments', 'equipment', 'employees', 'reports', 'inventory-changes')
  if (path.includes('employee')) scopes.push('employees', 'reports', 'inventory-changes')
  if (path.includes('accessor')) scopes.push('accessories', 'employees', 'inventory-changes')
  if (path.includes('component')) scopes.push('components', 'equipment', 'inventory-changes')
  if (path.includes('consumable')) scopes.push('consumables', 'inventory-changes')
  if (path.includes('license')) scopes.push('licenses', 'employees', 'reports', 'inventory-changes')
  if (path.includes('network')) scopes.push('networking', 'inventory-changes')
  if (path.includes('equipment')) scopes.push('equipment', 'reports', 'inventory-changes')
  if (path.includes('kanban') || path.includes('/board')) scopes.push('board')
  if (path.includes('backup')) scopes.push('backups', 'integrations')
  if (path.includes('integration')) scopes.push('integrations', 'settings')
  if (path.includes('notification')) scopes.push('notifications', 'settings')
  if (path.includes('settings') || path.includes('branding') || path.includes('template')) scopes.push('settings')
  if (path.includes('profile')) scopes.push('profile', 'users')
  if (path.includes('/offices')) {
    scopes.push(
      'offices',
      'employees',
      'equipment',
      'accessories',
      'components',
      'consumables',
      'networking',
      'reports',
    )
  }
  if (path.includes('/roles')) scopes.push('roles', 'users')
  if (path.includes('/users')) scopes.push('users', 'roles', 'profile')
  return uniqueScopes(scopes)
}

export function queryMatchesRealtimeScopes(queryKey: readonly unknown[], scopes: readonly RealtimeScope[]) {
  if (scopes.includes('all')) return true
  const family = typeof queryKey[0] === 'string' ? queryKey[0].toLowerCase() : ''
  if (!family) return false

  return scopes.some((scope) => scope !== 'all' && QUERY_FAMILIES_BY_SCOPE[scope].includes(family))
}
