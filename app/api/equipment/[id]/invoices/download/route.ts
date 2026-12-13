import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { getS3ObjectBuffer, isS3Configured } from '@/lib/s3'
import JSZip from 'jszip'

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('equipment.view')

    const equipmentId = params.id

    // Get equipment details with assignment info
    const equipment = await prisma.equipment.findUnique({
      where: { id: equipmentId },
      include: {
        equipmentType: true,
        assignments: {
          include: {
            employee: true
          },
          orderBy: {
            assignedDate: 'desc'
          },
          take: 1
        }
      },
    })

    if (!equipment) {
      return NextResponse.json({ error: 'Equipment not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, equipment.officeId)

    // Get all invoices for this equipment
    const invoices = await prisma.equipmentInvoice.findMany({
      where: { equipmentId },
      orderBy: { createdAt: 'asc' },
    })

    if (invoices.length === 0) {
      return NextResponse.json({ error: 'No invoices found' }, { status: 404 })
    }

    if (!isS3Configured()) {
      return NextResponse.json(
        { error: 'S3-compatible storage is not configured. Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.' },
        { status: 500 }
      )
    }

    const zip = new JSZip()

    const invoiceFiles = await Promise.all(
      invoices.map(async (invoice) => {
        try {
          const fileBuffer = await getS3ObjectBuffer(invoice.filePath)
          return { invoice, fileBuffer }
        } catch (fileError) {
          console.warn(`Failed to add invoice ${invoice.id} to zip:`, fileError)
          return null
        }
      })
    )

    for (const item of invoiceFiles) {
      if (item) {
        zip.file(item.invoice.fileName, item.fileBuffer)
      }
    }

    // Generate zip file
    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' })

    // Create filename: employeename_invoices_todaydate.zip (or equipment name if not assigned)
    const today = new Date().toISOString().split('T')[0].replace(/-/g, '')
    const employeeName = equipment.assignments[0]?.employee?.name || equipment.equipmentType.name
    const sanitizedName = employeeName.replace(/[^a-zA-Z0-9]/g, '_')
    const zipFileName = `${sanitizedName}_invoices_${today}.zip`

    return new NextResponse(zipBuffer as any, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipFileName}"`,
        'Content-Length': zipBuffer.length.toString(),
      },
    })
  } catch (error: any) {
    console.error('Error downloading invoices:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to download invoices' },
      { status: 500 }
    )
  }
}
