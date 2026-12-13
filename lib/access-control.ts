export const PERMISSION_GROUPS = [
  {
    id: 'core',
    label: 'Core Workspace',
    description: 'Dashboard, assistant, notifications, and personal work.',
    permissions: [
      { key: 'dashboard.view', label: 'View dashboard' },
      { key: 'stocky.use', label: 'Use Stocky assistant' },
      { key: 'board.managePersonal', label: 'Manage personal board items' },
      { key: 'board.manageTeam', label: 'Manage team board items' },
      { key: 'notifications.manageOwn', label: 'Manage own notifications' },
    ],
  },
  {
    id: 'people',
    label: 'People',
    description: 'Employees, onboarding, offboarding, tracking, and documents.',
    permissions: [
      { key: 'employees.view', label: 'View employees' },
      { key: 'employees.manage', label: 'Create and update employees' },
      { key: 'employees.delete', label: 'Delete employees' },
      { key: 'employees.documents', label: 'Manage employee documents' },
      { key: 'employees.notes', label: 'Manage employee notes' },
      { key: 'employees.track', label: 'Track employees' },
      { key: 'onboarding.manage', label: 'Run onboarding' },
      { key: 'offboarding.manage', label: 'Run offboarding' },
    ],
  },
  {
    id: 'assets',
    label: 'Assets',
    description: 'Inventory, assignments, transfers, recoveries, and stock.',
    permissions: [
      { key: 'equipment.view', label: 'View equipment' },
      { key: 'equipment.manage', label: 'Manage equipment' },
      { key: 'equipment.assign', label: 'Assign equipment' },
      { key: 'equipment.transfer', label: 'Transfer equipment' },
      { key: 'equipment.recover', label: 'Recover equipment' },
      { key: 'accessories.manage', label: 'Manage accessories' },
      { key: 'consumables.manage', label: 'Manage consumables' },
      { key: 'components.manage', label: 'Manage components and PC builds' },
      { key: 'licenses.view', label: 'View licenses' },
      { key: 'licenses.manage', label: 'Manage licenses' },
      { key: 'networking.view', label: 'View networking' },
      { key: 'networking.manage', label: 'Manage networking' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports And Export',
    description: 'Audit, history, operational reports, and export tools.',
    permissions: [
      { key: 'reports.view', label: 'View reports' },
      { key: 'audit.view', label: 'View audit log' },
      { key: 'export.run', label: 'Run exports' },
      { key: 'import.run', label: 'Run imports' },
    ],
  },
  {
    id: 'manage',
    label: 'Administration',
    description: 'Organization, users, roles, integrations, and platform settings.',
    permissions: [
      { key: 'manage.integrations', label: 'Configure integrations' },
      { key: 'manage.offices', label: 'Manage offices' },
      { key: 'manage.users', label: 'Manage users' },
      { key: 'manage.roles', label: 'View role definitions' },
      { key: 'manage.equipmentTypes', label: 'Manage equipment taxonomy' },
      { key: 'manage.labels', label: 'Manage equipment QR codes' },
      { key: 'manage.backups', label: 'Manage backups' },
      { key: 'manage.platformSettings', label: 'Manage platform settings' },
    ],
  },
] as const

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number]
export type PermissionDefinition = PermissionGroup['permissions'][number]
export type PermissionKey = PermissionDefinition['key']
export type PermissionMap = Record<PermissionKey, boolean>
export type PermissionOverrides = Partial<Record<PermissionKey, boolean>>

export interface PermissionDependencyIssue {
  permission: PermissionKey
  permissionLabel: string
  missing: PermissionKey[]
  missingLabels: string[]
  message: string
}

export const ALL_PERMISSION_KEYS = PERMISSION_GROUPS.flatMap((group) =>
  group.permissions.map((permission) => permission.key),
) as PermissionKey[]

export const PERMISSION_LABELS = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((group) =>
    group.permissions.map((permission) => [permission.key, permission.label]),
  ),
) as Record<PermissionKey, string>

/**
 * Permission prerequisites mirror the way routes and workflows are composed.
 * Keeping them centralized prevents a role from being saved with an action
 * permission whose supporting read permission is disabled.
 */
export const PERMISSION_DEPENDENCIES: Partial<Record<PermissionKey, readonly PermissionKey[]>> = {
  'employees.manage': ['employees.view'],
  'employees.delete': ['employees.view'],
  'employees.documents': ['employees.view'],
  'employees.notes': ['employees.view'],
  'employees.track': ['employees.view'],
  'onboarding.manage': ['employees.view'],
  'offboarding.manage': ['employees.view'],
  'equipment.manage': ['equipment.view'],
  'equipment.assign': ['equipment.view'],
  'equipment.transfer': ['equipment.view'],
  'equipment.recover': ['equipment.view'],
  'licenses.manage': ['licenses.view'],
  'networking.manage': ['networking.view'],
  'audit.view': ['reports.view'],
  'export.run': ['reports.view'],
}

export const OFFICE_SCOPED_PERMISSION_KEYS: readonly PermissionKey[] = [
  'employees.view',
  'employees.manage',
  'employees.delete',
  'employees.documents',
  'employees.notes',
  'employees.track',
  'onboarding.manage',
  'offboarding.manage',
  'equipment.view',
  'equipment.manage',
  'equipment.assign',
  'equipment.transfer',
  'equipment.recover',
  'accessories.manage',
  'consumables.manage',
  'components.manage',
  'licenses.view',
  'licenses.manage',
  'networking.view',
  'networking.manage',
  'reports.view',
]

export function getPermissionLabel(permission: PermissionKey): string {
  return PERMISSION_LABELS[permission] || permission
}

export function getPermissionDependencyIssues(
  value: Partial<Record<PermissionKey, boolean>>,
): PermissionDependencyIssue[] {
  return ALL_PERMISSION_KEYS.flatMap((permission) => {
    if (value[permission] !== true) return []
    const missing = (PERMISSION_DEPENDENCIES[permission] || []).filter(
      (requiredPermission) => value[requiredPermission] !== true,
    )
    if (missing.length === 0) return []

    const permissionLabel = getPermissionLabel(permission)
    const missingLabels = missing.map(getPermissionLabel)
    return [{
      permission,
      permissionLabel,
      missing,
      missingLabels,
      message: `\"${permissionLabel}\" requires ${missingLabels.map((label) => `\"${label}\"`).join(' and ')}.`,
    }]
  })
}

export function usesOfficeScopedData(value: Partial<Record<PermissionKey, boolean>>): boolean {
  return OFFICE_SCOPED_PERMISSION_KEYS.some((permission) => value[permission] === true)
}

export function hasWorkspaceWideOfficeScope(
  roleName: string | null | undefined,
  hasFullAccess: boolean,
): boolean {
  return hasFullAccess || roleName === 'Auditor'
}

export const DEFAULT_USER_PERMISSIONS: PermissionKey[] = [
  'dashboard.view',
  'stocky.use',
  'board.managePersonal',
  'notifications.manageOwn',
  'employees.view',
  'employees.notes',
  'employees.track',
  'equipment.view',
  'licenses.view',
  'networking.view',
  'reports.view',
  'audit.view',
  'export.run',
]

export const INVENTORY_MANAGER_PERMISSIONS: PermissionKey[] = ALL_PERMISSION_KEYS.filter(
  (key) => !['manage.users', 'manage.roles', 'manage.platformSettings'].includes(key),
)

export const HELP_DESK_PERMISSIONS: PermissionKey[] = [
  'dashboard.view',
  'board.managePersonal',
  'notifications.manageOwn',
  'employees.view',
  'employees.notes',
  'employees.track',
  'onboarding.manage',
  'offboarding.manage',
  'equipment.view',
  'equipment.assign',
  'equipment.recover',
  'licenses.view',
]

export const AUDITOR_PERMISSIONS: PermissionKey[] = [
  'dashboard.view',
  'employees.view',
  'equipment.view',
  'licenses.view',
  'networking.view',
  'reports.view',
  'audit.view',
  'export.run',
]

const LEGACY_PERMISSION_TO_KEYS = {
  canManageUsers: ['manage.users'] as PermissionKey[],
  canManageOffices: ['manage.offices'] as PermissionKey[],
  canManageEquipmentTypes: ['manage.equipmentTypes'] as PermissionKey[],
  canManageBackups: ['manage.backups'] as PermissionKey[],
}

export function createPermissionMap(keys: Iterable<PermissionKey> = []): PermissionMap {
  const enabledKeys = new Set(keys)
  return Object.fromEntries(
    ALL_PERMISSION_KEYS.map((key) => [key, enabledKeys.has(key)]),
  ) as PermissionMap
}

export function normalizePermissionMap(value: unknown, fallbackKeys: PermissionKey[] = DEFAULT_USER_PERMISSIONS): PermissionMap {
  const fallback = createPermissionMap(fallbackKeys)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return fallback
  }

  const input = value as Record<string, unknown>
  return Object.fromEntries(
    ALL_PERMISSION_KEYS.map((key) => [key, typeof input[key] === 'boolean' ? input[key] : fallback[key]]),
  ) as PermissionMap
}

export function normalizePermissionOverrides(value: unknown): PermissionOverrides {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }

  const input = value as Record<string, unknown>
  return Object.fromEntries(
    ALL_PERMISSION_KEYS.flatMap((key) => (typeof input[key] === 'boolean' ? [[key, input[key]]] : [])),
  ) as PermissionOverrides
}

export function getRoleFallbackPermissions(roleName: string | null | undefined, hasFullAccess: boolean): PermissionKey[] {
  if (hasFullAccess) {
    return ALL_PERMISSION_KEYS
  }

  if (roleName === 'User' || !roleName) {
    return DEFAULT_USER_PERMISSIONS
  }

  if (roleName === 'Inventory Manager') {
    return INVENTORY_MANAGER_PERMISSIONS
  }

  if (roleName === 'Help Desk') {
    return HELP_DESK_PERMISSIONS
  }

  if (roleName === 'Auditor') {
    return AUDITOR_PERMISSIONS
  }

  return DEFAULT_USER_PERMISSIONS
}

export function resolveEffectivePermissions({
  roleName,
  hasFullAccess,
  rolePermissions,
  userOverrides,
}: {
  roleName: string | null | undefined
  hasFullAccess: boolean
  rolePermissions?: unknown
  userOverrides?: unknown
}): PermissionMap {
  if (hasFullAccess) {
    return createPermissionMap(ALL_PERMISSION_KEYS)
  }

  const base = normalizePermissionMap(rolePermissions, getRoleFallbackPermissions(roleName, false))
  const overrides = normalizePermissionOverrides(userOverrides)
  return Object.fromEntries(
    ALL_PERMISSION_KEYS.map((key) => [key, overrides[key] ?? base[key]]),
  ) as PermissionMap
}

export function getLegacyPermissionFlags(permissionMap: PermissionMap) {
  return {
    canManageUsers: LEGACY_PERMISSION_TO_KEYS.canManageUsers.some((key) => permissionMap[key]),
    canManageOffices: LEGACY_PERMISSION_TO_KEYS.canManageOffices.some((key) => permissionMap[key]),
    canManageEquipmentTypes: LEGACY_PERMISSION_TO_KEYS.canManageEquipmentTypes.some((key) => permissionMap[key]),
    canManageBackups: LEGACY_PERMISSION_TO_KEYS.canManageBackups.some((key) => permissionMap[key]),
  }
}

export function sanitizePermissionPayload(value: unknown): PermissionMap {
  return normalizePermissionMap(value, [])
}

export function sanitizeOverridePayload(value: unknown): PermissionOverrides {
  return normalizePermissionOverrides(value)
}
