import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

type LicenseHistoryType = 'Assigned' | 'Transfered' | 'Recovered'

function parseDetails(details: string | null): Record<string, any> {
  if (!details) return {}
  try {
    return JSON.parse(details)
  } catch {
    return {}
  }
}

function licenseDisplayName(details: Record<string, any>, license?: {
  name: string
  product: { name: string } | null
}) {
  return details.productName || details.licenseName || license?.product?.name || license?.name || 'Unknown license'
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params

  try {
    const permissions = await requirePermissionKey('employees.view')

    const employee = await prisma.employee.findUnique({
      where: { id: params.id },
      select: { id: true, officeId: true },
    })

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    requireOfficeAccess(permissions, employee.officeId)

    const [auditLogs, currentAssignments] = await Promise.all([
      prisma.auditLog.findMany({
        where: {
          OR: [
            { entity: 'License', details: { contains: params.id } },
            { entity: 'Assignment', details: { contains: params.id } },
          ],
        },
        include: {
          user: {
            select: {
              name: true,
              username: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      prisma.licenseAssignment.findMany({
        where: { employeeId: params.id },
        include: {
          license: {
            include: {
              category: true,
              product: true,
            },
          },
        },
        orderBy: { assignedAt: 'desc' },
      }),
    ])

    const licenseIds = Array.from(new Set(
      auditLogs
        .map((log) => parseDetails(log.details).licenseId)
        .filter((value): value is string => typeof value === 'string' && value.length > 0)
    ))

    const licenses = licenseIds.length > 0
      ? await prisma.license.findMany({
          where: { id: { in: licenseIds } },
          include: {
            category: true,
            product: true,
          },
        })
      : []

    const licensesById = new Map(licenses.map((license) => [license.id, license]))
    const rows: Array<{
      id: string
      date: string
      type: LicenseHistoryType
      license: {
        id: string | null
        name: string
        category: string | null
        licenseKey: string | null
      }
      fromTo: string
      ticket: string | null
      notes: string | null
      performedBy: string | null
    }> = []

    auditLogs.forEach((log) => {
      const details = parseDetails(log.details)
      const licenseId = typeof details.licenseId === 'string' ? details.licenseId : null
      if (!licenseId) return

      const license = licensesById.get(licenseId)
      const baseLicense = {
        id: licenseId,
        name: licenseDisplayName(details, license),
        category: details.categoryName || license?.category?.name || null,
        licenseKey: license?.licenseKey || null,
      }

      const performedBy = log.user?.name || log.user?.username || null
      const createdAt = log.createdAt.toISOString()
      const requestTicket = typeof details.requestTicket === 'string' ? details.requestTicket : null
      const notes = typeof details.notes === 'string' ? details.notes : null

      if (log.action === 'ASSIGN' && details.employeeId === params.id) {
        rows.push({
          id: `license-assigned-${log.id}`,
          date: createdAt,
          type: 'Assigned',
          license: baseLicense,
          fromTo: 'In Stock',
          ticket: requestTicket,
          notes,
          performedBy,
        })
      }

      if (log.action === 'TRANSFER') {
        if (details.fromEmployeeId === params.id) {
          rows.push({
            id: `license-transfer-out-${log.id}`,
            date: createdAt,
            type: 'Transfered',
            license: baseLicense,
            fromTo: `To: ${details.toEmployeeName || 'Unknown employee'}`,
            ticket: requestTicket,
            notes,
            performedBy,
          })
        } else if (details.toEmployeeId === params.id) {
          rows.push({
            id: `license-transfer-in-${log.id}`,
            date: createdAt,
            type: 'Transfered',
            license: baseLicense,
            fromTo: `From: ${details.fromEmployeeName || 'Unknown employee'}`,
            ticket: requestTicket,
            notes,
            performedBy,
          })
        }
      }

      if ((log.action === 'RECOVER' || log.action === 'UNASSIGN') && details.employeeId === params.id) {
        rows.push({
          id: `license-recovered-${log.id}`,
          date: createdAt,
          type: 'Recovered',
          license: baseLicense,
          fromTo: 'In Stock',
          ticket: requestTicket,
          notes,
          performedBy,
        })
      }
    })

    const existingAssignmentKeys = rows.reduce((keys, row) => {
      if (row.type === 'Assigned' && row.license.id) {
        keys.add(row.license.id)
      }

      return keys
    }, new Set<string>())

    currentAssignments.forEach((assignment) => {
      if (existingAssignmentKeys.has(assignment.licenseId)) {
        return
      }

      rows.push({
        id: `license-current-${assignment.id}`,
        date: assignment.assignedAt.toISOString(),
        type: 'Assigned',
        license: {
          id: assignment.licenseId,
          name: assignment.license.product?.name || assignment.license.name,
          category: assignment.license.category.name,
          licenseKey: assignment.license.licenseKey,
        },
        fromTo: 'In Stock',
        ticket: assignment.requestTicket,
        notes: assignment.notes,
        performedBy: null,
      })
    })

    rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

    return NextResponse.json(rows)
  } catch (error) {
    console.error('Failed to fetch employee license history:', error)
    const status = error instanceof Error && error.message === 'Unauthorized'
      ? 401
      : error instanceof Error && error.message.startsWith('Forbidden')
        ? 403
        : 500
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch employee license history' },
      { status },
    )
  }
}
