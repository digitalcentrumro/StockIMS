import type { PermissionKey, PermissionMap } from './access-control'

export interface RoutePermissionRequirement {
  anyOf: readonly PermissionKey[]
  label: string
  officeScoped?: boolean
}

const ROUTE_PERMISSION_RULES: ReadonlyArray<{
  prefix: string
  exact?: boolean
  requirement: RoutePermissionRequirement
}> = [
  { prefix: '/dashboard', requirement: { anyOf: ['dashboard.view'], label: 'Dashboard' } },
  { prefix: '/employees', requirement: { anyOf: ['employees.view'], label: 'Employees', officeScoped: true } },
  { prefix: '/reports/onboards-history', requirement: { anyOf: ['reports.view'], label: 'Onboarding history', officeScoped: true } },
  { prefix: '/reports/offboards-history', requirement: { anyOf: ['reports.view'], label: 'Offboarding history', officeScoped: true } },
  { prefix: '/inventory/equipment', requirement: { anyOf: ['equipment.view'], label: 'Equipment inventory', officeScoped: true } },
  { prefix: '/inventory/accessories', requirement: { anyOf: ['accessories.manage'], label: 'Accessories inventory', officeScoped: true } },
  { prefix: '/inventory/consumables', requirement: { anyOf: ['consumables.manage'], label: 'Consumables inventory', officeScoped: true } },
  { prefix: '/inventory/components', requirement: { anyOf: ['components.manage'], label: 'Components inventory', officeScoped: true } },
  { prefix: '/inventory/licenses', requirement: { anyOf: ['licenses.view'], label: 'License inventory', officeScoped: true } },
  { prefix: '/inventory/networking', requirement: { anyOf: ['networking.view'], label: 'Networking inventory', officeScoped: true } },
  { prefix: '/audit', requirement: { anyOf: ['audit.view'], label: 'Audit log' } },
  { prefix: '/inventory-changes', requirement: { anyOf: ['audit.view'], label: 'Inventory changes' } },
  { prefix: '/reports/equipment-history', requirement: { anyOf: ['equipment.view'], label: 'Equipment history', officeScoped: true } },
  { prefix: '/assignments', requirement: { anyOf: ['audit.view'], label: 'Assignment history', officeScoped: true } },
  { prefix: '/transfer-history', requirement: { anyOf: ['audit.view'], label: 'Transfer history', officeScoped: true } },
  { prefix: '/recovery-history', requirement: { anyOf: ['audit.view'], label: 'Recovery history', officeScoped: true } },
  { prefix: '/operations/board', requirement: { anyOf: ['board.managePersonal', 'board.manageTeam'], label: 'Board' } },
  { prefix: '/users', requirement: { anyOf: ['manage.users'], label: 'User management' } },
  { prefix: '/roles', requirement: { anyOf: ['manage.roles'], label: 'Role definitions' } },
  { prefix: '/manage/offices', requirement: { anyOf: ['manage.offices'], label: 'Office management' } },
  { prefix: '/manage/custom-equipment', requirement: { anyOf: ['manage.equipmentTypes'], label: 'Equipment taxonomy' } },
  { prefix: '/manage/labels', requirement: { anyOf: ['manage.labels'], label: 'QR code management' } },
  { prefix: '/manage/backups', requirement: { anyOf: ['manage.backups'], label: 'Backup configurator' } },
  { prefix: '/manage/export', requirement: { anyOf: ['export.run'], label: 'Export configurator' } },
  { prefix: '/manage/import', requirement: { anyOf: ['import.run'], label: 'Import tools' } },
  { prefix: '/manage/integrations', requirement: { anyOf: ['manage.integrations', 'manage.platformSettings'], label: 'Integrations & Settings' } },
  {
    prefix: '/manage',
    exact: true,
    requirement: {
      anyOf: [
        'manage.integrations',
        'manage.offices',
        'manage.users',
        'manage.roles',
        'manage.equipmentTypes',
        'manage.labels',
        'manage.backups',
        'manage.platformSettings',
      ],
      label: 'Manage Application',
    },
  },
]

export function getRoutePermissionRequirement(pathname: string): RoutePermissionRequirement | null {
  return ROUTE_PERMISSION_RULES.find((rule) =>
    rule.exact ? pathname === rule.prefix : pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`),
  )?.requirement ?? null
}

export function canAccessRoute(
  pathname: string,
  permissions: Partial<PermissionMap> | null | undefined,
  hasFullAccess = false,
): boolean {
  if (hasFullAccess) return true
  const requirement = getRoutePermissionRequirement(pathname)
  if (!requirement) return true
  return requirement.anyOf.some((permission) => permissions?.[permission] === true)
}
