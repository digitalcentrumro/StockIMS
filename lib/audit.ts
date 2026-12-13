import { prisma } from './prisma'
import { isSecuritySensitiveAuditEventKey, resolveAuditEventKey } from './audit-settings'
import { publishRealtimeChange } from './server/realtime-events'

export type AuditAction = 
  | 'CREATE' 
  | 'UPDATE' 
  | 'DELETE' 
  | 'ASSIGN' 
  | 'UNASSIGN' 
  | 'TRANSFER' 
  | 'RECOVER'
  | 'ADD'
  | 'CONSUME'
  | 'ADJUST'
  | 'INSTALL'
  | 'UNINSTALL'
  | 'CONNECT'
  | 'DISCONNECT'
  | 'RETURN'
  | 'RETIRE'
  | 'IMPORT'
  | 'TEST'
  | 'PREVIEW_SYNC'
  | 'RUN_SYNC'
  | 'UPSERT'
  | 'BULK_RECLAIM'
  | 'SEND_TO_REPAIR'
  | 'RETURN_FROM_REPAIR'
  | 'LOGIN' 
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'VERIFY'
  | 'RESTORE'
  | 'MOVE'
  | 'COMPLETE'
  | 'REOPEN'
  | 'ARCHIVE'
  | 'COMMENT'
  | 'TRACK'
  | 'UNTRACK'
  | 'SECURITY_UPDATE'

export type AuditEntity = 
  | 'User' 
  | 'Role'
  | 'UserInvite'
  | 'Employee' 
  | 'EmployeeNote'
  | 'EmployeeDocument'
  | 'Equipment' 
  | 'EquipmentNote'
  | 'NetworkingEquipment'
  | 'NetworkingEquipmentType'
  | 'NetworkingConnection'
  | 'EquipmentQr'
  | 'Assignment' 
  | 'Transfer' 
  | 'Office'
  | 'EquipmentCategory'
  | 'AccessoryCategory'
  | 'ConsumableCategory'
  | 'ComponentCategory'
  | 'EquipmentType'
  | 'EquipmentSpecs'
  | 'License'
  | 'LicenseCategory'
  | 'LicenseProduct'
  | 'OfficeEquipmentAssignment'
  | 'InventoryAccessory'
  | 'InventoryConsumable'
  | 'InventoryComponent'
  | 'ImportJob'
  | 'LabelTemplate'
  | 'MaintenanceRecord'
  | 'MaintenanceAttachment'
  | 'Integration'
  | 'Backup'
  | 'EmployeeDocument'
  | 'BoardItem'
  | 'Settings'

interface AuditLogDetails {
  action: AuditAction
  entity: AuditEntity
  entityId?: string
  details?: Record<string, any>
  ipAddress?: string
  userAgent?: string
}

export type AuditLogData = AuditLogDetails & (
  | { actorType?: 'USER'; userId: string }
  | { actorType: 'SYSTEM'; userId?: never }
)

export async function createAuditLog(data: AuditLogData) {
  try {
    const eventKey = resolveAuditEventKey(data.action, data.entity)
    const [setting] = await Promise.all([
      prisma.auditEventSetting.findUnique({ where: { eventKey }, select: { enabled: true } }),
      publishRealtimeChange({
        action: data.action,
        entity: data.entity,
        entityId: data.entityId,
      }),
    ])
    if (setting?.enabled === false && !isSecuritySensitiveAuditEventKey(eventKey)) return

    if (data.actorType !== 'SYSTEM') {
      // Verify user exists before creating audit log to avoid foreign key constraint errors.
      const userExists = await prisma.user.findUnique({
        where: { id: data.userId },
        select: { id: true },
      })

      if (!userExists) {
        console.warn(`[AUDIT] User ${data.userId} does not exist, skipping audit log creation`)
        return
      }
    }

    const detailsWithMetadata = {
      ...(data.details || {}),
      ...(data.ipAddress ? { ipAddress: data.ipAddress } : {}),
      ...(data.userAgent ? { userAgent: data.userAgent } : {}),
    }

    await prisma.auditLog.create({
      data: {
        userId: data.actorType === 'SYSTEM' ? null : data.userId,
        actorType: data.actorType || 'USER',
        action: data.action,
        entity: data.entity,
        entityId: data.entityId,
        details: Object.keys(detailsWithMetadata).length > 0 ? JSON.stringify(detailsWithMetadata) : null,
      },
    })
  } catch (error) {
    console.error('Failed to create audit log:', error)
    // Don't throw - audit logging should not break the main operation
  }
}

/**
 * Create audit log for failed authentication attempts
 */
export async function createFailedAuthLog(
  username: string,
  reason: string,
  ipAddress?: string,
  userAgent?: string
) {
  // Authentication failures happen before a user is authenticated. Record them
  // as StockIMS system events and keep the attempted username only in details.
  // This avoids attributing hostile or mistyped login attempts to a real user.
  await createAuditLog({
    actorType: 'SYSTEM',
    action: 'LOGIN_FAILED',
    entity: 'User',
    details: { username, reason, success: false },
    ipAddress,
    userAgent,
  })
}
