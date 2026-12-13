import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { validateFileContent, sanitizeFilename, getSafeFileExtension } from '@/lib/security'
import { createErrorResponse, createNotFoundResponse } from '@/lib/error-handler'
import { uploadToS3, isS3Configured } from '@/lib/s3'
import { createNotificationsForTrackingUsers } from '@/lib/notifications'
import { createAuditLog } from '@/lib/audit'

const ALLOWED_FILE_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/zip',
  'application/x-rar-compressed',
  'application/x-zip-compressed',
]
const ALLOWED_FILE_TYPE_SET = new Set(ALLOWED_FILE_TYPES)

const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20MB

const DOCUMENT_TYPES = [
  'Onboarding Document',
  'Signed Onboarding Document',
  'Offboarding Document',
  'Signed Offboarding Document',
  'Invoice',
  'Other',
] as const

export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.documents')
    const employeeId = params.id
    
    // Verify employee exists
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        office: true,
      },
    })

    if (!employee) {
      return createNotFoundResponse('Employee not found')
    }

    requireOfficeAccess(permissions, employee.officeId)

    const formData = await request.formData()
    const files = formData.getAll('files') as File[]
    const documentType = formData.get('documentType') as string

    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No files uploaded' }, { status: 400 })
    }

    if (!documentType || !DOCUMENT_TYPES.includes(documentType as any)) {
      return NextResponse.json(
        { error: 'Invalid document type. Must be one of: ' + DOCUMENT_TYPES.join(', ') },
        { status: 400 }
      )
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
          { error: `File ${file.name} has invalid type. Allowed: PDF, JPG, PNG, ZIP, RAR` },
          { status: 400 }
        )
      }
      
      // Validate file size
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `File ${file.name} exceeds maximum size of 20MB` },
          { status: 400 }
        )
      }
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

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
        { status: 500 }
      )
    }

    // Save files and create document records
    const uploadedDocuments = await Promise.all(files.map(async (file, index) => {
      const timestamp = Date.now()
      const fileExtension = getSafeFileExtension(file.name) || 'bin'
      const sanitizedName = sanitizeFilename(file.name)
      const baseName = sanitizedName.replace(/\.[^.]+$/, '') || 'document'
      const signedSuffix = documentType.startsWith('Signed ') && !/-signed$/i.test(baseName) ? '-signed' : ''
      const displayFileName = `${baseName}${signedSuffix}.${fileExtension}`
      const fileName = `${timestamp}_${index}_${displayFileName}`
      const bytes = await file.arrayBuffer()
      const buffer = Buffer.from(bytes)

      const s3Key = `employee-documents/${employeeId}/${fileName}`
      await uploadToS3({
        key: s3Key,
        body: buffer,
        contentType: file.type,
      })

      return prisma.employeeDocument.create({
        data: {
          employeeId,
          fileName: displayFileName,
          filePath: s3Key,
          fileSize: file.size,
          mimeType: file.type,
          documentType: documentType,
          uploadedBy: permissions.userId,
        },
      })
    }))

    const user = await prisma.user.findUnique({
      where: { id: permissions.userId },
      select: { name: true, username: true },
    })
    const userName = user?.name || user?.username || 'Unknown User'

    await createNotificationsForTrackingUsers(employee.id, {
      type: 'EMPLOYEE_DOCUMENT_ADDED',
      title: `Document Added for ${employee.name}`,
      message: `${uploadedDocuments.length} document${uploadedDocuments.length === 1 ? '' : 's'} added for ${employee.name} by ${userName}`,
      entity: 'Employee',
      entityId: employee.id,
      actorUserId: permissions.userId,
      actorName: userName,
      metadata: {
        employeeId: employee.id,
        officeId: employee.officeId,
        documentCount: uploadedDocuments.length,
        documentType,
      },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'CREATE',
      entity: 'EmployeeDocument',
      entityId: employee.id,
      details: {
        summary: `Uploaded ${uploadedDocuments.length} document${uploadedDocuments.length === 1 ? '' : 's'} for ${employee.name}`,
        employeeName: employee.name,
        officeName: employee.office.name,
        documentType,
        documents: uploadedDocuments.map((document) => ({ id: document.id, fileName: document.fileName, fileSize: document.fileSize })),
      },
    })

    return NextResponse.json({
      message: 'Documents uploaded successfully',
      documents: uploadedDocuments,
    })
  } catch (error: any) {
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 500
    return createErrorResponse(error, status)
  }
}

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.documents')
    const employeeId = params.id

    // Verify employee exists and check permissions
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        office: true,
      },
    })

    if (!employee) {
      return createNotFoundResponse('Employee not found')
    }

    requireOfficeAccess(permissions, employee.officeId)

    const documents = await prisma.employeeDocument.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json({ documents })
  } catch (error: any) {
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 500
    return createErrorResponse(error, status)
  }
}
