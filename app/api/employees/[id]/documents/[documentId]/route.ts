import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { createErrorResponse, createNotFoundResponse } from '@/lib/error-handler'
import { deleteFromS3, downloadFromS3, isS3Configured } from '@/lib/s3'
import { createAuditLog } from '@/lib/audit'

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string; documentId: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.documents')
    const { id: employeeId, documentId } = params

    const document = await prisma.employeeDocument.findUnique({
      where: { id: documentId },
      include: {
        employee: {
          include: {
            office: true,
          },
        },
      },
    })

    if (!document) {
      return createNotFoundResponse('Document not found')
    }

    if (document.employeeId !== employeeId) {
      return createErrorResponse('Document does not belong to this employee', 400)
    }

    requireOfficeAccess(permissions, document.employee.officeId)

    if (!isS3Configured()) {
      return createErrorResponse('S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.', 500)
    }

    // Check if this is a view request (for inline display)
    const searchParams = request.nextUrl.searchParams
    const isView = searchParams.get('view') === 'true'
    const encodedFileName = encodeURIComponent(document.fileName)
    const object = await downloadFromS3(document.filePath)

    return new NextResponse(new Uint8Array(object.body), {
      headers: {
        'Content-Type': document.mimeType || object.contentType || 'application/octet-stream',
        'Content-Length': String(object.contentLength),
        'Content-Disposition': `${isView ? 'inline' : 'attachment'}; filename*=UTF-8''${encodedFileName}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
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

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string; documentId: string }> }
) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('employees.documents')
    const { id: employeeId, documentId } = params

    const document = await prisma.employeeDocument.findUnique({
      where: { id: documentId },
      include: {
        employee: {
          include: {
            office: true,
          },
        },
      },
    })

    if (!document) {
      return createNotFoundResponse('Document not found')
    }

    if (document.employeeId !== employeeId) {
      return createErrorResponse('Document does not belong to this employee', 400)
    }

    requireOfficeAccess(permissions, document.employee.officeId)

    if (!isS3Configured()) {
      return createErrorResponse('S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.', 500)
    }

    try {
      await deleteFromS3(document.filePath)
    } catch (error) {
      console.error('Failed to delete file:', error)
      // Continue with database deletion even if file deletion fails
    }

    // Delete document record
    await prisma.employeeDocument.delete({
      where: { id: documentId },
    })
    await createAuditLog({
      userId: permissions.userId,
      action: 'DELETE',
      entity: 'EmployeeDocument',
      entityId: documentId,
      details: {
        summary: `Deleted ${document.fileName} from ${document.employee.name}`,
        employeeId,
        employeeName: document.employee.name,
        officeName: document.employee.office.name,
        fileName: document.fileName,
        documentType: document.documentType,
        fileSize: document.fileSize,
      },
    })

    return NextResponse.json({ message: 'Document deleted successfully' })
  } catch (error: any) {
    const status = error?.message === 'Unauthorized'
      ? 401
      : error?.message?.startsWith('Forbidden')
        ? 403
        : 500
    return createErrorResponse(error, status)
  }
}
