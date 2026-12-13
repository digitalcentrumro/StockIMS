import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'
import { createAuditLog } from '@/lib/audit'
import { getSafeFileExtension, sanitizeFilename, validateFileContent } from '@/lib/security'
import { isS3Configured, uploadToS3 } from '@/lib/s3'

const ALLOWED_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png']
const ALLOWED_FILE_TYPE_SET = new Set(ALLOWED_FILE_TYPES)
const ALLOWED_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png'])
const MAX_FILE_SIZE = 10 * 1024 * 1024

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params

  try {
    const permissions = await requirePermissionKey('equipment.manage')
    const record = await prisma.maintenanceRecord.findUnique({
      where: { id: params.id },
      select: { id: true, status: true, equipmentId: true, equipment: { select: { officeId: true } } },
    })

    if (!record) {
      return NextResponse.json({ error: 'Maintenance record not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, record.equipment.officeId)
    if (record.status === 'DELETED') {
      return NextResponse.json({ error: 'Deleted maintenance reports cannot receive attachments' }, { status: 409 })
    }
    const formData = await req.formData()
    const rawFileName = String(formData.get('fileName') || '').trim()
    const notes = String(formData.get('notes') || '').trim()
    const file = formData.get('file')

    if (!rawFileName) {
      return NextResponse.json({ error: 'Document name is required' }, { status: 400 })
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'A PDF, PNG, or JPG file is required' }, { status: 400 })
    }

    if (!ALLOWED_FILE_TYPE_SET.has(file.type)) {
      return NextResponse.json({ error: 'Invalid file type. Upload a PDF, PNG, or JPG file.' }, { status: 400 })
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'File exceeds maximum size of 10MB' }, { status: 400 })
    }

    const extension = getSafeFileExtension(file.name)
    if (!extension || !ALLOWED_EXTENSIONS.has(extension)) {
      return NextResponse.json({ error: 'Invalid file extension. Upload a PDF, PNG, or JPG file.' }, { status: 400 })
    }

    const isValidContent = await validateFileContent(file, ALLOWED_FILE_TYPES)
    if (!isValidContent) {
      return NextResponse.json({ error: 'File content does not match its type.' }, { status: 400 })
    }

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
        { status: 500 },
      )
    }

    const safeDocumentName = sanitizeFilename(rawFileName)
    const safeUploadName = sanitizeFilename(file.name)
    const storageKey = `maintenance-attachments/${record.equipmentId}/${record.id}/${Date.now()}_${safeUploadName}`
    const bytes = await file.arrayBuffer()

    await uploadToS3({
      key: storageKey,
      body: Buffer.from(bytes),
      contentType: file.type,
    })

    const attachment = await prisma.maintenanceAttachment.create({
      data: {
        maintenanceRecordId: record.id,
        fileName: safeDocumentName,
        fileUrl: storageKey,
        fileType: file.type,
        notes: notes || null,
        uploadedBy: permissions.userId,
      },
    })

    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'MaintenanceAttachment',
      entityId: attachment.id,
      details: {
        maintenanceRecordId: record.id,
        equipmentId: record.equipmentId,
        fileName: attachment.fileName,
        fileType: attachment.fileType,
      },
    })

    return NextResponse.json(attachment, { status: 201 })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to add attachment' },
      { status: 500 },
    )
  }
}
