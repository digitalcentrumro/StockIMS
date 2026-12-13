import { NextRequest, NextResponse } from 'next/server'
import { officeScopeWhere, requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { dateInputToUtc } from '@/lib/history-time'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import { checkRateLimit, getClientIp } from '@/lib/security'
import { createErrorResponse, createRouteErrorResponse } from '@/lib/error-handler'
import { createNotificationsForAllUsers } from '@/lib/notifications'
import { scheduleLifecycleNotifications } from '@/lib/equipment-lifecycle-notifications'
import { withEquipmentIdentityRetry } from '@/lib/equipment-identity'
import { EQUIPMENT_LIFECYCLE_STAGES, isEquipmentLifecycleStage } from '@/lib/equipment-lifecycle'
import { z } from 'zod'
import { getEquipmentList } from '@/lib/server/equipment-list'

const createEquipmentSchema = z.object({
  equipmentTypeId: z.string(),
  officeId: z.string(),
  quantity: z.number().int().positive().default(1),
  assetTag: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  imei: z.string().optional().nullable(),
  lifecycleStage: z.string().optional().refine((value) => !value || isEquipmentLifecycleStage(value), {
    message: `Lifecycle stage must be one of ${EQUIPMENT_LIFECYCLE_STAGES.join(', ')}`,
  }),
  cpu: z.string().optional().nullable(),
  ram: z.string().optional().nullable(),
  storage: z.string().optional().nullable(),
  gpu: z.string().optional().nullable(),
  customCpu: z.string().optional().nullable(),
  customRam: z.string().optional().nullable(),
  customStorage: z.string().optional().nullable(),
  customGpu: z.string().optional().nullable(),
  purchaseTicket: z.string().optional().nullable(),
  lifecycleStartDate: z.string().optional().nullable(), // ISO date string
  supplier: z.string().optional().nullable(),
  purchaseCost: z.number().optional().nullable(),
  currency: z.string().optional().nullable(),
  purchaseOrder: z.string().optional().nullable(),
  warrantyStartDate: z.string().optional().nullable(),
  warrantyEndDate: z.string().optional().nullable(),
  contractReference: z.string().optional().nullable(),
  units: z.array(z.object({ assetTag: z.string().min(1), serialNumber: z.string().optional().nullable(), imei: z.string().optional().nullable() })).max(500).optional(),
})

export async function GET(req: NextRequest) {
  try {
    const ip = getClientIp(req)
    const rateLimit = checkRateLimit(`equipment:${ip}`, 600, 60000)

    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(Math.ceil((rateLimit.resetTime - Date.now()) / 1000)),
          },
        },
      )
    }

    const permissions = await requirePermissionKey('equipment.view')
    const searchParams = req.nextUrl.searchParams
    const { equipment, total, page, limit } = await getEquipmentList(searchParams, permissions)
    const hasPaginationParams = searchParams.has('page') || searchParams.has('limit')
    const response = hasPaginationParams
      ? NextResponse.json({
          equipment,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
        })
      : NextResponse.json(equipment)

    response.headers.set('X-RateLimit-Limit', '600')
    response.headers.set('X-RateLimit-Remaining', String(rateLimit.remaining))
    response.headers.set('X-RateLimit-Reset', String(rateLimit.resetTime))
    return response
  } catch (error: any) {
    return createErrorResponse(error, 403)
  }
}

export async function POST(req: NextRequest) {
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const body = await req.json()
    const data = createEquipmentSchema.parse(body)
    const costSettings = await getCostSettings()

    requireOfficeAccess(permissions, data.officeId)

    // Check if this is office equipment
    const equipmentType = await prisma.equipmentType.findUnique({
      where: { id: data.equipmentTypeId },
      include: {
        equipmentCategory: true,
      },
    })

    if (!equipmentType) {
      return NextResponse.json({ error: 'Equipment type not found' }, { status: 404 })
    }

    // Determine if this is office equipment
    const isOfficeEquipment = equipmentType.equipmentCategory?.assignmentType === 'OFFICE'
    // For office equipment, set status to ASSIGNED directly (will be assigned to office immediately)
    // For regular equipment, set status to IN_STOCK
    const initialStatus = isOfficeEquipment ? 'ASSIGNED' : 'IN_STOCK'

    const quantity = data.units?.length || data.quantity || 1

    // Parse lifecycle start date if provided
    const lifecycleStartDate = data.lifecycleStartDate 
      ? new Date(data.lifecycleStartDate) 
      : null

    // Create multiple equipment items
    const equipmentItems = await Promise.all(Array.from({ length: quantity }, async (_, index) => {
      const unit = data.units?.[index]
      const equipment = await withEquipmentIdentityRetry(
        {
          officeId: data.officeId,
          equipmentTypeId: data.equipmentTypeId,
          assetTag: unit?.assetTag || (quantity === 1 ? data.assetTag : null),
        },
        (identity, client) => client.equipment.create({
          data: {
            equipmentTypeId: data.equipmentTypeId,
            assetTag: identity.assetTag,
            publicQrToken: identity.publicQrToken,
            serialNumber: unit?.serialNumber || data.serialNumber || null,
            imei: unit?.imei || data.imei || null,
            officeId: data.officeId,
            status: initialStatus,
            lifecycleStage: data.lifecycleStage || (initialStatus === 'ASSIGNED' ? 'ASSIGNED' : 'READY'),
            cpu: data.cpu || null,
            ram: data.ram || null,
            storage: data.storage || null,
            gpu: data.gpu || null,
            customCpu: data.customCpu || null,
            customRam: data.customRam || null,
            customStorage: data.customStorage || null,
            customGpu: data.customGpu || null,
            lifecycleStartDate: lifecycleStartDate,
            supplier: data.supplier || null,
            purchaseCost: data.purchaseCost ?? null,
            currency: data.purchaseCost == null ? null : costSettings.currency,
            purchaseOrder: data.purchaseOrder || null,
            warrantyStartDate: data.warrantyStartDate ? new Date(data.warrantyStartDate) : null,
            warrantyEndDate: data.warrantyEndDate ? new Date(data.warrantyEndDate) : null,
            contractReference: data.contractReference || null,
          },
          include: {
            equipmentType: true,
            office: true,
          },
        }),
      )

      if (lifecycleStartDate) {
        await scheduleLifecycleNotifications(equipment.id, lifecycleStartDate)
      }

      return equipment
    }))

    if (equipmentItems.length > 0) {
      const firstItem = equipmentItems[0]
      await createAuditLog({
        userId: permissions.userId,
        action: 'CREATE',
        entity: 'Equipment',
        entityId: firstItem.id,
        details: {
          summary: `Added ${quantity} ${firstItem.equipmentType.name}${quantity === 1 ? '' : ' units'} to Equipment Inventory at ${firstItem.office.name}`,
          equipmentIds: equipmentItems.map((item) => item.id),
          equipmentTypeId: firstItem.equipmentTypeId,
          equipmentTypeName: firstItem.equipmentType.name,
          officeId: firstItem.officeId,
          officeName: firstItem.office.name,
          quantity,
          serialNumber: quantity === 1 ? firstItem.serialNumber || null : null,
          assetTag: quantity === 1 ? firstItem.assetTag || null : null,
          imei: quantity === 1 ? firstItem.imei || null : null,
          purchaseTicket: data.purchaseTicket || null,
          supplier: firstItem.supplier,
          purchaseCost: firstItem.purchaseCost?.toString() || null,
          currency: firstItem.currency,
          lifecycleStartDate: lifecycleStartDate?.toISOString() || null,
          lifecycleStage: firstItem.lifecycleStage,
          bulkOperation: quantity > 1,
        },
      })
    }

    // Create notification for all users about new equipment
    if (equipmentItems.length > 0) {
      const firstItem = equipmentItems[0]
      // Get user name for notification
      const user = await prisma.user.findUnique({
        where: { id: permissions.userId },
        select: { name: true, username: true },
      })
      const userName = user?.name || user?.username || 'Unknown User'
      
      await createNotificationsForAllUsers({
        type: 'EQUIPMENT_ADDED',
        title: `New Equipment Added`,
        message: `${quantity} ${firstItem.equipmentType.name} added to ${firstItem.office.name} by ${userName}`,
        entity: 'Equipment',
        entityId: firstItem.id,
        officeId: firstItem.officeId,
        actorUserId: permissions.userId,
        actorName: userName,
        metadata: {
          officeId: firstItem.officeId,
          quantity,
        },
      })
    }

    const equipmentIds = equipmentItems.map(item => item.id)
    
    if (quantity === 1) {
      return NextResponse.json(
        {
          ...equipmentItems[0],
          equipmentIds: equipmentIds,
        },
        { status: 201 }
      )
    } else {
      return NextResponse.json(
        {
          items: equipmentItems,
          equipmentIds: equipmentIds,
        },
        { status: 201 }
      )
    }
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 })
    }
    return createRouteErrorResponse(error, 'Failed to create equipment', 400)
  }
}
