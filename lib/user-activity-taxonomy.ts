export const USER_ACTIVITY_CATEGORIES = [
  'people',
  'asset-lifecycle',
  'inventory',
  'licenses',
  'networking',
  'board',
  'administration',
  'security',
  'other',
] as const

export type UserActivityCategory = typeof USER_ACTIVITY_CATEGORIES[number]

export const USER_ACTIVITY_CATEGORY_LABELS: Record<UserActivityCategory, string> = {
  people: 'People operations',
  'asset-lifecycle': 'Asset lifecycle',
  inventory: 'Inventory & stock',
  licenses: 'Licenses',
  networking: 'Networking',
  board: 'Board collaboration',
  administration: 'Administration',
  security: 'Authentication & security',
  other: 'Other operational activity',
}

export interface UserActivityClassification {
  category: UserActivityCategory
  metricKey: string
  metricLabel: string
  operational: boolean
}

const SECURITY_ACTIONS = new Set(['LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'SECURITY_UPDATE'])
const PEOPLE_ENTITIES = new Set(['Employee', 'EmployeeNote', 'EmployeeDocument'])
const LICENSE_ENTITIES = new Set(['License', 'LicenseCategory', 'LicenseProduct'])
const NETWORK_ENTITIES = new Set(['NetworkingEquipment', 'NetworkingEquipmentType', 'NetworkingConnection'])
const BOARD_ENTITIES = new Set(['BoardItem'])
const ASSET_LIFECYCLE_ENTITIES = new Set(['Assignment', 'Transfer', 'OfficeEquipmentAssignment', 'MaintenanceRecord', 'MaintenanceAttachment'])
const ASSET_LIFECYCLE_ACTIONS = new Set(['ASSIGN', 'UNASSIGN', 'TRANSFER', 'RECOVER', 'RETURN', 'RETIRE', 'SEND_TO_REPAIR', 'RETURN_FROM_REPAIR'])
const INVENTORY_ENTITIES = new Set([
  'Equipment',
  'EquipmentNote',
  'EquipmentQr',
  'EquipmentCategory',
  'EquipmentType',
  'InventoryAccessory',
  'AccessoryCategory',
  'InventoryConsumable',
  'ConsumableCategory',
  'InventoryComponent',
  'ComponentCategory',
])

function titleCase(value: string) {
  return value
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function actionMetric(action: string, entity: string) {
  const normalizedAction = action.toUpperCase()
  const normalizedEntity = entity || 'Record'
  return {
    metricKey: `${normalizedEntity}.${normalizedAction}`,
    metricLabel: `${titleCase(normalizedAction)} ${titleCase(normalizedEntity)}`,
  }
}

export function classifyUserActivity(action: string, entity: string): UserActivityClassification {
  const normalizedAction = action.toUpperCase()
  const metric = actionMetric(normalizedAction, entity)

  if (SECURITY_ACTIONS.has(normalizedAction)) {
    const labels: Record<string, string> = {
      LOGIN: 'Successful logins',
      LOGIN_FAILED: 'Failed logins',
      LOGOUT: 'Logouts',
      SECURITY_UPDATE: 'Security updates',
    }
    return { category: 'security', metricKey: `security.${normalizedAction}`, metricLabel: labels[normalizedAction], operational: false }
  }
  if (BOARD_ENTITIES.has(entity)) {
    const labels: Record<string, string> = {
      CREATE: 'Cards created', UPDATE: 'Cards edited', MOVE: 'Cards moved', COMPLETE: 'Cards completed',
      REOPEN: 'Cards reopened', ARCHIVE: 'Cards archived', COMMENT: 'Comments and notes', ADD: 'Notes added', DELETE: 'Cards deleted',
    }
    return { category: 'board', metricKey: `board.${normalizedAction}`, metricLabel: labels[normalizedAction] || metric.metricLabel, operational: true }
  }
  if (PEOPLE_ENTITIES.has(entity)) {
    const labels: Record<string, string> = {
      CREATE: entity === 'Employee' ? 'Employees onboarded' : entity === 'EmployeeNote' ? 'Employee notes added' : 'Employee documents added',
      UPDATE: entity === 'Employee' ? 'Employee records updated' : entity === 'EmployeeNote' ? 'Employee notes updated' : 'Employee documents updated',
      DELETE: entity === 'Employee' ? 'Employee records deleted' : entity === 'EmployeeNote' ? 'Employee notes deleted' : 'Employee documents deleted',
      TRACK: 'Employees tracked', UNTRACK: 'Employee tracking stopped',
    }
    return { category: 'people', metricKey: `people.${entity}.${normalizedAction}`, metricLabel: labels[normalizedAction] || metric.metricLabel, operational: true }
  }
  if (LICENSE_ENTITIES.has(entity)) {
    const labels: Record<string, string> = {
      CREATE: 'Licenses created', UPDATE: 'Licenses updated', DELETE: 'Licenses deleted', ASSIGN: 'Licenses assigned',
      UNASSIGN: 'Licenses unassigned', TRANSFER: 'Licenses transferred', RECOVER: 'Licenses recovered', BULK_RECLAIM: 'Licenses reclaimed',
    }
    return { category: 'licenses', metricKey: `licenses.${normalizedAction}`, metricLabel: labels[normalizedAction] || metric.metricLabel, operational: true }
  }
  if (NETWORK_ENTITIES.has(entity)) {
    const labels: Record<string, string> = {
      CREATE: 'Network records created', UPDATE: 'Network records updated', DELETE: 'Network records deleted',
      CONNECT: 'Connections created', DISCONNECT: 'Connections removed',
    }
    return { category: 'networking', metricKey: `networking.${normalizedAction}`, metricLabel: labels[normalizedAction] || metric.metricLabel, operational: true }
  }
  if (ASSET_LIFECYCLE_ENTITIES.has(entity) || ASSET_LIFECYCLE_ACTIONS.has(normalizedAction)) {
    const labels: Record<string, string> = {
      ASSIGN: 'Assets assigned', UNASSIGN: 'Assets unassigned', TRANSFER: 'Assets transferred', RECOVER: 'Assets recovered',
      RETURN: 'Assets returned', RETIRE: 'Assets retired', SEND_TO_REPAIR: 'Assets sent to repair', RETURN_FROM_REPAIR: 'Assets returned from repair',
    }
    return { category: 'asset-lifecycle', metricKey: `asset-lifecycle.${normalizedAction}`, metricLabel: labels[normalizedAction] || metric.metricLabel, operational: true }
  }
  if (INVENTORY_ENTITIES.has(entity)) {
    const labels: Record<string, string> = {
      CREATE: 'Inventory records created', UPDATE: 'Inventory records updated', DELETE: 'Inventory records deleted',
      ADD: 'Stock added', CONSUME: 'Stock consumed', ADJUST: 'Stock adjusted', INSTALL: 'Components installed', UNINSTALL: 'Components uninstalled',
      IMPORT: 'Inventory imported', RETIRE: 'Inventory retired',
    }
    return { category: 'inventory', metricKey: `inventory.${entity}.${normalizedAction}`, metricLabel: labels[normalizedAction] || metric.metricLabel, operational: true }
  }

  const administrativeEntities = new Set(['User', 'Role', 'UserInvite', 'Office', 'ImportJob', 'LabelTemplate', 'Integration', 'Backup', 'Settings'])
  if (administrativeEntities.has(entity)) {
    return { category: 'administration', metricKey: `administration.${entity}.${normalizedAction}`, metricLabel: metric.metricLabel, operational: true }
  }
  return { category: 'other', metricKey: `other.${entity}.${normalizedAction}`, metricLabel: metric.metricLabel, operational: true }
}
