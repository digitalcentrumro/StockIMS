import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { createErrorResponse } from '@/lib/error-handler'
import { redactAuditDetailsJson } from '@/lib/audit-redaction'
import { requireUserActivityAccess } from '@/lib/user-activity-access'
import { normalizeUserActivityRange, resolveUserActivityPeriod } from '@/lib/user-activity-range'
import { USER_ACTIVITY_CATEGORY_LABELS, type UserActivityCategory, classifyUserActivity } from '@/lib/user-activity-taxonomy'

export const dynamic = 'force-dynamic'

const CATEGORY_FILTERS: Partial<Record<UserActivityCategory, Prisma.AuditLogWhereInput>> = {
  people: { entity: { in: ['Employee', 'EmployeeNote', 'EmployeeDocument'] } },
  licenses: { entity: { in: ['License', 'LicenseCategory', 'LicenseProduct'] } },
  networking: { entity: { in: ['NetworkingEquipment', 'NetworkingEquipmentType', 'NetworkingConnection'] } },
  board: { entity: 'BoardItem' },
  security: { action: { in: ['LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'SECURITY_UPDATE'] } },
  'asset-lifecycle': {
    OR: [
      { entity: { in: ['Assignment', 'Transfer', 'OfficeEquipmentAssignment', 'MaintenanceRecord', 'MaintenanceAttachment'] } },
      { action: { in: ['ASSIGN', 'UNASSIGN', 'TRANSFER', 'RECOVER', 'RETURN', 'RETIRE', 'SEND_TO_REPAIR', 'RETURN_FROM_REPAIR'] } },
    ],
  },
  inventory: {
    entity: { in: ['Equipment', 'EquipmentNote', 'EquipmentQr', 'EquipmentCategory', 'EquipmentType', 'InventoryAccessory', 'AccessoryCategory', 'InventoryConsumable', 'ConsumableCategory', 'InventoryComponent', 'ComponentCategory'] },
  },
  administration: { entity: { in: ['User', 'Role', 'UserInvite', 'Office', 'ImportJob', 'LabelTemplate', 'Integration', 'Backup', 'Settings'] } },
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  try {
    await requireUserActivityAccess(id)
    const params = req.nextUrl.searchParams
    const page = Math.max(1, Number(params.get('page') || 1))
    const pageSize = Math.max(1, Math.min(100, Number(params.get('pageSize') || 15)))
    const range = normalizeUserActivityRange(params.get('range'))
    const user = await prisma.user.findUnique({ where: { id }, select: { createdAt: true } })
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    const period = resolveUserActivityPeriod(range, new Date(), user.createdAt)
    const category = params.get('category') as UserActivityCategory | null
    const action = params.get('action')?.trim()
    const entity = params.get('entity')?.trim()
    const search = params.get('search')?.trim()
    const filters: Prisma.AuditLogWhereInput[] = []
    if (category && CATEGORY_FILTERS[category]) filters.push(CATEGORY_FILTERS[category]!)
    if (action) filters.push({ action })
    if (entity) filters.push({ entity })
    if (search) {
      filters.push({ OR: [
        { action: { contains: search, mode: 'insensitive' } },
        { entity: { contains: search, mode: 'insensitive' } },
        { details: { contains: search, mode: 'insensitive' } },
      ] })
    }
    const where: Prisma.AuditLogWhereInput = {
      userId: id,
      createdAt: { gte: period.from, lte: period.to },
      ...(filters.length ? { AND: filters } : {}),
    }
    const [logs, totalItems] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        select: { id: true, action: true, entity: true, entityId: true, details: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.auditLog.count({ where }),
    ])
    return NextResponse.json({
      items: logs.map((log) => {
        const classification = classifyUserActivity(log.action, log.entity)
        return {
          ...log,
          createdAt: log.createdAt.toISOString(),
          details: redactAuditDetailsJson(log.details),
          category: classification.category,
          categoryLabel: USER_ACTIVITY_CATEGORY_LABELS[classification.category],
        }
      }),
      pageInfo: { page, pageSize, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / pageSize)) },
    })
  } catch (error) {
    return createErrorResponse(error, 400)
  }
}
