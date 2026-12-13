import type { AuditAction, AuditEntity } from './audit'

export interface AuditEventDefinition {
  key: string
  label: string
  description: string
  group: 'Security' | 'People' | 'Inventory' | 'Operations' | 'Platform'
  securitySensitive?: boolean
}

export const AUDIT_EVENT_DEFINITIONS: AuditEventDefinition[] = [
  { key: 'authentication', label: 'Authentication', description: 'Successful, failed, and completed sign-ins and sign-outs.', group: 'Security', securitySensitive: true },
  { key: 'account-security', label: 'Account security', description: 'Password, MFA, profile, avatar, role, and access-security changes.', group: 'Security', securitySensitive: true },
  { key: 'users', label: 'Users', description: 'User creation, updates, activation, deactivation, and deletion.', group: 'People' },
  { key: 'employees', label: 'Employees', description: 'Employee onboarding, offboarding, updates, tracking, and deletion.', group: 'People' },
  { key: 'employee-notes', label: 'Employee notes', description: 'Employee note creation, updates, and deletion.', group: 'People' },
  { key: 'employee-documents', label: 'Employee documents', description: 'Employee document uploads and deletion.', group: 'People' },
  { key: 'equipment', label: 'Equipment', description: 'Equipment creation, updates, recovery, status, and deletion.', group: 'Inventory' },
  { key: 'equipment-qr', label: 'Equipment QR', description: 'Individual and shared equipment QR creation and changes.', group: 'Inventory' },
  { key: 'assignments', label: 'Assignments', description: 'Equipment and office-equipment assignment activity.', group: 'Inventory' },
  { key: 'transfers', label: 'Transfers', description: 'Employee and office equipment transfers.', group: 'Inventory' },
  { key: 'offices', label: 'Offices', description: 'Office creation, updates, and deletion.', group: 'Inventory' },
  { key: 'catalog', label: 'Categories and types', description: 'Equipment, accessory, consumable, component, and license catalog changes.', group: 'Inventory' },
  { key: 'licenses', label: 'Licenses', description: 'License records, allocation, recovery, and product changes.', group: 'Inventory' },
  { key: 'supplies-components', label: 'Accessories, consumables, and components', description: 'Stock, consumption, installation, and component activity.', group: 'Inventory' },
  { key: 'maintenance', label: 'Maintenance', description: 'Repair records, returns, and maintenance attachments.', group: 'Operations' },
  { key: 'imports-labels', label: 'Imports and labels', description: 'Import jobs and label-template changes.', group: 'Operations' },
  { key: 'integrations', label: 'Integrations', description: 'Integration configuration, tests, previews, and synchronization.', group: 'Platform' },
  { key: 'backups', label: 'Backups', description: 'Backup creation, verification, restoration, and deletion.', group: 'Platform', securitySensitive: true },
  { key: 'boards', label: 'Boards', description: 'Board item creation, movement, updates, and deletion.', group: 'Operations' },
  { key: 'platform-settings', label: 'Platform settings', description: 'Workflow and other platform configuration changes.', group: 'Platform' },
]

const securitySensitiveAuditEventKeys = new Set<string>()
for (const definition of AUDIT_EVENT_DEFINITIONS) {
  if (definition.securitySensitive) securitySensitiveAuditEventKeys.add(definition.key)
}
export const SECURITY_SENSITIVE_AUDIT_EVENT_KEYS = securitySensitiveAuditEventKeys

export function isSecuritySensitiveAuditEventKey(eventKey: string): boolean {
  return SECURITY_SENSITIVE_AUDIT_EVENT_KEYS.has(eventKey)
}

export function disabledSecuritySensitiveAuditEventKeys(
  settings: ReadonlyArray<{ eventKey: string; enabled: boolean }>,
): string[] {
  const disabledKeys: string[] = []
  for (const setting of settings) {
    if (!setting.enabled && isSecuritySensitiveAuditEventKey(setting.eventKey)) {
      disabledKeys.push(setting.eventKey)
    }
  }
  return disabledKeys
}

const catalogEntities: AuditEntity[] = ['EquipmentCategory', 'AccessoryCategory', 'ConsumableCategory', 'ComponentCategory', 'EquipmentType', 'LicenseCategory', 'LicenseProduct']
const supplyEntities: AuditEntity[] = ['InventoryAccessory', 'InventoryConsumable', 'InventoryComponent']

export function resolveAuditEventKey(action: AuditAction, entity: AuditEntity): string {
  if (entity === 'User' && ['LOGIN', 'LOGIN_FAILED', 'LOGOUT'].includes(action)) return 'authentication'
  if (entity === 'User' && action === 'SECURITY_UPDATE') return 'account-security'
  if (entity === 'User' || entity === 'UserInvite') return 'users'
  if (entity === 'Employee') return 'employees'
  if (entity === 'EmployeeNote') return 'employee-notes'
  if (entity === 'EmployeeDocument') return 'employee-documents'
  if (entity === 'Equipment' || entity === 'NetworkingEquipment') return 'equipment'
  if (entity === 'EquipmentQr') return 'equipment-qr'
  if (entity === 'Assignment' || entity === 'OfficeEquipmentAssignment') return 'assignments'
  if (entity === 'Transfer') return 'transfers'
  if (entity === 'Office') return 'offices'
  if (catalogEntities.includes(entity)) return 'catalog'
  if (entity === 'License') return 'licenses'
  if (supplyEntities.includes(entity)) return 'supplies-components'
  if (entity === 'MaintenanceRecord' || entity === 'MaintenanceAttachment') return 'maintenance'
  if (entity === 'ImportJob' || entity === 'LabelTemplate') return 'imports-labels'
  if (entity === 'Integration') return 'integrations'
  if (entity === 'Backup') return 'backups'
  if (entity === 'BoardItem') return 'boards'
  return 'platform-settings'
}
