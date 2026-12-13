import { NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { sanitizeFilename } from '@/lib/security'
import { deleteFromS3, getS3ObjectBuffer, isS3Configured } from '@/lib/s3'

export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params

  try {
    const permissions = await requirePermissionKey('equipment.view')
    const attachment = await prisma.maintenanceAttachment.findUnique({
      where: { id: params.id },
      include: { maintenanceRecord: { select: { equipment: { select: { officeId: true } } } } },
    })

    if (!attachment) {
      return NextResponse.json({ error: 'Attachment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, attachment.maintenanceRecord.equipment.officeId)

    if (/^https?:\/\//i.test(attachment.fileUrl)) {
      return NextResponse.redirect(attachment.fileUrl)
    }

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
        { status: 500 },
      )
    }

    const fileBuffer = await getS3ObjectBuffer(attachment.fileUrl)
    const fileBody = fileBuffer.buffer.slice(
      fileBuffer.byteOffset,
      fileBuffer.byteOffset + fileBuffer.byteLength,
    ) as ArrayBuffer
    const fileName = sanitizeFilename(attachment.fileName)

    return new NextResponse(fileBody, {
      headers: {
        'Content-Type': attachment.fileType || 'application/octet-stream',
        'Content-Disposition': `inline; filename="${fileName}"`,
        'Cache-Control': 'private, max-age=300',
      },
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load attachment' },
      { status: 500 },
    )
  }
}

export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params

  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const attachment = await prisma.maintenanceAttachment.findUnique({
      where: { id: params.id },
      include: {
        maintenanceRecord: {
          select: { equipmentId: true, status: true, equipment: { select: { officeId: true } } },
        },
      },
    })

    if (!attachment) {
      return NextResponse.json({ error: 'Attachment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, attachment.maintenanceRecord.equipment.officeId)
    if (attachment.maintenanceRecord.status === 'DELETED') {
      return NextResponse.json({ error: 'Deleted maintenance reports cannot change attachments' }, { status: 409 })
    }

    await prisma.maintenanceAttachment.delete({ where: { id: attachment.id } })
    if (!/^https?:\/\//i.test(attachment.fileUrl) && isS3Configured()) {
      await deleteFromS3(attachment.fileUrl).catch((error) => {
        console.warn('Failed to delete maintenance attachment from storage:', error)
      })
    }

    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'MaintenanceAttachment',
      entityId: attachment.id,
      details: {
        maintenanceRecordId: attachment.maintenanceRecordId,
        equipmentId: attachment.maintenanceRecord.equipmentId,
        fileName: attachment.fileName,
      },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete attachment' },
      { status: 500 },
    )
  }
}
