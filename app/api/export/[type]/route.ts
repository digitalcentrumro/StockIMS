import { NextRequest, NextResponse } from 'next/server'
import { requireOfficeAccess, requirePermissionKey } from '@/lib/permissions'
import {
  generateEntireExport,
  generateActiveEmployeesExport,
  generateInactiveEmployeesExport,
  generateOfficeExport,
  generateAllOfficesExport,
  generateInventoryChangesExport,
  generateRecoveriesExport,
  generateTransfersExport,
  generateAssignmentsExport,
  generateCustomExport,
  generateSelectedOfficesExport,
  generateEquipmentInventoryPerOffice,
  generateEquipmentInventoryAllOffices,
  generateNetworkEquipmentPerOffice,
  generateNetworkEquipmentAllOffices,
  generateLicensesExport,
  generateReportsDataExport,
  generateAuditLogExport,
  generateCustomExportAllOffices,
  applyWorkbookBranding,
} from '@/lib/excel'
import { format } from 'date-fns'
import { createRouteErrorResponse } from '@/lib/error-handler'

const fullOfficeAccessExportTypes = new Set([
  'custom-all',
  'active-employees',
  'inactive-employees',
  'equipment-all',
  'network-all',
  'licenses',
  'reports',
  'audit-log',
  'all-offices',
  'entire',
  'inventory-changes',
  'recoveries',
  'transfers',
  'assignments',
])

export async function GET(req: NextRequest, props: { params: Promise<{ type: string }> }) {
  const params = await props.params;
  try {
    const permissions = await requirePermissionKey('export.run')
    const userId = permissions.userId
    
    const { type } = params
    const searchParams = req.nextUrl.searchParams
    const officeId = searchParams.get('officeId')
    const dateRange = {
      startDate: searchParams.get('startDate') || undefined,
      endDate: searchParams.get('endDate') || undefined,
    }

    let workbook
    let filename

    const dateStr = format(new Date(), 'yyyy-MM-dd')

    if (!permissions.hasFullAccess && fullOfficeAccessExportTypes.has(type)) {
      return NextResponse.json(
        { error: 'Forbidden: this export requires access to all offices' },
        { status: 403 },
      )
    }

    switch (type) {
      case 'custom-office':
        const customOfficeIds = searchParams.getAll('officeIds')
        if (officeId && !customOfficeIds.includes(officeId)) customOfficeIds.push(officeId)
        if (customOfficeIds.length === 0) {
          return NextResponse.json(
            { error: 'At least one office must be selected' },
            { status: 400 }
          )
        }
        customOfficeIds.forEach((selectedOfficeId) => requireOfficeAccess(permissions, selectedOfficeId))
        const customOfficeOptions = {
          officeIds: customOfficeIds,
          activeEmployees: searchParams.get('activeEmployees') === 'true',
          inactiveEmployees: searchParams.get('inactiveEmployees') === 'true',
          equipment: searchParams.get('equipment') === 'true',
          network: searchParams.get('network') === 'true',
          licenses: searchParams.get('licenses') === 'true',
          accessories: searchParams.get('accessories') === 'true',
          consumables: searchParams.get('consumables') === 'true',
          components: searchParams.get('components') === 'true',
          history: searchParams.get('history') === 'true',
          ...dateRange,
        }
        if (!Object.entries(customOfficeOptions).some(([key, value]) => !['officeIds', 'startDate', 'endDate'].includes(key) && value === true)) {
          return NextResponse.json(
            { error: 'At least one data type must be selected' },
            { status: 400 },
          )
        }
        workbook = await generateCustomExportAllOffices(customOfficeOptions, userId)
        filename = `custom-export-selected-offices-${dateStr}.xlsx`
        break

      case 'custom-all':
        const customAllOptions = {
          activeEmployees: searchParams.get('activeEmployees') === 'true',
          inactiveEmployees: searchParams.get('inactiveEmployees') === 'true',
          equipment: searchParams.get('equipment') === 'true',
          network: searchParams.get('network') === 'true',
          licenses: searchParams.get('licenses') === 'true',
          accessories: searchParams.get('accessories') === 'true',
          consumables: searchParams.get('consumables') === 'true',
          components: searchParams.get('components') === 'true',
          history: searchParams.get('history') === 'true',
          ...dateRange,
        }
        if (!Object.entries(customAllOptions).some(([key, value]) => key !== 'startDate' && key !== 'endDate' && value === true)) {
          return NextResponse.json(
            { error: 'At least one data type must be selected' },
            { status: 400 },
          )
        }
        workbook = await generateCustomExportAllOffices(customAllOptions, userId)
        filename = `custom-export-all-offices-${dateStr}.xlsx`
        break

      case 'active-employees':
        workbook = await generateActiveEmployeesExport(userId)
        filename = `active-employees-${dateStr}.xlsx`
        break

      case 'inactive-employees':
        workbook = await generateInactiveEmployeesExport(userId)
        filename = `inactive-employees-${dateStr}.xlsx`
        break

      case 'equipment-office':
        if (!officeId) {
          return NextResponse.json(
            { error: 'Office ID is required' },
            { status: 400 }
          )
        }
        requireOfficeAccess(permissions, officeId)
        workbook = await generateEquipmentInventoryPerOffice(officeId, userId)
        filename = `equipment-inventory-office-${dateStr}.xlsx`
        break

      case 'equipment-all':
        workbook = await generateEquipmentInventoryAllOffices(userId)
        filename = `equipment-inventory-all-${dateStr}.xlsx`
        break

      case 'network-office':
        if (!officeId) {
          return NextResponse.json(
            { error: 'Office ID is required' },
            { status: 400 }
          )
        }
        requireOfficeAccess(permissions, officeId)
        workbook = await generateNetworkEquipmentPerOffice(officeId, userId)
        filename = `network-equipment-office-${dateStr}.xlsx`
        break

      case 'network-all':
        workbook = await generateNetworkEquipmentAllOffices(userId)
        filename = `network-equipment-all-${dateStr}.xlsx`
        break

      case 'licenses':
        const licenseFilters = {
          categoryId: searchParams.get('categoryId') || undefined,
          status: searchParams.get('status') || undefined,
          assignedEmployeeId: searchParams.get('assignedEmployeeId') || undefined,
          assignmentStatus: searchParams.get('assignmentStatus') || undefined,
          ...dateRange,
        }
        workbook = await generateLicensesExport(licenseFilters, userId)
        filename = `licenses-inventory-${dateStr}.xlsx`
        break

      case 'reports':
        const selectedReports = {
          assignments: searchParams.get('assignments') === 'true',
          inventoryChanges: searchParams.get('inventoryChanges') === 'true',
          transfers: searchParams.get('transfers') === 'true',
          recoveries: searchParams.get('recoveries') === 'true',
          onboards: searchParams.get('onboards') === 'true',
          offboards: searchParams.get('offboards') === 'true',
        }
        workbook = await generateReportsDataExport(selectedReports, dateRange, userId)
        filename = `reports-data-${dateStr}.xlsx`
        break

      case 'audit-log':
        workbook = await generateAuditLogExport(userId, {
          ...dateRange,
          action: searchParams.get('action') || undefined,
          entity: searchParams.get('entity') || undefined,
          actorOrTarget: searchParams.get('actorOrTarget') || undefined,
        })
        filename = `audit-log-${dateStr}.xlsx`
        break

      case 'selected-offices':
        const selectedOfficeIds = searchParams.getAll('officeIds')
        const includeEquipmentHistory = searchParams.get('includeEquipmentHistory') === 'true'
        const includeTransferHistory = searchParams.get('includeTransferHistory') === 'true'
        const includeAssignmentsHistory = searchParams.get('includeAssignmentsHistory') === 'true'
        const includeRecoveriesHistory = searchParams.get('includeRecoveriesHistory') === 'true'

        if (selectedOfficeIds.length === 0) {
          return NextResponse.json(
            { error: 'At least one office must be selected' },
            { status: 400 }
          )
        }
        selectedOfficeIds.forEach((selectedOfficeId) => requireOfficeAccess(permissions, selectedOfficeId))
        if (!permissions.hasFullAccess && (
          includeEquipmentHistory
          || includeTransferHistory
          || includeAssignmentsHistory
          || includeRecoveriesHistory
        )) {
          return NextResponse.json(
            { error: 'Forbidden: selected-office history exports require access to all offices' },
            { status: 403 },
          )
        }

        workbook = await generateSelectedOfficesExport(
          selectedOfficeIds,
          includeEquipmentHistory,
          includeTransferHistory,
          includeAssignmentsHistory,
          includeRecoveriesHistory,
          userId
        )
        filename = `selected-offices-${dateStr}.xlsx`
        break

      case 'all-offices':
        workbook = await generateAllOfficesExport(userId)
        filename = `all-offices-${dateStr}.xlsx`
        break

      case 'custom':
        const officeIds = searchParams.getAll('officeIds')
        const includeEmployees = searchParams.get('includeEmployees') === 'true'
        const includeEquipment = searchParams.get('includeEquipment') === 'true'
        const includeHistory = searchParams.get('includeHistory') === 'true'

        if (officeIds.length === 0) {
          return NextResponse.json(
            { error: 'At least one office must be selected' },
            { status: 400 }
          )
        }
        officeIds.forEach((selectedOfficeId) => requireOfficeAccess(permissions, selectedOfficeId))

        if (!includeEmployees && !includeEquipment && !includeHistory) {
          return NextResponse.json(
            { error: 'At least one data type must be selected' },
            { status: 400 }
          )
        }

        workbook = await generateCustomExport(
          officeIds,
          includeEmployees,
          includeEquipment,
          includeHistory,
          userId
        )
        filename = `custom-export-${dateStr}.xlsx`
        break

      case 'entire':
        workbook = await generateEntireExport(userId)
        filename = `entire-export-${dateStr}.xlsx`
        break

      case 'office':
        if (!officeId) {
          return NextResponse.json(
            { error: 'Office ID is required' },
            { status: 400 }
          )
        }
        requireOfficeAccess(permissions, officeId)
        workbook = await generateOfficeExport(officeId, userId)
        const { prisma } = await import('@/lib/prisma')
        const office = await prisma.office.findUnique({
          where: { id: officeId },
          select: { name: true },
        })
        const officeName = office?.name.replace(/[^a-z0-9]/gi, '-').toLowerCase() || 'office'
        filename = `office-${officeName}-${dateStr}.xlsx`
        break

      case 'inventory-changes':
        workbook = await generateInventoryChangesExport(userId)
        filename = `inventory-changes-${dateStr}.xlsx`
        break

      case 'recoveries':
        workbook = await generateRecoveriesExport(userId)
        filename = `recoveries-${dateStr}.xlsx`
        break

      case 'transfers':
        workbook = await generateTransfersExport(userId)
        filename = `transfers-${dateStr}.xlsx`
        break

      case 'assignments':
        workbook = await generateAssignmentsExport(userId)
        filename = `assignments-${dateStr}.xlsx`
        break

      default:
        return NextResponse.json(
          { error: 'Invalid export type' },
          { status: 400 }
        )
    }

    await applyWorkbookBranding(
      workbook,
      type === 'reports' ? { sectionTitle: 'Operational History Exports' } : {},
    )

    // Return Excel file
    const buffer = await workbook.xlsx.writeBuffer()

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (error) {
    return createRouteErrorResponse(error, 'Failed to export data')
  }
}
