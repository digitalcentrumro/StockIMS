import { after, NextRequest, NextResponse } from 'next/server'
import type { EquipmentInvoice } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { validateFileContent, sanitizeFilename, getSafeFileExtension } from '@/lib/security'
import { createErrorResponse, createNotFoundResponse, createRouteErrorResponse } from '@/lib/error-handler'
import { isS3Configured } from '@/lib/s3'
import { createAuditLog } from '@/lib/audit'
import {
  cleanupAttemptedEquipmentInvoiceUploadKeys,
  createEquipmentInvoiceObjectKey,
  lockEquipmentInvoiceStorage,
  reconcileEquipmentInvoiceStorageDeletions,
  releaseCommittedEquipmentInvoiceUploads,
  stageEquipmentInvoiceUploads,
} from '@/lib/equipment-invoice-storage'

const ALLOWED_FILE_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
  'application/vnd.ms-excel', // .xls
]
const ALLOWED_FILE_TYPE_SET = new Set(ALLOWED_FILE_TYPES)

const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB

export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const equipmentId = params.id
    
    // Verify equipment exists
    const equipment = await prisma.equipment.findUnique({
      where: { id: equipmentId },
      include: {
        equipmentType: true,
      },
    })

    if (!equipment) {
      return createNotFoundResponse('Equipment not found')
    }

    requireOfficeAccess(permissions, equipment.officeId)

    const formData = await request.formData()
    const files = formData.getAll('files') as File[]

    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No files uploaded' }, { status: 400 })
    }

    // Limit number of files per upload
    if (files.length > 10) {
      return NextResponse.json(
        { error: 'Maximum 10 files allowed per upload' },
        { status: 400 }
      )
    }

    // Validate files
    for (const file of files) {
      // Validate MIME type
      if (!ALLOWED_FILE_TYPE_SET.has(file.type)) {
        return NextResponse.json(
          { error: `File ${file.name} has invalid type. Allowed: PDF, JPEG, PNG, Excel` },
          { status: 400 }
        )
      }
      
      // Validate file size
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `File ${file.name} exceeds maximum size of 10MB` },
          { status: 400 }
        )
      }
    }

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
        { status: 500 }
      )
    }

    if (!prisma.equipmentInvoice) {
      return createErrorResponse(
        new Error('Database model not available'),
        500,
        'Database model not available. Please restart the server.'
      )
    }

    const contentValidationResults = await Promise.all(
      files.map(async (file) => ({
        file,
        isValidContent: await validateFileContent(file, ALLOWED_FILE_TYPES),
      }))
    )
    const invalidContent = contentValidationResults.find((result) => !result.isValidContent)
    if (invalidContent) {
      return NextResponse.json(
        { error: `File ${invalidContent.file.name} content does not match its type. File may be corrupted or malicious.` },
        { status: 400 }
      )
    }

    const pendingUploads = await Promise.all(contentValidationResults.map(async ({ file }) => {
      const sanitizedName = sanitizeFilename(file.name)
      const fileExtension = getSafeFileExtension(file.name) || 'bin'
      const extensionSuffix = `.${fileExtension}`
      const sanitizedBaseName = sanitizedName.toLowerCase().endsWith(extensionSuffix)
        ? sanitizedName.slice(0, -extensionSuffix.length)
        : sanitizedName
      const storedFileName = `${sanitizedBaseName}${extensionSuffix}`
      const bytes = await file.arrayBuffer()
      return {
        file,
        buffer: Buffer.from(bytes),
        s3Key: createEquipmentInvoiceObjectKey(equipmentId, storedFileName),
      }
    }))
    const uploadedKeys = pendingUploads.map((upload) => upload.s3Key)

    // Cleanup intent is durable before any object write. Keys are globally
    // collision-resistant and remain staged until the short DB transaction
    // atomically inserts invoice metadata and releases their cleanup jobs.
    await stageEquipmentInvoiceUploads(pendingUploads.map(({ file, buffer, s3Key }) => ({
      key: s3Key,
      body: buffer,
      contentType: file.type,
    })))

    let uploadedInvoices: EquipmentInvoice[]
    try {
      uploadedInvoices = await prisma.$transaction(async (tx) => {
        await lockEquipmentInvoiceStorage(tx, equipmentId)
        const lockedEquipment = await tx.equipment.findUnique({
          where: { id: equipmentId },
          select: { id: true, officeId: true },
        })
        if (!lockedEquipment) throw new Error('Equipment no longer exists')
        requireOfficeAccess(permissions, lockedEquipment.officeId)

        const invoices = await Promise.all(pendingUploads.map(({ file, s3Key }) =>
          tx.equipmentInvoice.create({
            data: {
              equipmentId,
              fileName: sanitizeFilename(file.name),
              filePath: s3Key,
              fileSize: file.size,
              mimeType: file.type,
              uploadedBy: permissions.userId,
            },
          }),
        ))
        await releaseCommittedEquipmentInvoiceUploads(tx, uploadedKeys)
        return invoices
      }, { maxWait: 10_000, timeout: 30_000 })
    } catch (error) {
      try {
        const cleanup = await cleanupAttemptedEquipmentInvoiceUploadKeys(uploadedKeys)
        if (cleanup.pending > 0) {
          console.error('Equipment invoice upload rollback queued storage cleanup for retry.')
        }
      } catch (cleanupError) {
        console.error('Equipment invoice upload rollback could not update its durable cleanup state.')
      }
      throw error
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'Equipment',
      entityId: equipment.id,
      details: {
        summary: `Uploaded ${uploadedInvoices.length} document${uploadedInvoices.length === 1 ? '' : 's'} for ${equipment.equipmentType.name}`,
        equipmentId: equipment.id,
        assetTag: equipment.assetTag,
        equipmentTypeName: equipment.equipmentType.name,
        documents: uploadedInvoices.map((invoice) => ({
          id: invoice.id,
          fileName: invoice.fileName,
          fileSize: invoice.fileSize,
          mimeType: invoice.mimeType,
        })),
      },
    })

    after(async () => {
      try {
        await reconcileEquipmentInvoiceStorageDeletions({ limit: 10 })
      } catch {
        console.error('Equipment invoice storage reconciliation remains queued for retry.')
      }
    })

    return NextResponse.json({
      message: 'Invoices uploaded successfully',
      invoices: uploadedInvoices,
    })
  } catch (error: any) {
    return createRouteErrorResponse(error, 'Failed to upload equipment documents')
  }
}

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.view')
    const equipmentId = params.id

    const equipment = await prisma.equipment.findUnique({
      where: { id: equipmentId },
      select: { officeId: true },
    })

    if (!equipment) {
      return createNotFoundResponse('Equipment not found')
    }

    requireOfficeAccess(permissions, equipment.officeId)

    const invoices = await prisma.equipmentInvoice.findMany({
      where: { equipmentId },
      orderBy: { createdAt: 'desc' },
    })

    after(async () => {
      try {
        await reconcileEquipmentInvoiceStorageDeletions({ limit: 5 })
      } catch {
        console.error('Equipment invoice storage reconciliation remains queued for retry.')
      }
    })

    return NextResponse.json({ invoices })
  } catch (error: any) {
    return createRouteErrorResponse(error, 'Failed to load equipment documents')
  }
}
