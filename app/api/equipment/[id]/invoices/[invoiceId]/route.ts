import { after, NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { createErrorResponse, createNotFoundResponse, createRouteErrorResponse } from '@/lib/error-handler'
import { createAuditLog } from '@/lib/audit'
import { downloadFromS3, isS3Configured } from '@/lib/s3'
import {
  lockEquipmentInvoiceStorage,
  queueEquipmentInvoiceStorageDeletions,
  reconcileEquipmentInvoiceStorageDeletions,
} from '@/lib/equipment-invoice-storage'

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string; invoiceId: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.view')
    const equipmentId = params.id
    const invoiceId = params.invoiceId

    // Find the invoice
    const invoice = await prisma.equipmentInvoice.findUnique({
      where: { id: invoiceId },
      include: {
        equipment: {
          select: { officeId: true },
        },
      },
    })

    if (!invoice) {
      return createNotFoundResponse('Invoice not found')
    }

    // Verify the invoice belongs to the equipment
    if (invoice.equipmentId !== equipmentId) {
      return NextResponse.json(
        { error: 'Invoice does not belong to this equipment' },
        { status: 400 }
      )
    }

    requireOfficeAccess(permissions, invoice.equipment.officeId)

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
        { status: 500 }
      )
    }

    const object = await downloadFromS3(invoice.filePath)
    return new NextResponse(new Uint8Array(object.body), {
      headers: {
        'Content-Type': invoice.mimeType || object.contentType || 'application/octet-stream',
        'Content-Length': String(object.contentLength),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(invoice.fileName)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error: any) {
    console.error('Error downloading invoice:', error)
    return createRouteErrorResponse(error, 'Failed to download invoice')
  }
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string; invoiceId: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const equipmentId = params.id
    const invoiceId = params.invoiceId

    // Find the invoice
    const invoice = await prisma.equipmentInvoice.findUnique({
      where: { id: invoiceId },
      include: {
        equipment: true,
      },
    })

    if (!invoice) {
      return createNotFoundResponse('Invoice not found')
    }

    // Verify the invoice belongs to the equipment
    if (invoice.equipmentId !== equipmentId) {
      return NextResponse.json(
        { error: 'Invoice does not belong to this equipment' },
        { status: 400 }
      )
    }

    requireOfficeAccess(permissions, invoice.equipment.officeId)

    // Users can only delete their own uploads
    if (invoice.uploadedBy !== permissions.userId) {
      return NextResponse.json(
        { error: 'Forbidden: You can only delete files you uploaded' },
        { status: 403 }
      )
    }

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'Attached equipment document storage is temporarily unavailable. Retry the deletion.' },
        { status: 503 }
      )
    }

    const storageKeyToDelete = await prisma.$transaction(async (tx) => {
      await lockEquipmentInvoiceStorage(tx, equipmentId)
      const lockedInvoice = await tx.equipmentInvoice.findUnique({
        where: { id: invoiceId },
        select: {
          id: true,
          equipmentId: true,
          filePath: true,
          uploadedBy: true,
          equipment: { select: { officeId: true } },
        },
      })
      if (!lockedInvoice || lockedInvoice.equipmentId !== equipmentId) {
        throw new Error('Invoice no longer exists for this equipment')
      }
      requireOfficeAccess(permissions, lockedInvoice.equipment.officeId)
      if (lockedInvoice.uploadedBy !== permissions.userId) {
        throw new Error('Forbidden: You can only delete files you uploaded')
      }

      const remainingReferences = await tx.equipmentInvoice.count({
        where: { filePath: lockedInvoice.filePath, id: { not: invoiceId } },
      })
      if (remainingReferences === 0) {
        await queueEquipmentInvoiceStorageDeletions(
          tx,
          [lockedInvoice.filePath],
          'INVOICE_DELETED',
        )
      }

      await tx.equipmentInvoice.delete({ where: { id: invoiceId } })
      return remainingReferences === 0 ? lockedInvoice.filePath : null
    }, { maxWait: 10_000, timeout: 30_000 })

    if (storageKeyToDelete) {
      try {
        await reconcileEquipmentInvoiceStorageDeletions({ keys: [storageKeyToDelete] })
      } catch {
        // The committed tombstone remains durable and will be retried by a
        // later invoice/equipment mutation. Never undo committed metadata.
        console.error('Equipment invoice storage cleanup is queued for retry.')
      }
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
      entityId: equipmentId,
      details: {
        summary: `Deleted equipment document ${invoice.fileName}`,
        equipmentId,
        documentId: invoiceId,
        fileName: invoice.fileName,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('Error deleting invoice:', error)
    return createRouteErrorResponse(error, 'Failed to delete invoice')
  }
}
