import { after, NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { getCostSettings } from '@/lib/cost-settings-server'
import { createAuditLog } from '@/lib/audit'
import { scheduleLifecycleNotifications } from '@/lib/equipment-lifecycle-notifications'
import { createPublicQrToken, withEquipmentIdentityRetry } from '@/lib/equipment-identity'
import { EQUIPMENT_LIFECYCLE_STAGES, isEquipmentLifecycleStage } from '@/lib/equipment-lifecycle'
import { getRequestedAssetTagSequence } from '@/lib/asset-tag-format'
import { retireAssetTag, updateAssetTagSequence } from '@/lib/asset-tags'
import {
  EquipmentInvoiceStorageOperationError,
  listEquipmentInvoiceObjectKeys,
  lockEquipmentInvoiceStorage,
  queueEquipmentInvoiceStorageDeletions,
  reconcileEquipmentInvoiceStorageDeletions,
} from '@/lib/equipment-invoice-storage'
import { isS3Configured } from '@/lib/s3'
import { z } from 'zod'
import { equipmentInclude } from '@/lib/server/equipment-list'

const updateEquipmentSchema = z.object({
  equipmentTypeId: z.string().optional(),
  assetTag: z.string().optional().nullable(),
  serialNumber: z.string().optional().nullable(),
  imei: z.string().optional().nullable(),
  officeId: z.string().optional(),
  status: z.string().refine((val) => !val || ['IN_STOCK', 'ASSIGNED', 'TRANSFERRED', 'RETIRED'].includes(val), {
    message: 'Status must be IN_STOCK, ASSIGNED, TRANSFERRED, or RETIRED',
  }).optional(),
  statusReason: z.string().optional().nullable(), // Optional reason for status change
  lifecycleStage: z.string().optional().refine((value) => !value || isEquipmentLifecycleStage(value), {
    message: `Lifecycle stage must be one of ${EQUIPMENT_LIFECYCLE_STAGES.join(', ')}`,
  }),
  lifecycleStartDate: z.string().optional().nullable(), // Date string (YYYY-MM-DD) or ISO datetime string
  cpu: z.string().optional().nullable(),
  ram: z.string().optional().nullable(),
  storage: z.string().optional().nullable(),
  gpu: z.string().optional().nullable(),
  customCpu: z.string().optional().nullable(),
  customRam: z.string().optional().nullable(),
  customStorage: z.string().optional().nullable(),
  customGpu: z.string().optional().nullable(),
  supplier: z.string().optional().nullable(),
  purchaseCost: z.number().optional().nullable(),
  currency: z.string().optional().nullable(),
  purchaseOrder: z.string().optional().nullable(),
  warrantyStartDate: z.string().optional().nullable(),
  warrantyEndDate: z.string().optional().nullable(),
  contractReference: z.string().optional().nullable(),
})

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params
  try {
    const permissions = await requirePermissionKey('equipment.view')
    const equipment = await prisma.equipment.findUnique({
      where: { id: params.id },
      include: equipmentInclude,
    })
    if (!equipment) return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    requireOfficeAccess(permissions, equipment.officeId)
    return NextResponse.json(equipment)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to load equipment' }, { status: 403 })
  }
}

export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const body = await req.json()
    const data = updateEquipmentSchema.parse(body)
    const costSettings = await getCostSettings()

    const equipment = await prisma.equipment.findUnique({
      where: { id: params.id },
      include: {
        equipmentType: true,
        office: true,
        assignments: {
          include: {
            employee: true,
          },
        },
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)
    if (data.officeId !== undefined) requireOfficeAccess(permissions, data.officeId)

    // Get old values for audit log
    const oldValues = {
      serialNumber: equipment.serialNumber,
      assetTag: equipment.assetTag,
      imei: equipment.imei,
      officeId: equipment.officeId,
      status: equipment.status,
      lifecycleStage: equipment.lifecycleStage,
      lifecycleStartDate: equipment.lifecycleStartDate,
      cpu: equipment.cpu,
      ram: equipment.ram,
      storage: equipment.storage,
      gpu: equipment.gpu,
      customCpu: equipment.customCpu,
      customRam: equipment.customRam,
      customStorage: equipment.customStorage,
      customGpu: equipment.customGpu,
      supplier: equipment.supplier,
      purchaseCost: equipment.purchaseCost,
      currency: equipment.currency,
      purchaseOrder: equipment.purchaseOrder,
      warrantyStartDate: equipment.warrantyStartDate,
      warrantyEndDate: equipment.warrantyEndDate,
      contractReference: equipment.contractReference,
    }

    // Check if status changed
    const oldStatus = equipment.status
    const newStatus = data.status || equipment.status
    const statusChanged = data.status !== undefined && data.status !== oldStatus
    const statusReason = data.statusReason

    // Handle lifecycle start date
    let lifecycleStartDate: string | null | undefined = data.lifecycleStartDate
    if (lifecycleStartDate !== undefined && lifecycleStartDate !== null) {
      // If it's a date string (YYYY-MM-DD), convert to ISO datetime
      if (lifecycleStartDate.match(/^\d{4}-\d{2}-\d{2}$/)) {
        lifecycleStartDate = new Date(lifecycleStartDate + 'T00:00:00Z').toISOString()
      }
    }

    // Build update data
    const updateData: any = {}
    if (data.equipmentTypeId !== undefined) updateData.equipmentTypeId = data.equipmentTypeId
    if (data.serialNumber !== undefined) updateData.serialNumber = data.serialNumber || null
    if (data.imei !== undefined) updateData.imei = data.imei || null
    if (data.officeId !== undefined) updateData.officeId = data.officeId
    if (data.status !== undefined) updateData.status = data.status
    if (data.lifecycleStage !== undefined) updateData.lifecycleStage = data.lifecycleStage
    if (lifecycleStartDate !== undefined) updateData.lifecycleStartDate = lifecycleStartDate || null
    if (data.cpu !== undefined) updateData.cpu = data.cpu || null
    if (data.ram !== undefined) updateData.ram = data.ram || null
    if (data.storage !== undefined) updateData.storage = data.storage || null
    if (data.gpu !== undefined) updateData.gpu = data.gpu || null
    if (data.customCpu !== undefined) updateData.customCpu = data.customCpu || null
    if (data.customRam !== undefined) updateData.customRam = data.customRam || null
    if (data.customStorage !== undefined) updateData.customStorage = data.customStorage || null
    if (data.customGpu !== undefined) updateData.customGpu = data.customGpu || null
    if (data.supplier !== undefined) updateData.supplier = data.supplier || null
    if (data.purchaseCost !== undefined) updateData.purchaseCost = data.purchaseCost ?? null
    if (data.purchaseCost !== undefined) updateData.currency = data.purchaseCost == null ? null : costSettings.currency
    if (data.purchaseOrder !== undefined) updateData.purchaseOrder = data.purchaseOrder || null
    if (data.warrantyStartDate !== undefined) updateData.warrantyStartDate = data.warrantyStartDate ? new Date(data.warrantyStartDate) : null
    if (data.warrantyEndDate !== undefined) updateData.warrantyEndDate = data.warrantyEndDate ? new Date(data.warrantyEndDate) : null
    if (data.contractReference !== undefined) updateData.contractReference = data.contractReference || null

    if (!equipment.publicQrToken) updateData.publicQrToken = createPublicQrToken()

    const assetTagSequence = equipment.assetTag
      ? getRequestedAssetTagSequence(equipment.assetTag, data.assetTag)
      : null
    const updateEquipment = (client: any, assetTag?: string) => client.equipment.update({
        where: { id: params.id },
        data: assetTag ? { ...updateData, assetTag } : updateData,
        include: {
          equipmentType: true,
          office: true,
          assignments: {
            include: {
              employee: true,
            },
          },
        },
      })
    const updatedEquipment = !equipment.assetTag
      ? await withEquipmentIdentityRetry({
          officeId: data.officeId || equipment.officeId,
          equipmentTypeId: data.equipmentTypeId || equipment.equipmentTypeId,
          publicQrToken: updateData.publicQrToken || equipment.publicQrToken,
        }, (identity, client) => updateEquipment(client, identity.assetTag))
      : assetTagSequence === null
        ? await updateEquipment(prisma)
        : await updateAssetTagSequence({
          entity: 'EQUIPMENT',
          entityId: equipment.id,
          currentTag: equipment.assetTag || '',
          sequence: assetTagSequence,
          updateRecord: (client, assetTag) => updateEquipment(client, assetTag),
        })

    // Create status history record if status changed
    if (statusChanged) {
      await prisma.equipmentStatusHistory.create({
        data: {
          equipmentId: params.id,
          fromStatus: oldStatus,
          toStatus: newStatus,
          reason: statusReason || null,
          changedBy: permissions.userId,
        },
      })
    }

    // Schedule lifecycle notifications if lifecycle start date was set or updated
    if (lifecycleStartDate !== undefined) {
      const newLifecycleDate = lifecycleStartDate ? new Date(lifecycleStartDate) : null
      await scheduleLifecycleNotifications(params.id, newLifecycleDate)
    }

    // Build audit log details with old and new values for changed fields
    const auditDetails: any = {}
    
    // Track all changes
    if (updatedEquipment.assetTag !== oldValues.assetTag) {
      auditDetails.oldAssetTag = oldValues.assetTag
      auditDetails.assetTag = updatedEquipment.assetTag
    }
    if (data.serialNumber !== undefined && data.serialNumber !== oldValues.serialNumber) {
      auditDetails.oldSerialNumber = oldValues.serialNumber
      auditDetails.serialNumber = data.serialNumber || null
    }
    if (data.imei !== undefined && data.imei !== oldValues.imei) {
      auditDetails.oldImei = oldValues.imei
      auditDetails.imei = data.imei || null
    }
    if (data.officeId !== undefined && data.officeId !== oldValues.officeId) {
      auditDetails.oldOfficeId = oldValues.officeId
      auditDetails.officeId = data.officeId
    }
    if (statusChanged) {
      auditDetails.oldStatus = oldStatus
      auditDetails.newStatus = newStatus
    }
    if (data.lifecycleStage !== undefined && data.lifecycleStage !== oldValues.lifecycleStage) {
      auditDetails.oldLifecycleStage = oldValues.lifecycleStage
      auditDetails.lifecycleStage = data.lifecycleStage
    }
    if (statusReason !== undefined) {
      auditDetails.statusReason = statusReason || null
    }
    if (lifecycleStartDate !== undefined) {
      const oldDate = oldValues.lifecycleStartDate ? new Date(oldValues.lifecycleStartDate).toISOString().split('T')[0] : null
      const newDate = lifecycleStartDate || null
      if (oldDate !== newDate) {
        auditDetails.oldLifecycleStartDate = oldDate
        auditDetails.lifecycleStartDate = newDate
      }
    }
    if (data.cpu !== undefined && data.cpu !== oldValues.cpu) {
      auditDetails.oldCpu = oldValues.cpu
      auditDetails.cpu = data.cpu || null
    }
    if (data.ram !== undefined && data.ram !== oldValues.ram) {
      auditDetails.oldRam = oldValues.ram
      auditDetails.ram = data.ram || null
    }
    if (data.storage !== undefined && data.storage !== oldValues.storage) {
      auditDetails.oldStorage = oldValues.storage
      auditDetails.storage = data.storage || null
    }
    if (data.gpu !== undefined && data.gpu !== oldValues.gpu) {
      auditDetails.oldGpu = oldValues.gpu
      auditDetails.gpu = data.gpu || null
    }
    if (data.customCpu !== undefined && data.customCpu !== oldValues.customCpu) {
      auditDetails.oldCustomCpu = oldValues.customCpu
      auditDetails.customCpu = data.customCpu || null
    }
    if (data.customRam !== undefined && data.customRam !== oldValues.customRam) {
      auditDetails.oldCustomRam = oldValues.customRam
      auditDetails.customRam = data.customRam || null
    }
    if (data.customStorage !== undefined && data.customStorage !== oldValues.customStorage) {
      auditDetails.oldCustomStorage = oldValues.customStorage
      auditDetails.customStorage = data.customStorage || null
    }
    if (data.customGpu !== undefined && data.customGpu !== oldValues.customGpu) {
      auditDetails.oldCustomGpu = oldValues.customGpu
      auditDetails.customGpu = data.customGpu || null
    }
    if (data.supplier !== undefined && data.supplier !== oldValues.supplier) {
      auditDetails.oldSupplier = oldValues.supplier
      auditDetails.supplier = data.supplier || null
    }
    if (data.purchaseCost !== undefined && String(data.purchaseCost ?? '') !== String(oldValues.purchaseCost ?? '')) {
      auditDetails.oldPurchaseCost = oldValues.purchaseCost?.toString() || null
      auditDetails.purchaseCost = data.purchaseCost ?? null
    }
    if (data.currency !== undefined && data.currency !== oldValues.currency) {
      auditDetails.oldCurrency = oldValues.currency
      auditDetails.currency = data.currency || null
    }
    if (data.purchaseOrder !== undefined && data.purchaseOrder !== oldValues.purchaseOrder) {
      auditDetails.oldPurchaseOrder = oldValues.purchaseOrder
      auditDetails.purchaseOrder = data.purchaseOrder || null
    }
    if (data.warrantyStartDate !== undefined) {
      auditDetails.oldWarrantyStartDate = oldValues.warrantyStartDate ? new Date(oldValues.warrantyStartDate).toISOString().slice(0, 10) : null
      auditDetails.warrantyStartDate = data.warrantyStartDate || null
    }
    if (data.warrantyEndDate !== undefined) {
      auditDetails.oldWarrantyEndDate = oldValues.warrantyEndDate ? new Date(oldValues.warrantyEndDate).toISOString().slice(0, 10) : null
      auditDetails.warrantyEndDate = data.warrantyEndDate || null
    }
    if (data.contractReference !== undefined && data.contractReference !== oldValues.contractReference) {
      auditDetails.oldContractReference = oldValues.contractReference
      auditDetails.contractReference = data.contractReference || null
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'UPDATE',
      entity: 'Equipment',
      entityId: params.id,
      details: auditDetails,
    })

    return NextResponse.json(updatedEquipment)
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      // Format Zod validation errors into a readable message
      const errorMessages = error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ')
      return NextResponse.json({ error: `Validation error: ${errorMessages}` }, { status: 400 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to update equipment' },
      { status: 400 }
    )
  }
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const equipment = await prisma.equipment.findUnique({
      where: { id: params.id },
      include: {
        office: true,
        equipmentType: true,
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'Attached equipment document storage is temporarily unavailable. Retry the deletion.' },
        { status: 503 },
      )
    }

    // Prefix enumeration may involve remote pagination and therefore happens
    // before the short advisory-lock transaction. Invoice rows are queried
    // again while locked so a concurrent committed upload cannot be missed.
    const storedObjectKeys = await listEquipmentInvoiceObjectKeys(params.id)

    const queuedStorageKeys = await prisma.$transaction(async (tx) => {
      await lockEquipmentInvoiceStorage(tx, params.id)

      const lockedEquipment = await tx.equipment.findUnique({
        where: { id: params.id },
        select: { id: true, officeId: true },
      })
      if (!lockedEquipment) throw new Error('Equipment not found')
      requireOfficeAccess(permissions, lockedEquipment.officeId)

      const invoiceRecords = await tx.equipmentInvoice.findMany({
        where: { equipmentId: params.id },
        select: { filePath: true },
      })
      const candidateKeys = Array.from(new Set([
        ...storedObjectKeys,
        ...invoiceRecords.map((invoice) => invoice.filePath),
      ]))
      const sharedReferences = candidateKeys.length > 0
        ? await tx.equipmentInvoice.findMany({
            where: {
              equipmentId: { not: params.id },
              filePath: { in: candidateKeys },
            },
            select: { filePath: true },
          })
        : []
      const sharedKeys = new Set(sharedReferences.map((invoice) => invoice.filePath))
      const exclusiveKeys = candidateKeys.filter((key) => !sharedKeys.has(key))
      await queueEquipmentInvoiceStorageDeletions(
        tx,
        exclusiveKeys,
        'EQUIPMENT_DELETED',
      )

      await tx.inventoryComponent.updateMany({
        where: { installedEquipmentId: params.id },
        data: {
          status: 'IN_STOCK',
          installedEquipmentId: null,
          installedAt: null,
        },
      })
      await tx.equipment.delete({ where: { id: params.id } })
      await retireAssetTag('EQUIPMENT', params.id, tx)
      return exclusiveKeys
    }, { maxWait: 10_000, timeout: 30_000 })

    try {
      await reconcileEquipmentInvoiceStorageDeletions({
        keys: queuedStorageKeys,
        limit: Math.max(queuedStorageKeys.length, 1),
      })
    } catch {
      // Metadata deletion is committed. Durable tombstones keep failed object
      // cleanup retryable without resurrecting the equipment record.
      console.error('Deleted equipment document cleanup is queued for retry.')
    }

    after(async () => {
      try {
        await reconcileEquipmentInvoiceStorageDeletions({ limit: 10 })
      } catch {
        console.error('Equipment invoice storage reconciliation remains queued for retry.')
      }
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'Equipment',
      entityId: params.id,
      details: {
        officeId: equipment.officeId,
        officeName: equipment.office?.name || null,
        office: equipment.office ? { name: equipment.office.name } : null,
        equipmentTypeId: equipment.equipmentTypeId,
        equipmentTypeName: equipment.equipmentType?.name || null,
        equipmentType: equipment.equipmentType ? { name: equipment.equipmentType.name } : null,
        serialNumber: equipment.serialNumber,
        assetTag: equipment.assetTag,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    if (error instanceof EquipmentInvoiceStorageOperationError) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    return NextResponse.json(
      { error: error.message || 'Failed to delete equipment' },
      { status: 400 }
    )
  }
}
