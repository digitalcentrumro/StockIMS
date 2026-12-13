import { NextRequest, NextResponse } from 'next/server'
import { requirePermissionKey } from '@/lib/permissions'
import { prisma } from '@/lib/prisma'

function isFailedLoginAction(action: string, details: any): boolean {
  return action === 'LOGIN_FAILED' || (action === 'LOGIN' && details?.success === false)
}

function isLegacyIntegrationConfigDetails(entity: string, details: any): boolean {
  return entity === 'Equipment' && Array.isArray(details?.configKeys) && typeof details?.name === 'string'
}

export async function GET(req: NextRequest) {
  try {
    await requirePermissionKey('audit.view')
    const searchParams = req.nextUrl.searchParams
    const userId = searchParams.get('userId')
    const limit = parseInt(searchParams.get('limit') || '10')
    const offset = parseInt(searchParams.get('offset') || '0')

    if (!userId) {
      return NextResponse.json({ error: 'UserId required' }, { status: 400 })
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where: { userId },
        include: {
          user: {
            select: {
              name: true,
              username: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.auditLog.count({
        where: { userId },
      }),
    ])

    // Enrich logs with related data
    const enrichedLogs = await Promise.all(
      logs.map(async (log) => {
        const enriched: any = {
          ...log,
          enrichedDetails: null,
        }

        try {
          const details = log.details ? JSON.parse(log.details) : {}

          if (log.entity === 'User' && isFailedLoginAction(log.action, details)) {
            enriched.action = 'LOGIN_FAILED'
            enriched.enrichedDetails = details
            enriched.humanReadableDetails = `Failed login for ${details.username || 'unknown user'}${details.reason ? `: ${details.reason}` : ''}`
          } else if (log.entity === 'User' && log.action === 'LOGIN') {
            enriched.enrichedDetails = details
            enriched.humanReadableDetails = 'Logged in'
          } else if (log.entity === 'User' && log.action === 'LOGOUT') {
            enriched.enrichedDetails = details
            enriched.humanReadableDetails = 'Logged out'
          } else if (log.entity === 'User' && log.action === 'DELETE') {
            const deletedName = details.targetUserName || details.userName || details.name || 'Unknown user'
            enriched.enrichedDetails = { ...details, deletedUserName: deletedName }
            enriched.humanReadableDetails = `Deleted user account: ${deletedName}${details.targetUsername ? ` (@${details.targetUsername})` : ''}`
          }

          if ((log.entity === 'EquipmentQr' || (log.entity === 'Equipment' && details.qrMode)) && log.action === 'CREATE') {
            enriched.enrichedDetails = details
            enriched.humanReadableDetails = details.qrMode === 'group'
              ? `Created shared equipment QR${details.groupName ? `: ${details.groupName}` : ''}`
              : `Created individual equipment QR code${Array.isArray(details.equipmentIds) && details.equipmentIds.length > 1 ? `s for ${details.equipmentIds.length} items` : ''}`
          }

          if (isLegacyIntegrationConfigDetails(log.entity, details)) {
            enriched.entity = 'Integration'
            enriched.enrichedDetails = {
              ...details,
              integrationName: details.name,
            }
            const statusText = details.enabled === true ? 'Enabled' : details.enabled === false ? 'Disabled' : 'Updated'
            enriched.humanReadableDetails = `${statusText} ${details.name} integration`
          }

          // Equipment actions - get office name
          if (log.entity === 'Equipment' && details.officeId && !isLegacyIntegrationConfigDetails(log.entity, details)) {
            const office = await prisma.office.findUnique({
              where: { id: details.officeId },
              select: { name: true },
            })
            enriched.enrichedDetails = { ...details, officeName: office?.name }
          }

          // Assignment actions - get employee and office names
          if (log.entity === 'Assignment' && log.action === 'ASSIGN') {
            if (details.employeeId) {
              const employee = await prisma.employee.findUnique({
                where: { id: details.employeeId },
                select: { name: true, office: { select: { name: true } } },
              })
              enriched.enrichedDetails = {
                ...details,
                employeeName: employee?.name,
                officeName: employee?.office?.name,
              }
            }
          }

          // Transfer actions - get from/to employee and office names
          if (log.entity === 'Transfer') {
            const fromEmployee = details.fromEmployeeId
              ? await prisma.employee.findUnique({
                  where: { id: details.fromEmployeeId },
                  select: { name: true, office: { select: { name: true } } },
                })
              : null
            const toEmployee = details.toEmployeeId
              ? await prisma.employee.findUnique({
                  where: { id: details.toEmployeeId },
                  select: { name: true, office: { select: { name: true } } },
                })
              : null
            enriched.enrichedDetails = {
              ...details,
              fromEmployeeName: fromEmployee?.name,
              fromOfficeName: fromEmployee?.office?.name,
              toEmployeeName: toEmployee?.name,
              toOfficeName: toEmployee?.office?.name,
            }
          }

          // Recovery actions - get employee, office, and destination
          if (log.action === 'RECOVER' && log.entity === 'Equipment') {
            const fromEmployee = details.fromEmployeeId
              ? await prisma.employee.findUnique({
                  where: { id: details.fromEmployeeId },
                  select: { name: true, office: { select: { name: true } } },
                })
              : null
            
            let destinationName = null
            if (details.recoveryType === 'office' && details.toOfficeId) {
              const destOffice = await prisma.office.findUnique({
                where: { id: details.toOfficeId },
                select: { name: true },
              })
              destinationName = destOffice?.name
            } else if (details.recoveryType === 'employee' && details.toEmployeeId) {
              const destEmployee = await prisma.employee.findUnique({
                where: { id: details.toEmployeeId },
                select: { name: true },
              })
              destinationName = destEmployee?.name
            }
            
            enriched.enrichedDetails = {
              ...details,
              employeeName: fromEmployee?.name,
              officeName: fromEmployee?.office?.name,
              destinationName: destinationName,
            }
          }

          // Employee actions - get employee name
          if (log.entity === 'Employee' && log.entityId) {
            const employee = await prisma.employee.findUnique({
              where: { id: log.entityId },
              select: { name: true, office: { select: { name: true } } },
            })
            enriched.enrichedDetails = {
              ...details,
              employeeName: employee?.name || details.employeeName,
              officeName: employee?.office?.name || details.officeName,
            }
          }

          // EmployeeNote actions
          if (log.entity === 'EmployeeNote') {
            const note = log.entityId
              ? await prisma.employeeNote.findUnique({
                  where: { id: log.entityId },
                  include: {
                    employee: { select: { id: true, name: true } },
                    user: { select: { id: true, name: true, username: true } },
                  },
                })
              : null

            const employee = details.employeeId
              ? await prisma.employee.findUnique({
                  where: { id: details.employeeId },
                  select: { id: true, name: true },
                })
              : null

            enriched.enrichedDetails = {
              ...details,
              employeeId: note?.employeeId || details.employeeId,
              employeeName: note?.employee?.name || employee?.name || details.employeeName,
              notePreview: note?.note ? note.note.substring(0, 100) : details.note ? (typeof details.note === 'string' ? details.note.substring(0, 100) : String(details.note).substring(0, 100)) : null,
              userName: note?.user?.name || note?.user?.username || details.userName,
            }

            const employeeName = note?.employee?.name || employee?.name || details.employeeName || 'Unknown Employee'
            const notePreview = note?.note ? note.note.substring(0, 50) : details.note ? (typeof details.note === 'string' ? details.note.substring(0, 50) : String(details.note).substring(0, 50)) : ''

            if (log.action === 'CREATE') {
              enriched.humanReadableDetails = `Added note for ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
            } else if (log.action === 'UPDATE') {
              enriched.humanReadableDetails = `Updated note for ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
            } else if (log.action === 'DELETE') {
              enriched.humanReadableDetails = `Deleted note for ${employeeName}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
            }
          }
        } catch (error) {
          // If parsing fails, just use original details
          enriched.enrichedDetails = log.details ? JSON.parse(log.details) : null
        }

        return enriched
      })
    )

    // Return enriched logs without masking (internal use)
    return NextResponse.json({ logs: enrichedLogs, total })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch enriched audit logs' },
      { status: 403 }
    )
  }
}
