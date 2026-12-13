import ExcelJS from 'exceljs'
import { prisma } from './prisma'
import { format } from 'date-fns'
import { getTicketUrlTemplate, isIntegrationEnabled } from './integrations'
import { TICKET_SETTINGS_INTEGRATION_NAME } from './ticket-settings'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { BRANDING_INTEGRATION_NAME, DEFAULT_BRANDING_SETTINGS, normalizeBrandingSettings } from './branding'

// Cache for ticket URL template per export session
let ticketUrlTemplateCache: string | null | undefined = undefined

// Initialize ticket settings (call once at start of each export)
async function initJiraConfig() {
  if (ticketUrlTemplateCache === undefined) {
    const enabled = await isIntegrationEnabled(TICKET_SETTINGS_INTEGRATION_NAME)
    ticketUrlTemplateCache = enabled ? await getTicketUrlTemplate() : null
  }
  return ticketUrlTemplateCache
}

// Reset cache (call at end of export)
function resetJiraConfig() {
  ticketUrlTemplateCache = undefined
}

// Helper function to create ticket hyperlink
function createJiraLink(ticket: string | null | undefined): string | ExcelJS.CellHyperlinkValue {
  if (!ticket) return ''
  
  if (ticketUrlTemplateCache === null || ticketUrlTemplateCache === undefined) {
    return 'Not Enabled'
  }
  
  const ticketUpper = ticket.toUpperCase().trim()
  const url = `${ticketUrlTemplateCache}${ticketUpper}`
  return {
    text: ticketUpper,
    hyperlink: url,
  }
}

// Helper function to format date
function formatDate(date: Date | null | undefined): string {
  if (!date) return ''
  return format(date, 'MMM dd, yyyy HH:mm')
}

// Helper function to format date only
function formatDateOnly(date: Date | null | undefined): string {
  if (!date) return ''
  return format(date, 'MMM dd, yyyy')
}

// Helper function to get equipment specs
function getEquipmentSpecs(eq: any): { cpu: string; ram: string; storage: string; gpu: string } {
  return {
    cpu: eq.cpu || eq.customCpu || '',
    ram: eq.ram || eq.customRam || '',
    storage: eq.storage || eq.customStorage || '',
    gpu: eq.customGpu || '',
  }
}

// Helper function to get status label
function getStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    IN_STOCK: 'In Stock',
    ASSIGNED: 'Assigned',
    TRANSFERRED: 'Transferred',
    RETIRED: 'Retired',
  }
  return labels[status] || status
}

// Helper function to calculate days between dates
function calculateDays(start: Date | null | undefined, end: Date | null | undefined): number {
  if (!start) return 0
  const endDate = end || new Date()
  const diffTime = Math.abs(endDate.getTime() - start.getTime())
  return Math.floor(diffTime / (1000 * 60 * 60 * 24))
}

function getAuditActorName(log: {
  actorType?: string
  user?: { name: string | null; username: string } | null
}): string {
  if (log.actorType === 'SYSTEM' || !log.user) return 'System'
  return log.user.name || log.user.username
}

type ExportDateRange = {
  startDate?: string
  endDate?: string
}

function buildDateRangeWhere(field: string, range?: ExportDateRange): Record<string, any> {
  if (!range?.startDate && !range?.endDate) return {}

  const dateRange: Record<string, Date> = {}
  if (range.startDate) {
    const start = new Date(range.startDate)
    if (!Number.isNaN(start.getTime())) {
      start.setHours(0, 0, 0, 0)
      dateRange.gte = start
    }
  }
  if (range.endDate) {
    const end = new Date(range.endDate)
    if (!Number.isNaN(end.getTime())) {
      end.setHours(23, 59, 59, 999)
      dateRange.lte = end
    }
  }

  return Object.keys(dateRange).length ? { [field]: dateRange } : {}
}

function entityIdsFor(records: Array<{ entityId: string | null }>) {
  const ids = new Set<string>()
  for (const record of records) {
    if (record.entityId) {
      ids.add(record.entityId)
    }
  }
  return Array.from(ids)
}

function recoveryLookupIdsFor(detailsValues: Iterable<any>) {
  const employeeIds = new Set<string>()
  const officeIds = new Set<string>()

  for (const details of detailsValues) {
    if (details.fromEmployeeId) {
      employeeIds.add(details.fromEmployeeId)
    }
    if (details.recoveryType === 'employee' && details.toEmployeeId) {
      employeeIds.add(details.toEmployeeId)
    }
    if (details.recoveryType === 'office' && details.toOfficeId) {
      officeIds.add(details.toOfficeId)
    }
  }

  return {
    employeeIds: Array.from(employeeIds),
    officeIds: Array.from(officeIds),
  }
}

// Helper function to get assigned by user from audit log
async function getAssignedBy(assignmentId: string): Promise<string> {
  try {
    const log = await prisma.auditLog.findFirst({
      where: {
        entity: 'Assignment',
        action: 'ASSIGN',
        entityId: assignmentId,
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
    })
    return log?.user?.name || log?.user?.username || ''
  } catch {
    return ''
  }
}

// Helper function to add metadata sheet (should be called first to appear first)
async function addMetadataSheet(workbook: ExcelJS.Workbook, exportType: string, userId?: string) {
  const sheet = workbook.addWorksheet('Metadata')
  
  sheet.addRow(['StockIMS Inventory Management System - Export Metadata'])
  sheet.getRow(1).font = { bold: true, size: 14 }
  sheet.addRow([])
  
  sheet.addRow(['Export Type', exportType])
  sheet.addRow(['Export Date', formatDate(new Date())])
  sheet.addRow(['Export Date (ISO)', new Date().toISOString()])
  
  if (userId) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          name: true,
          username: true,
          role: true,
        },
      })
      if (user) {
        sheet.addRow(['Exported By', user.name || user.username])
        sheet.addRow(['Exporter Role', user.role])
      }
    } catch {
      // Ignore
    }
  }
  
  sheet.addRow([])
  sheet.addRow(['Data Dictionary'])
  sheet.getRow(sheet.rowCount).font = { bold: true }
  sheet.addRow(['Column', 'Description'])
  sheet.addRow(['Tenure (Days)', 'Number of days from start date to end date (or current date if active)'])
  sheet.addRow(['Equipment Age (Days)', 'Number of days since equipment was created'])
  sheet.addRow(['Assignment Age (Days)', 'Number of days since equipment was assigned'])
  sheet.addRow(['PUR-XXXX', 'Purchase ticket reference (clickable JIRA link)'])
  sheet.addRow(['REQ-XXXX', 'Request ticket reference (clickable JIRA link)'])
  sheet.addRow(['Status', 'Equipment status: In Stock, Assigned, Transferred, or Retired'])
  
  sheet.addRow([])
  sheet.addRow(['Notes'])
  sheet.getRow(sheet.rowCount).font = { bold: true }
  sheet.addRow(['• All dates are in MMM dd, yyyy format unless specified'])
  sheet.addRow(['• Ticket references are clickable hyperlinks'])
  sheet.addRow(['• Equipment Age is calculated from creation date to current date'])
  sheet.addRow(['• Assignment Age is calculated from assignment date to current date'])
  sheet.addRow(['• All timestamps are in server local time'])
  
  autoSizeColumns(sheet)
}

// Color coding system - Professional monochrome palette
const COLOR_CODES = {
  // Equipment Type Categories - Grayscale shades
  equipmentType: {
    'Accessory': 'FFF5F5F5', // Very Light Gray
    'Monitor': 'FFE5E5E5', // Light Gray
    'Phone': 'FFD4D4D4', // Medium Light Gray
    'Laptop': 'FFA3A3A3', // Medium Gray
    'Workstation': 'FF737373', // Medium Dark Gray
    'Mouse & Keyboard': 'FFE5E5E5', // Light Gray
    'Headphones': 'FFD4D4D4', // Medium Light Gray
  },
  // Offices - Grayscale shades
  offices: {
    'Romania': 'FFF5F5F5',
    'Malta': 'FFE5E5E5',
    'Gibraltar': 'FFD4D4D4',
    'Poland': 'FFA3A3A3',
    'Columbia Live': 'FF737373',
    'Serbia': 'FF404040',
  },
  // Status - Grayscale shades
  status: {
    'Active': 'FF525252', // Medium Dark Gray
    'Inactive': 'FFD4D4D4', // Light Gray
    'Assigned': 'FF737373', // Medium Gray
    'In Stock': 'FFE5E5E5', // Light Gray
    'Transferred': 'FFA3A3A3', // Medium Gray
    'Recovered': 'FF404040', // Dark Gray
  },
  // Actions - Grayscale shades (keep red for Deleted)
  actions: {
    'Created': 'FF525252', // Medium Dark Gray
    'Deleted': 'FFFFCDD2', // Light red (keep for destructive action)
    'Updated': 'FF737373', // Medium Gray
    'Assigned': 'FF525252', // Medium Dark Gray
    'Transferred': 'FFA3A3A3', // Medium Gray
    'Recovered': 'FF404040', // Dark Gray
  },
}

// Helper to get equipment type color
function getEquipmentTypeColor(category: string): string {
  return COLOR_CODES.equipmentType[category as keyof typeof COLOR_CODES.equipmentType] || 'FFFFFFFF'
}

// Helper to get office color
function getOfficeColor(officeName: string): string {
  return COLOR_CODES.offices[officeName as keyof typeof COLOR_CODES.offices] || 'FFFFFFFF'
}

// Helper to get status color
function getStatusColor(status: string): string {
  const normalizedStatus = status.replace(/\s+/g, '')
  return COLOR_CODES.status[normalizedStatus as keyof typeof COLOR_CODES.status] || COLOR_CODES.status[status as keyof typeof COLOR_CODES.status] || 'FFFFFFFF'
}

// Helper to get action color
function getActionColor(action: string): string {
  return COLOR_CODES.actions[action as keyof typeof COLOR_CODES.actions] || 'FFFFFFFF'
}

// Helper to get user color (based on hash of name for consistency) - Grayscale palette
function getUserColor(userName: string): string {
  const colors = ['FFF5F5F5', 'FFE5E5E5', 'FFD4D4D4', 'FFA3A3A3', 'FF737373', 'FF404040', 'FF525252', 'FF171717']
  let hash = 0
  for (let i = 0; i < userName.length; i++) {
    hash = userName.charCodeAt(i) + ((hash << 5) - hash)
  }
  return colors[Math.abs(hash) % colors.length]
}

// Set header row style - only fill used columns
function setHeaderStyle(sheet: ExcelJS.Worksheet, row: number, usedColumns?: number) {
  const headerRow = sheet.getRow(row)
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' }
  
  // Only fill used columns, leave rest empty
  const columnsToFill = usedColumns || headerRow.cellCount
  for (let col = 1; col <= columnsToFill; col++) {
    const cell = headerRow.getCell(col)
    if (cell.value !== null && cell.value !== undefined && cell.value !== '') {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      }
      cell.font = { bold: true, color: { argb: 'FF374151' } }
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } } }
    }
  }
}

async function resolveExcelBranding() {
  const integration = await prisma.integration.findUnique({
    where: { name: BRANDING_INTEGRATION_NAME },
    select: { config: true },
  })
  let settings = DEFAULT_BRANDING_SETTINGS
  if (integration?.config) {
    try {
      settings = normalizeBrandingSettings(JSON.parse(integration.config))
    } catch {
      settings = DEFAULT_BRANDING_SETTINGS
    }
  }

  const dataImage = settings.logoUrl.match(/^data:image\/([a-z0-9.+-]+);base64,(.+)$/i)
  if (dataImage) {
    const sourceBuffer = Buffer.from(dataImage[2], 'base64')
    const format = dataImage[1].toLowerCase()
    if (format === 'png' || format === 'jpeg' || format === 'jpg') {
      return {
        workspaceName: settings.workspaceName || 'StockIMS',
        logo: sourceBuffer,
        extension: format === 'png' ? 'png' as const : 'jpeg' as const,
      }
    }
    return {
      workspaceName: settings.workspaceName || 'StockIMS',
      logo: await sharp(sourceBuffer).png().toBuffer(),
      extension: 'png' as const,
    }
  }

  return {
    workspaceName: settings.workspaceName || 'StockIMS',
    logo: await readFile(path.join(process.cwd(), 'public', 'brand', 'stockims-mark-black.png')),
    extension: 'png' as const,
  }
}

function columnLettersToNumber(letters: string) {
  return letters.split('').reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0)
}

function columnNumberToLetters(column: number) {
  let value = column
  let letters = ''
  while (value > 0) {
    value -= 1
    letters = String.fromCharCode(65 + (value % 26)) + letters
    value = Math.floor(value / 26)
  }
  return letters
}

function shiftCellReferences(reference: string, rowOffset: number, columnOffset: number) {
  return reference.replace(/([A-Z]+)(\d+)/g, (_, column: string, rowNumber: string) => (
    `${columnNumberToLetters(columnLettersToNumber(column) + columnOffset)}${Number(rowNumber) + rowOffset}`
  ))
}

function shiftAutoFilter(autoFilter: ExcelJS.Worksheet['autoFilter'], rowOffset: number, columnOffset: number) {
  if (!autoFilter) return autoFilter
  const shiftReference = (reference: string) => shiftCellReferences(reference, rowOffset, columnOffset)
  if (typeof autoFilter === 'string') {
    return shiftReference(autoFilter)
  }
  const shiftPoint = (point: string | { row: number; column: number }) => (
    typeof point === 'string'
      ? shiftReference(point)
      : { ...point, row: point.row + rowOffset, column: point.column + columnOffset }
  )
  return {
    from: shiftPoint(autoFilter.from),
    to: shiftPoint(autoFilter.to),
  }
}

export async function applyWorkbookBranding(
  workbook: ExcelJS.Workbook,
  options: { sectionTitle?: string } = {},
) {
  const branding = await resolveExcelBranding()
  const imageId = workbook.addImage({ buffer: branding.logo as any, extension: branding.extension })
  const exportedAt = format(new Date(), 'MMM dd, yyyy HH:mm')

  workbook.eachSheet((sheet) => {
    const originalAutoFilter = sheet.autoFilter
    const originalViews = sheet.views
    const originalTables = (sheet.getTables() as any[]).map((table) => ({ table, ref: table.table.tableRef }))
    const headerRows = 5
    sheet.spliceColumns(1, 0, [])
    sheet.spliceRows(1, 0, [], [], [], [], [])
    sheet.getColumn(1).width = 3
    sheet.autoFilter = shiftAutoFilter(originalAutoFilter, headerRows, 1)
    originalTables.forEach(({ table, ref }) => {
      table.ref = shiftCellReferences(ref, headerRows, 1)
      table.commit()
    })

    const lastColumn = Math.max(sheet.columnCount, 8)
    sheet.mergeCells(1, 2, 5, 2)
    sheet.mergeCells(2, 3, 2, lastColumn)
    sheet.mergeCells(3, 3, 3, lastColumn)
    sheet.addImage(imageId, {
      tl: { col: 1.3, row: 0.12 },
      ext: { width: 58, height: 58 },
      editAs: 'oneCell',
    })

    const titleCell = sheet.getCell(2, 3)
    titleCell.value = options.sectionTitle || sheet.name
    titleCell.font = { name: 'Arial', size: 18, bold: true, color: { argb: 'FF111827' } }
    titleCell.alignment = { vertical: 'middle' }

    const contextCell = sheet.getCell(3, 3)
    contextCell.value = options.sectionTitle
      ? `${sheet.name}  •  ${branding.workspaceName}  •  Exported ${exportedAt}`
      : `${branding.workspaceName}  •  Exported ${exportedAt}`
    contextCell.font = { name: 'Arial', size: 10, color: { argb: 'FF6B7280' } }
    contextCell.alignment = { vertical: 'middle' }

    for (let row = 1; row <= 5; row += 1) {
      for (let column = 2; column <= lastColumn; column += 1) {
        sheet.getCell(row, column).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF3F4F6' },
        }
      }
    }
    for (let column = 2; column <= lastColumn; column += 1) {
      sheet.getCell(5, column).border = { bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } } }
    }
    sheet.getRow(1).height = 8
    sheet.getRow(2).height = 24
    sheet.getRow(3).height = 18
    sheet.getRow(4).height = 8
    sheet.getRow(5).height = 8
    sheet.views = originalViews.length > 0
      ? originalViews.map((view) => (
        view.state === 'frozen'
          ? { ...view, ySplit: (view.ySplit || 0) + headerRows }
          : view
      ))
      : [{ state: 'frozen', ySplit: headerRows }]
    sheet.pageSetup.printTitlesRow = '1:6'
  })
}

// Auto-size columns
function autoSizeColumns(sheet: ExcelJS.Worksheet, minWidth: number = 15) {
  sheet.columns.forEach((column, index) => {
    let maxLength = minWidth
    // Check header
    const headerCell = sheet.getRow(1).getCell(index + 1)
    if (headerCell.value) {
      const headerLength = String(headerCell.value).length
      maxLength = Math.max(maxLength, headerLength + 2)
    }
    // Check data rows
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1) { // Skip header
        const cell = row.getCell(index + 1)
        if (cell.value !== null && cell.value !== undefined) {
          const cellLength = String(cell.value).length
          maxLength = Math.max(maxLength, cellLength + 2)
        }
      }
    })
    column.width = Math.min(maxLength, 50) // Cap at 50 to avoid extremely wide columns
  })
}


// Export Entire StockIMS IMS Data
export async function generateEntireExport(userId?: string) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  const dateStr = format(new Date(), 'yyyy-MM-dd')

  // Metadata sheet removed per user request

  // Overview Sheet
  const overviewSheet = workbook.addWorksheet('Overview')
  
  const [
    totalEmployees,
    activeEmployees,
    inactiveEmployees,
    totalEquipment,
    assignedEquipment,
    inStockEquipment,
    transferredEquipment,
    totalOffices,
    totalTransfers,
    totalRecoveries,
    totalAssignments,
  ] = await Promise.all([
    prisma.employee.count(),
    prisma.employee.count({ where: { endDate: null } }),
    prisma.employee.count({ where: { endDate: { not: null } } }),
    prisma.equipment.count(),
    prisma.equipment.count({ where: { status: 'ASSIGNED' } }),
    prisma.equipment.count({ where: { status: 'IN_STOCK' } }),
    prisma.equipment.count({ where: { status: 'TRANSFERRED' } }),
    prisma.office.count(),
    prisma.equipmentTransfer.count(),
    prisma.auditLog.count({ where: { action: 'RECOVER', entity: 'Equipment' } }),
    prisma.equipmentAssignment.count(),
  ])

  overviewSheet.addRow(['StockIMS Inventory Management System - Complete Export'])
  overviewSheet.addRow(['Export Date', dateStr])
  overviewSheet.addRow([])
  overviewSheet.addRow(['Statistics'])
  overviewSheet.addRow(['Total Employees', totalEmployees])
  overviewSheet.addRow(['Active Employees', activeEmployees])
  overviewSheet.addRow(['Inactive Employees', inactiveEmployees])
  overviewSheet.addRow(['Total Equipment', totalEquipment])
  overviewSheet.addRow(['Assigned Equipment', assignedEquipment])
  overviewSheet.addRow(['Equipment in Stock', inStockEquipment])
  overviewSheet.addRow(['Transferred Equipment', transferredEquipment])
  overviewSheet.addRow(['Total Offices', totalOffices])
  overviewSheet.addRow(['Total Assignments', totalAssignments])
  overviewSheet.addRow(['Total Transfers', totalTransfers])
  overviewSheet.addRow(['Total Recoveries', totalRecoveries])
  overviewSheet.addRow([])

  // Office stock summary
  overviewSheet.addRow(['Office Stock Summary'])
  const headerRow = overviewSheet.addRow(['Office', 'Total Equipment', 'In Stock', 'Assigned', 'Transferred'])
  setHeaderStyle(overviewSheet, headerRow.number)

  const offices = await prisma.office.findMany({
    include: { equipment: true },
    orderBy: { name: 'asc' },
  })

  for (const office of offices) {
    const inStock = office.equipment.filter(eq => eq.status === 'IN_STOCK').length
    const assigned = office.equipment.filter(eq => eq.status === 'ASSIGNED').length
    const transferred = office.equipment.filter(eq => eq.status === 'TRANSFERRED').length
    overviewSheet.addRow([office.name, office.equipment.length, inStock, assigned, transferred])
  }

  autoSizeColumns(overviewSheet)

  // Generate all other sheets
  // react-doctor-disable-next-line react-doctor/async-parallel -- Worksheet generation mutates a shared workbook and must remain ordered.
  await generateAllOfficesSheet(workbook, offices)
  await generateAllEmployeesSheet(workbook, true) // Active
  await generateAllEmployeesSheet(workbook, false) // Inactive
  await generateAllEquipmentSheet(workbook)
  await generateAssignmentsHistorySheet(workbook)
  await generateTransfersHistorySheet(workbook)
  await generateRecoveriesHistorySheet(workbook)
  await generateInventoryChangesSheet(workbook)
  await generateCompleteAuditLogSheet(workbook)

  return workbook
}

// Helper: Generate Complete Audit Log Sheet
async function generateCompleteAuditLogSheet(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet('Complete Audit Log')

  const logs = await prisma.auditLog.findMany({
    include: {
      user: {
        select: {
          name: true,
          username: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  const headerRow = sheet.addRow([
    'Date & Time',
    'Action',
    'Entity Type',
    'Entity ID',
    'Performed By',
    'Details',
  ])
  setHeaderStyle(sheet, headerRow.number)

  const actionLabels: Record<string, string> = {
    CREATE: 'Created',
    UPDATE: 'Updated',
    DELETE: 'Deleted',
    ASSIGN: 'Assigned',
    UNASSIGN: 'Unassigned',
    TRANSFER: 'Transferred',
    RECOVER: 'Recovered',
    LOGIN: 'Logged In',
    LOGIN_FAILED: 'Login Failed',
    LOGOUT: 'Logged Out',
  }

  for (const log of logs) {
    let details = ''
    let parsedDetails: any = {}
    try {
      if (log.details) {
        parsedDetails = JSON.parse(log.details)
        details = JSON.stringify(parsedDetails, null, 2)
      }
    } catch {
      details = log.details || ''
    }
    const displayAction = log.action === 'LOGIN' && parsedDetails?.success === false ? 'LOGIN_FAILED' : log.action

    sheet.addRow([
      formatDate(log.createdAt),
      actionLabels[displayAction] || displayAction,
      log.entity,
      log.entityId || '',
      getAuditActorName(log),
      details,
    ])
  }

  autoSizeColumns(sheet)
}

// Export Custom Data
export async function generateCustomExport(
  officeIds: string[],
  includeEmployees: boolean,
  includeEquipment: boolean,
  includeHistory: boolean,
  userId?: string
) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  // Add metadata sheet first
  const officeNames = await Promise.all(
    officeIds.map(id => 
      prisma.office.findUnique({ where: { id }, select: { name: true } })
        .then(office => office?.name || 'Unknown')
    )
  )
  const customDescription = `Custom Export: ${officeNames.join(', ')} - ` +
    `Employees: ${includeEmployees ? 'Yes' : 'No'}, ` +
    `Equipment: ${includeEquipment ? 'Yes' : 'No'}, ` +
    `History: ${includeHistory ? 'Yes' : 'No'}`
  // Metadata sheet removed per user request

  // Fetch all selected offices
  const offices = await prisma.office.findMany({
    where: { id: { in: officeIds } },
    orderBy: { name: 'asc' },
  })

  if (offices.length === 0) {
    throw new Error('No offices found')
  }

  // If all data types are selected, use consolidated sheets
  if (includeEmployees && includeEquipment && includeHistory) {
    for (const office of offices) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- ExcelJS workbook sheets are generated sequentially to preserve office sheet order.
      await generateConsolidatedOfficeSheet(workbook, office)
    }
    return workbook
  }

  // Otherwise, generate specific sheets based on selections
  for (const office of offices) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Office export sheets are generated sequentially to preserve workbook order and sheet mutations.
    const officeData = await prisma.office.findUnique({
      where: { id: office.id },
      include: {
        employees: includeEmployees ? {
          include: {
            equipmentAssignments: {
              include: {
                equipment: {
                  include: {
                    equipmentType: true,
                  },
                },
              },
            },
            notes: {
              include: {
                user: {
                  select: {
                    name: true,
                    username: true,
                  },
                },
              },
            },
          },
          orderBy: { name: 'asc' },
        } : false,
        equipment: includeEquipment ? {
          include: {
            equipmentType: true,
            assignments: {
              include: {
                employee: true,
              },
              orderBy: { assignedDate: 'desc' },
            },
          },
          orderBy: [{ equipmentType: { name: 'asc' } }],
        } : false,
      },
    })

    if (!officeData) continue

    // Employees Sheet
    if (includeEmployees && officeData.employees) {
      const sheet = workbook.addWorksheet(`${office.name} - Employees`)
      const headerRow = sheet.addRow([
        'Employee Name',
        'Start Date',
        'End Date',
        'Status',
        'Tenure (Days)',
        'Request Ticket',
        'Equipment Count',
        'Notes Count',
        'Created',
        'Last Updated',
      ])
      setHeaderStyle(sheet, headerRow.number)

      for (const employee of officeData.employees) {
        const tenure = calculateDays(employee.startDate, employee.endDate || new Date())
        const row = sheet.addRow([
          employee.name,
          formatDateOnly(employee.startDate),
          formatDateOnly(employee.endDate),
          employee.endDate ? 'Inactive' : 'Active',
          tenure,
          employee.requestTicket || '',
          ((employee as any).equipmentAssignments?.length) || 0,
          ((employee as any).notes?.length) || 0,
          formatDateOnly(employee.createdAt),
          formatDateOnly(employee.updatedAt),
        ])
        if (employee.requestTicket) {
          row.getCell(6).value = createJiraLink(employee.requestTicket)
        }
      }

      // Employee Notes
      const employeesWithNotes = officeData.employees.filter(emp => (emp as any).notes && (emp as any).notes.length > 0)
      if (employeesWithNotes.length > 0) {
        const notesSheet = workbook.addWorksheet(`${office.name} - Employee Notes`)
        const notesHeader = notesSheet.addRow([
          'Employee Name',
          'Note',
          'Created By',
          'Created Date',
        ])
        setHeaderStyle(notesSheet, notesHeader.number)

        for (const employee of employeesWithNotes) {
          for (const note of (employee as any).notes || []) {
            notesSheet.addRow([
              employee.name,
              note.note,
              note.user?.name || note.user?.username || '',
              formatDate(note.createdAt),
            ])
          }
        }
        autoSizeColumns(notesSheet)
      }

      autoSizeColumns(sheet)
    }

    // Equipment Sheet
    if (includeEquipment && officeData.equipment) {
      const sheet = workbook.addWorksheet(`${office.name} - Equipment`)
      const headerRow = sheet.addRow([
        'Equipment Type',
        'Category',
        'Model',
        'Serial Number',
        'IMEI',
        'Status',
        'CPU',
        'RAM',
        'Storage',
        'GPU',
        'Assigned To',
        'Equipment Age (Days)',
        'Created',
        'Last Updated',
      ])
      setHeaderStyle(sheet, headerRow.number)

      for (const eq of officeData.equipment) {
        const specs = getEquipmentSpecs(eq)
        const assignedTo = (eq as any).assignments?.length > 0 
          ? (eq as any).assignments[0].employee?.name || ''
          : ''
        const equipmentAge = calculateDays(eq.createdAt, new Date())

        sheet.addRow([
          (eq as any).equipmentType?.name || '',
          (eq as any).equipmentType?.category || '',
          (eq as any).equipmentType?.name || '',
          eq.serialNumber || '',
          eq.imei || '',
          getStatusLabel(eq.status),
          specs.cpu,
          specs.ram,
          specs.storage,
          specs.gpu,
          assignedTo,
          equipmentAge,
          formatDateOnly(eq.createdAt),
          formatDateOnly(eq.updatedAt),
        ])
      }

      autoSizeColumns(sheet)
    }

    // History Sheets
    if (includeHistory) {
      const [assignments, transfers, recoveryLogs] = await Promise.all([
        prisma.equipmentAssignment.findMany({
          where: {
            employee: {
              officeId: office.id,
            },
          },
          include: {
            equipment: {
              include: {
                equipmentType: true,
              },
            },
            employee: true,
          },
          orderBy: { assignedDate: 'desc' },
        }),
        prisma.equipmentTransfer.findMany({
          where: {
            OR: [
              { fromEmployee: { officeId: office.id } },
              { toEmployee: { officeId: office.id } },
            ],
          },
          include: {
            equipment: {
              include: {
                equipmentType: true,
              },
            },
            fromEmployee: {
              include: { office: true },
            },
            toEmployee: {
              include: { office: true },
            },
          },
          orderBy: { transferDate: 'desc' },
        }),
        prisma.auditLog.findMany({
          where: {
            action: 'RECOVER',
            entity: 'Equipment',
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
        }),
      ])

      // Filter recoveries for this office
      const officeRecoveries = []
      for (const log of recoveryLogs) {
        try {
          const details = log.details ? JSON.parse(log.details) : {}
          if (details.fromEmployeeId) {
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Recovery logs are filtered in audit order for this office export section.
            const employee = await prisma.employee.findUnique({
              where: { id: details.fromEmployeeId },
              select: { officeId: true },
            })
            if (employee?.officeId === office.id) {
              officeRecoveries.push(log)
            }
          }
        } catch {
          // Ignore
        }
      }

      // Fetch inventory changes for this office
      const inventoryLogs = await prisma.auditLog.findMany({
        where: {
          entity: 'Equipment',
          action: { in: ['CREATE', 'UPDATE', 'DELETE'] },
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
      })

      // Filter inventory changes for this office
      const officeInventoryChanges = []
      for (const log of inventoryLogs) {
        try {
          const details = log.details ? JSON.parse(log.details) : {}
          if (details.officeId === office.id) {
            officeInventoryChanges.push(log)
          } else if (log.entityId) {
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Inventory log fallback lookup is scoped to the current ordered audit row.
            const equipment = await prisma.equipment.findUnique({
              where: { id: log.entityId },
              select: { officeId: true },
            })
            if (equipment?.officeId === office.id) {
              officeInventoryChanges.push(log)
            }
          }
        } catch {
          // Ignore
        }
      }

      // Assignments History
      if (assignments.length > 0) {
        const assignSheet = workbook.addWorksheet(`${office.name} - Assignments`)
        const assignHeader = assignSheet.addRow([
          'Employee Name',
          'Equipment Type',
          'Model',
          'Serial Number',
          'Assigned Date',
          'Assignment Age (Days)',
          'Purchase Ticket',
          'Assignment Request Ticket',
          'Assigned By',
          'Notes',
          'Created',
        ])
        setHeaderStyle(assignSheet, assignHeader.number)

        // Get assigned by map
        const assignmentIds = assignments.map(a => a.id)
        const assignLogs = await prisma.auditLog.findMany({
          where: {
            entity: 'Assignment',
            action: 'ASSIGN',
            entityId: { in: assignmentIds },
          },
          include: {
            user: {
              select: {
                name: true,
                username: true,
              },
            },
          },
        })

        const assignedByMap = new Map<string, string>()
        for (const log of assignLogs) {
          try {
            const details = log.details ? JSON.parse(log.details) : {}
            if (details.assignmentId && log.entityId) {
              assignedByMap.set(log.entityId, getAuditActorName(log))
            }
          } catch {
            // Ignore
          }
        }

        for (const assignment of assignments) {
          const assignmentAge = calculateDays(assignment.assignedDate, new Date())
          const row = assignSheet.addRow([
            assignment.employee.name,
            assignment.equipment.equipmentType.category,
            assignment.equipment.equipmentType.name,
            assignment.equipment.serialNumber || '',
            formatDateOnly(assignment.assignedDate),
            assignmentAge,
            assignment.purchaseTicket || '',
            assignment.requestTicket || '',
            assignedByMap.get(assignment.id) || '',
            assignment.notes || '',
            formatDateOnly(assignment.createdAt),
          ])
          if (assignment.purchaseTicket) {
            row.getCell(7).value = createJiraLink(assignment.purchaseTicket)
          }
          if (assignment.requestTicket) {
            row.getCell(8).value = createJiraLink(assignment.requestTicket)
          }
        }
        autoSizeColumns(assignSheet)
      }

      // Transfers History
      if (transfers.length > 0) {
        const transferSheet = workbook.addWorksheet(`${office.name} - Transfers`)
        const transferHeader = transferSheet.addRow([
          'Transfer Date',
          'Equipment Type',
          'Model',
          'Quantity',
          'Serial Number',
          'From Employee',
          'From Office',
          'To Employee',
          'To Office',
          'Transferred By',
          'Notes',
          'Created',
        ])
        setHeaderStyle(transferSheet, transferHeader.number)

        // Get transferred by map
        const transferIds = transfers.map(t => t.id)
        const transferLogs = await prisma.auditLog.findMany({
          where: {
            entity: 'Transfer',
            action: 'TRANSFER',
            entityId: { in: transferIds },
          },
          include: {
            user: {
              select: {
                name: true,
                username: true,
              },
            },
          },
        })

        const transferByMap = new Map<string, string>()
        for (const log of transferLogs) {
          try {
            const details = log.details ? JSON.parse(log.details) : {}
            if (details.transferId && log.entityId) {
              transferByMap.set(log.entityId, getAuditActorName(log))
            }
          } catch {
            // Ignore
          }
        }

        // Group transfers by category and model
        const groupedData = new Map<string, Map<string, typeof transfers>>()
        
        for (const transfer of transfers) {
          const category = transfer.equipment.equipmentType.category || 'Other'
          const model = transfer.equipment.equipmentType.name || 'Unknown'
          
          if (!groupedData.has(category)) {
            groupedData.set(category, new Map())
          }
          const categoryMap = groupedData.get(category)!
          if (!categoryMap.has(model)) {
            categoryMap.set(model, [])
          }
          categoryMap.get(model)!.push(transfer)
        }

        // Sort categories and models
        const sortedCategories = Array.from(groupedData.keys()).sort()
        
        for (const category of sortedCategories) {
          const modelMap = groupedData.get(category)!
          const sortedModels = Array.from(modelMap.keys()).sort()
          
          // Add category header row
          const categoryRow = transferSheet.addRow([category, '', '', '', '', '', '', '', '', '', '', ''])
          categoryRow.getCell(2).font = { bold: true, size: 12 }
          
          for (const [modelIndex, model] of sortedModels.entries()) {
            const modelTransfers = modelMap.get(model)!
            const quantity = modelTransfers.length
            
            // For each transfer in this model group, add a row
            for (const [transferIndex, transfer] of modelTransfers.entries()) {
              const isFirstRow = modelIndex === 0 && transferIndex === 0
              
              transferSheet.addRow([
                formatDateOnly(transfer.transferDate),
                '', // Category already shown in header
                model,
                isFirstRow ? quantity : '', // Quantity only on first row of model
                transfer.equipment.serialNumber || '',
                transfer.fromEmployee.name,
                transfer.fromEmployee.office.name,
                transfer.toEmployee.name,
                transfer.toEmployee.office.name,
                transferByMap.get(transfer.id) || '',
                transfer.notes || '',
                formatDateOnly(transfer.createdAt),
              ])
            }
          }
        }
        autoSizeColumns(transferSheet)
      }

      // Recoveries History
      if (officeRecoveries.length > 0) {
        const recoverySheet = workbook.addWorksheet(`${office.name} - Recoveries`)
        const recoveryHeader = recoverySheet.addRow([
          'Recovery Date',
          'Equipment Type',
          'Model',
          'Quantity',
          'Serial Number',
          'Equipment Age (Days)',
          'From Employee',
          'Recovery Type',
          'Destination',
          'Recovered By',
          'Recovery Notes',
        ])
        setHeaderStyle(recoverySheet, recoveryHeader.number)

        // Group recoveries by category and model
        const groupedData = new Map<string, Map<string, typeof officeRecoveries>>()
        const recoveryDetails = new Map<string, any>()
        officeRecoveries.forEach((log) => {
          try {
            recoveryDetails.set(log.id, log.details ? JSON.parse(log.details) : {})
          } catch {
            recoveryDetails.set(log.id, {})
          }
        })
        const recoveryEquipmentIds = entityIdsFor(officeRecoveries)
        const { employeeIds: recoveryEmployeeIds, officeIds: recoveryOfficeIds } = recoveryLookupIdsFor(recoveryDetails.values())
        const [recoveryEquipmentRecords, recoveryEmployeeRecords, recoveryOfficeRecords] = await Promise.all([
          recoveryEquipmentIds.length
            ? prisma.equipment.findMany({ where: { id: { in: recoveryEquipmentIds } }, include: { equipmentType: true } })
            : Promise.resolve([]),
          recoveryEmployeeIds.length
            ? prisma.employee.findMany({ where: { id: { in: recoveryEmployeeIds } }, select: { id: true, name: true } })
            : Promise.resolve([]),
          recoveryOfficeIds.length
            ? prisma.office.findMany({ where: { id: { in: recoveryOfficeIds } }, select: { id: true, name: true } })
            : Promise.resolve([]),
        ])
        const recoveryEquipmentById = new Map(recoveryEquipmentRecords.map((equipment) => [equipment.id, equipment]))
        const recoveryEmployeeById = new Map(recoveryEmployeeRecords.map((employee) => [employee.id, employee]))
        const recoveryOfficeById = new Map(recoveryOfficeRecords.map((officeRecord) => [officeRecord.id, officeRecord]))
        
        // First pass: extract equipment info and group
        for (const log of officeRecoveries) {
          let equipmentType = ''
          let model = ''

          try {
            if (log.entityId) {
              const equipment = recoveryEquipmentById.get(log.entityId)
              if (equipment) {
                const equipmentTypeDetails = equipment.equipmentType
                equipmentType = equipmentTypeDetails.category || 'Other'
                model = equipmentTypeDetails.name || 'Unknown'
              }
            }
          } catch {
            // Ignore
          }

          if (equipmentType && model) {
            if (!groupedData.has(equipmentType)) {
              groupedData.set(equipmentType, new Map())
            }
            const categoryMap = groupedData.get(equipmentType)!
            if (!categoryMap.has(model)) {
              categoryMap.set(model, [])
            }
            categoryMap.get(model)!.push(log)
          }
        }

        // Sort categories and models, then output grouped data
        const sortedCategories = Array.from(groupedData.keys()).sort()
        
        for (const category of sortedCategories) {
          const modelMap = groupedData.get(category)!
          const sortedModels = Array.from(modelMap.keys()).sort()
          
          // Add category header row
          const categoryRow = recoverySheet.addRow([category, '', '', '', '', '', '', '', '', '', ''])
          categoryRow.getCell(2).font = { bold: true, size: 12 }
          
          for (const [modelIndex, model] of sortedModels.entries()) {
            const modelLogs = modelMap.get(model)!
            const quantity = modelLogs.length
            
            // For each log in this model group, add a row
            for (const [logIndex, log] of modelLogs.entries()) {
              let serialNumber = ''
              let employeeName = ''
              let recoveryType = ''
              let destination = ''
              let equipmentAge = 0
              let recoveryNotes = ''

              try {
                const details = recoveryDetails.get(log.id) || {}
                recoveryNotes = details.notes || details.recoveryNotes || ''

                if (details.fromEmployeeId) {
                  const employee = recoveryEmployeeById.get(details.fromEmployeeId)
                  employeeName = employee?.name || ''
                }

                if (details.recoveryType === 'office' && details.toOfficeId) {
                  destination = recoveryOfficeById.get(details.toOfficeId)?.name || ''
                  recoveryType = 'Office'
                } else if (details.recoveryType === 'employee' && details.toEmployeeId) {
                  const employee = recoveryEmployeeById.get(details.toEmployeeId)
                  destination = employee?.name || ''
                  recoveryType = 'Employee'
                }

                if (log.entityId) {
                  const equipment = recoveryEquipmentById.get(log.entityId)
                  if (equipment) {
                    serialNumber = equipment.serialNumber || ''
                    equipmentAge = calculateDays(equipment.createdAt, log.createdAt)
                  }
                }
              } catch {
                // Ignore
              }

              const isFirstRow = modelIndex === 0 && logIndex === 0

              recoverySheet.addRow([
                formatDateOnly(log.createdAt),
                '', // Category already shown in header
                model,
                isFirstRow ? quantity : '', // Quantity only on first row of model
                serialNumber,
                equipmentAge,
                employeeName,
                recoveryType,
                destination,
                getAuditActorName(log),
                recoveryNotes,
              ])
            }
          }
        }
        autoSizeColumns(recoverySheet)
      }

      // Inventory Changes
      if (officeInventoryChanges.length > 0) {
        const changesSheet = workbook.addWorksheet(`${office.name} - Inventory Changes`)
        const changesHeader = changesSheet.addRow([
          'Date & Time',
          'Action',
          'Entity Type',
          'Changed By',
          'Office Location',
          'Equipment Type',
          'Model',
          'Serial Number',
          'Details',
        ])
        setHeaderStyle(changesSheet, changesHeader.number)

        const inventoryChangeDetails = new Map<string, any>()
        officeInventoryChanges.forEach((log) => {
          try {
            inventoryChangeDetails.set(log.id, log.details ? JSON.parse(log.details) : {})
          } catch {
            inventoryChangeDetails.set(log.id, {})
          }
        })
        const changeOfficeIds = Array.from(new Set(Array.from(inventoryChangeDetails.values()).map((details) => details.officeId).filter((id): id is string => Boolean(id))))
        const changeEquipmentTypeIds = Array.from(new Set(Array.from(inventoryChangeDetails.values()).map((details) => details.equipmentTypeId).filter((id): id is string => Boolean(id))))
        const changeEquipmentIds = Array.from(new Set(officeInventoryChanges.map((log) => log.entityId).filter((id): id is string => Boolean(id))))
        const [changeOfficeRecords, changeEquipmentTypeRecords, changeEquipmentRecords] = await Promise.all([
          changeOfficeIds.length
            ? prisma.office.findMany({ where: { id: { in: changeOfficeIds } }, select: { id: true, name: true } })
            : Promise.resolve([]),
          changeEquipmentTypeIds.length
            ? prisma.equipmentType.findMany({ where: { id: { in: changeEquipmentTypeIds } }, select: { id: true, name: true } })
            : Promise.resolve([]),
          changeEquipmentIds.length
            ? prisma.equipment.findMany({ where: { id: { in: changeEquipmentIds } }, include: { equipmentType: true } })
            : Promise.resolve([]),
        ])
        const changeOfficeById = new Map(changeOfficeRecords.map((officeRecord) => [officeRecord.id, officeRecord]))
        const changeEquipmentTypeById = new Map(changeEquipmentTypeRecords.map((equipmentTypeRecord) => [equipmentTypeRecord.id, equipmentTypeRecord]))
        const changeEquipmentById = new Map(changeEquipmentRecords.map((equipment) => [equipment.id, equipment]))

        for (const log of officeInventoryChanges) {
          let officeName = office.name
          let equipmentType = ''
          let model = ''
          let serialNumber = ''
          let details = ''

          try {
            const parsedDetails = inventoryChangeDetails.get(log.id) || {}
            details = JSON.stringify(parsedDetails, null, 2)

            if (parsedDetails.officeId) {
              officeName = changeOfficeById.get(parsedDetails.officeId)?.name || office.name
            }

            if (parsedDetails.equipmentTypeId) {
              const eqType = changeEquipmentTypeById.get(parsedDetails.equipmentTypeId)
              equipmentType = eqType?.name || ''
              model = eqType?.name || ''
            }

            if (parsedDetails.serialNumber) {
              serialNumber = parsedDetails.serialNumber
            } else if (log.entityId) {
              const equipment = changeEquipmentById.get(log.entityId)
              if (equipment) {
                equipmentType = equipment.equipmentType.name
                model = equipment.equipmentType.name
                serialNumber = equipment.serialNumber || ''
              }
            }
          } catch {
            // Ignore
          }

          const actionLabels: Record<string, string> = {
            CREATE: 'Created',
            UPDATE: 'Updated',
            DELETE: 'Deleted',
          }

          changesSheet.addRow([
            formatDate(log.createdAt),
            actionLabels[log.action] || log.action,
            log.entity,
            getAuditActorName(log),
            officeName,
            equipmentType,
            model,
            serialNumber,
            details,
          ])
        }
        autoSizeColumns(changesSheet)
      }
    }
  }

  return workbook
}

// Helper function to format equipment list for export
function formatEquipmentList(assignments: any[]): { count: number; details: string } {
  if (!assignments || assignments.length === 0) {
    return { count: 0, details: '' }
  }

  const equipmentLines: string[] = []
  
  for (const assignment of assignments) {
    const eq = assignment.equipment
    const specs = getEquipmentSpecs(eq)
    const category = eq.equipmentType.category
    const model = eq.equipmentType.name
    
    const parts: string[] = []
    
    // Format based on category
    if (category === 'Laptop' || category === 'Workstation') {
      // For Laptops/Workstations: CPU, RAM, Storage, GPU
      if (specs.cpu) parts.push(specs.cpu)
      if (specs.ram) parts.push(specs.ram)
      if (specs.storage) parts.push(specs.storage)
      if (specs.gpu) parts.push(specs.gpu)
    } else if (category === 'Phone') {
      // For Phones: Storage (if available, append "Storage" to it)
      if (specs.storage) {
        // Check if storage already contains "Storage", if not add it
        // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- String includes checks whether the display suffix is already present.
        const storageText = specs.storage.includes('Storage') ? specs.storage : `${specs.storage} Storage`
        parts.push(storageText)
      }
    } else {
      // For other categories: RAM, Storage if available
      if (specs.ram) parts.push(specs.ram)
      if (specs.storage) parts.push(specs.storage)
      if (specs.gpu) parts.push(specs.gpu)
    }
    
    // Build the line: Category: Model, specs...
    const specString = parts.length > 0 ? `, ${parts.join(', ')}` : ''
    equipmentLines.push(`${category}: ${model}${specString}`)
  }
  
  return {
    count: assignments.length,
    details: equipmentLines.join('\n')
  }
}

// Helper function to create Equipment Details sheet and return row mapping
function addEquipmentDetailsSheet(
  workbook: ExcelJS.Workbook,
  employees: any[],
  sheetName: string = 'Equipment Details'
): Map<string, number> {
  const detailsSheet = workbook.addWorksheet(sheetName)
  const employeeRowMap = new Map<string, number>()
  
  // Header row
  const headerRow = detailsSheet.addRow([
    'Employee Name',
    'Office',
    'Equipment Details',
  ])
  setHeaderStyle(detailsSheet, headerRow.number)
  
  let currentRow = 2 // Start after header
  
  for (const employee of employees) {
    if (employee.equipmentAssignments && employee.equipmentAssignments.length > 0) {
      // Store the row number for this employee (for hyperlink targeting)
      employeeRowMap.set(employee.id, currentRow)
      
      // Format equipment details
      const equipmentLines: string[] = []
      
      for (const assignment of employee.equipmentAssignments) {
        const eq = assignment.equipment
        const specs = getEquipmentSpecs(eq)
        const category = eq.equipmentType.category
        const model = eq.equipmentType.name
        
        const parts: string[] = []
        
        // Format based on category
        if (category === 'Laptop' || category === 'Workstation') {
          if (specs.cpu) parts.push(specs.cpu)
          if (specs.ram) parts.push(specs.ram)
          if (specs.storage) parts.push(specs.storage)
          if (specs.gpu) parts.push(specs.gpu)
        } else if (category === 'Phone') {
          if (specs.storage) {
            // react-doctor-disable-next-line react-doctor/js-set-map-lookups -- String includes checks whether the display suffix is already present.
            const storageText = specs.storage.includes('Storage') ? specs.storage : `${specs.storage} Storage`
            parts.push(storageText)
          }
        } else {
          if (specs.ram) parts.push(specs.ram)
          if (specs.storage) parts.push(specs.storage)
          if (specs.gpu) parts.push(specs.gpu)
        }
        
        const specString = parts.length > 0 ? `, ${parts.join(', ')}` : ''
        equipmentLines.push(`${category}: ${model}${specString}`)
      }
      
      // Add employee row with equipment details
      const equipmentDetails = equipmentLines.join('\n')
      detailsSheet.addRow([
        employee.name,
        employee.office.name,
        equipmentDetails,
      ])
      
      // Enable text wrapping for equipment details column
      const detailsCell = detailsSheet.getRow(currentRow).getCell(3)
      detailsCell.alignment = { wrapText: true, vertical: 'top' }
      
      currentRow++
    }
  }
  
  // Auto-size columns
  autoSizeColumns(detailsSheet)
  
  return employeeRowMap
}

// Export Active Employees
export async function generateActiveEmployeesExport(userId?: string) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  const sheet = workbook.addWorksheet('Active Employees')

  const employees = await prisma.employee.findMany({
    where: { endDate: null },
    include: {
      office: true,
    },
    orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
  })

  const headerRow = sheet.addRow([
    'Employee Name',
    'Office',
    'Start Date',
    'Request Ticket',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const employee of employees) {
    const row = sheet.addRow([
      employee.name,
      employee.office.name,
      formatDateOnly(employee.startDate),
      employee.requestTicket || '',
    ])
    
    // Add Jira link for request ticket
    if (employee.requestTicket) {
      row.getCell(4).value = createJiraLink(employee.requestTicket)
    }
  }

  autoSizeColumns(sheet)
  addTableFormatting(sheet, headerRow.number, employees.length)
  return workbook
}

// Export Inactive Employees
export async function generateInactiveEmployeesExport(userId?: string) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  const sheet = workbook.addWorksheet('Inactive Employees')

  const employees = await prisma.employee.findMany({
    where: { endDate: { not: null } },
    include: {
      office: true,
    },
    orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
  })

  const headerRow = sheet.addRow([
    'Employee Name',
    'Office',
    'Start Date',
    'End Date',
    'Request Ticket',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const employee of employees) {
    const row = sheet.addRow([
      employee.name,
      employee.office.name,
      formatDateOnly(employee.startDate),
      formatDateOnly(employee.endDate),
      employee.requestTicket || '',
    ])
    
    // Add Jira link for request ticket
    if (employee.requestTicket) {
      row.getCell(5).value = createJiraLink(employee.requestTicket)
    }
  }

  autoSizeColumns(sheet)
  addTableFormatting(sheet, headerRow.number, employees.length)
  return workbook
}

// Export Specific Office
export async function generateOfficeExport(officeId: string, userId?: string) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  const office = await prisma.office.findUnique({
    where: { id: officeId },
  })

  if (!office) {
    throw new Error('Office not found')
  }

  // Metadata sheet removed per user request

  // Use consolidated office sheet
  await generateConsolidatedOfficeSheet(workbook, office)

  return workbook
}

// Export Inventory Changes
export async function generateInventoryChangesExport(userId?: string) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  // Metadata sheet removed per user request
  
  const sheet = workbook.addWorksheet('Inventory Changes')

  const logs = await prisma.auditLog.findMany({
    where: {
      entity: 'Equipment',
      action: { in: ['CREATE', 'UPDATE', 'DELETE'] },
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
  })

  const headerRow = sheet.addRow([
    'Date & Time',
    'Action',
    'Entity Type',
    'Changed By',
    'Office Location',
    'Equipment Type',
    'Model',
    'Serial Number',
    'Details',
  ])
  setHeaderStyle(sheet, headerRow.number)

  const inventoryChangeDetails = new Map<string, any>()
  logs.forEach((log) => {
    try {
      inventoryChangeDetails.set(log.id, log.details ? JSON.parse(log.details) : {})
    } catch {
      inventoryChangeDetails.set(log.id, {})
    }
  })
  const officeIds = Array.from(new Set(Array.from(inventoryChangeDetails.values()).map((details) => details.officeId).filter((id): id is string => Boolean(id))))
  const equipmentTypeIds = Array.from(new Set(Array.from(inventoryChangeDetails.values()).map((details) => details.equipmentTypeId).filter((id): id is string => Boolean(id))))
  const equipmentIds = Array.from(new Set(logs.map((log) => log.entityId).filter((id): id is string => Boolean(id))))
  const employeeIds = Array.from(new Set(Array.from(inventoryChangeDetails.values()).map((details) => details.employeeId).filter((id): id is string => Boolean(id))))
  const [officeRecords, equipmentTypeRecords, equipmentRecords, employeeRecords] = await Promise.all([
    officeIds.length
      ? prisma.office.findMany({ where: { id: { in: officeIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    equipmentTypeIds.length
      ? prisma.equipmentType.findMany({ where: { id: { in: equipmentTypeIds } }, select: { id: true, name: true, category: true } })
      : Promise.resolve([]),
    equipmentIds.length
      ? prisma.equipment.findMany({
          where: { id: { in: equipmentIds } },
          include: {
            equipmentType: true,
            office: true,
            assignments: {
              include: {
                employee: true,
              },
              orderBy: { assignedDate: 'desc' },
              take: 1,
            },
          },
        })
      : Promise.resolve([]),
    employeeIds.length
      ? prisma.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ])
  const officeById = new Map(officeRecords.map((office) => [office.id, office]))
  const equipmentTypeById = new Map(equipmentTypeRecords.map((equipmentTypeRecord) => [equipmentTypeRecord.id, equipmentTypeRecord]))
  const equipmentById = new Map(equipmentRecords.map((equipment) => [equipment.id, equipment]))
  const employeeById = new Map(employeeRecords.map((employee) => [employee.id, employee]))

  for (const log of logs) {
    let humanReadableDetails = ''
    let officeName = ''
    let equipmentType = ''
    let model = ''
    let serialNumber = ''

    try {
      const parsedDetails = inventoryChangeDetails.get(log.id) || {}
      
      if (parsedDetails.officeId) {
        officeName = officeById.get(parsedDetails.officeId)?.name || 'Unknown'
      }

      if (parsedDetails.equipmentTypeId) {
        const eqType = equipmentTypeById.get(parsedDetails.equipmentTypeId)
        equipmentType = eqType?.category || ''
        model = eqType?.name || ''
      }

      if (parsedDetails.serialNumber) {
        serialNumber = parsedDetails.serialNumber
      } else if (log.entityId) {
        const equipment = equipmentById.get(log.entityId)
        if (equipment) {
          officeName = equipment.office.name
          equipmentType = equipment.equipmentType.name
          model = equipment.equipmentType.name
          serialNumber = equipment.serialNumber || ''
          
          // Check if equipment was assigned
          if (equipment.assignments.length > 0 && log.action === 'UPDATE') {
            const assignment = equipment.assignments[0]
            if (assignment.employee) {
              humanReadableDetails = `Assigned to ${assignment.employee.name}`
            }
          }
        }
      }
      
      // Generate human-readable details based on action
      if (!humanReadableDetails) {
        if (log.action === 'CREATE') {
          humanReadableDetails = 'Added to inventory'
        } else if (log.action === 'DELETE') {
          humanReadableDetails = 'Removed from inventory'
        } else if (log.action === 'UPDATE' && parsedDetails.employeeId) {
          const employee = employeeById.get(parsedDetails.employeeId)
          if (employee) {
            humanReadableDetails = `Assigned to ${employee.name}`
          } else {
            humanReadableDetails = 'Updated'
          }
        } else {
          humanReadableDetails = 'Updated'
        }
      }
    } catch (e) {
      // Ignore parsing errors
      humanReadableDetails = log.action === 'CREATE' ? 'Added to inventory' : 
                            log.action === 'DELETE' ? 'Removed from inventory' : 
                            'Updated'
    }

    const actionLabels: Record<string, string> = {
      CREATE: 'Created',
      UPDATE: 'Updated',
      DELETE: 'Deleted',
    }

    sheet.addRow([
      formatDate(log.createdAt),
      actionLabels[log.action] || log.action,
      log.entity,
      getAuditActorName(log),
      officeName,
      equipmentType,
      model,
      serialNumber,
      humanReadableDetails,
    ])
  }

  autoSizeColumns(sheet)
  return workbook
}

// Export Recoveries
export async function generateRecoveriesExport(userId?: string) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  // Metadata sheet removed per user request
  
  const sheet = workbook.addWorksheet('Recoveries')

  const logs = await prisma.auditLog.findMany({
    where: {
      action: 'RECOVER',
      entity: 'Equipment',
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
  })

  const headerRow = sheet.addRow([
    'Recovery Date & Time',
    'Equipment Type',
    'Model',
    'Serial Number',
    'IMEI',
    'Recovered From Employee',
    'Recovered From Office',
    'Recovery Type',
    'Destination Office',
    'Destination Employee',
    'Recovered By',
    'Recovery Notes',
  ])
  setHeaderStyle(sheet, headerRow.number)

  const recoveryDetails = new Map<string, any>()
  logs.forEach((log) => {
    try {
      recoveryDetails.set(log.id, log.details ? JSON.parse(log.details) : {})
    } catch {
      recoveryDetails.set(log.id, {})
    }
  })
  const { employeeIds, officeIds } = recoveryLookupIdsFor(recoveryDetails.values())
  const equipmentIds = entityIdsFor(logs)
  const [employeeRecords, officeRecords, equipmentRecords] = await Promise.all([
    employeeIds.length
      ? prisma.employee.findMany({ where: { id: { in: employeeIds } }, include: { office: true } })
      : Promise.resolve([]),
    officeIds.length
      ? prisma.office.findMany({ where: { id: { in: officeIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    equipmentIds.length
      ? prisma.equipment.findMany({
          where: { id: { in: equipmentIds } },
          include: {
            equipmentType: true,
            assignments: {
              orderBy: { assignedDate: 'desc' },
              take: 1,
            },
          },
        })
      : Promise.resolve([]),
  ])
  const employeeById = new Map(employeeRecords.map((employee) => [employee.id, employee]))
  const officeById = new Map(officeRecords.map((office) => [office.id, office]))
  const equipmentById = new Map(equipmentRecords.map((equipment) => [equipment.id, equipment]))

  for (const log of logs) {
    let employeeName = ''
    let officeName = ''
    let destinationName = ''
    let recoveryType = ''
    let equipmentType = ''
    let model = ''
    let serialNumber = ''
    let imei = ''

    try {
      const details = recoveryDetails.get(log.id) || {}
      
      if (details.fromEmployeeId) {
        const employee = employeeById.get(details.fromEmployeeId)
        if (employee) {
          employeeName = employee.name
          officeName = employee.office.name
        }
      }

      if (details.recoveryType === 'office' && details.toOfficeId) {
        destinationName = officeById.get(details.toOfficeId)?.name || ''
        recoveryType = 'Office'
      } else if (details.recoveryType === 'employee' && details.toEmployeeId) {
        const employee = employeeById.get(details.toEmployeeId)
        destinationName = employee?.name || ''
        recoveryType = 'Employee'
      }

      if (log.entityId) {
        const equipment = equipmentById.get(log.entityId)
        if (equipment) {
          equipmentType = equipment.equipmentType.category
          model = equipment.equipmentType.name
          serialNumber = equipment.serialNumber || ''
          imei = equipment.imei || ''
        }
      }
    } catch (e) {
      // Ignore parsing errors
    }


    const recoveryNotes = (() => {
      const details = recoveryDetails.get(log.id) || {}
      return details.notes || details.recoveryNotes || ''
    })()

    sheet.addRow([
      formatDate(log.createdAt),
      equipmentType,
      model,
      serialNumber,
      imei,
      employeeName,
      officeName,
      recoveryType,
      recoveryType === 'Office' ? destinationName : '',
      recoveryType === 'Employee' ? destinationName : '',
      getAuditActorName(log),
      recoveryNotes,
    ])
  }

  autoSizeColumns(sheet)
  return workbook
}

// Export Transfers
export async function generateTransfersExport(userId?: string) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  // Metadata sheet removed per user request
  
  const sheet = workbook.addWorksheet('Transfers')

  const [transfers, transferLogs] = await Promise.all([
    prisma.equipmentTransfer.findMany({
      include: {
        equipment: {
          include: {
            equipmentType: true,
            assignments: {
              orderBy: { assignedDate: 'desc' },
              take: 1,
            },
          },
        },
        fromEmployee: {
          include: { office: true },
        },
        toEmployee: {
          include: { office: true },
        },
      },
      orderBy: { transferDate: 'desc' },
    }),
    // Get audit logs to find who performed the transfer
    prisma.auditLog.findMany({
      where: {
        entity: 'Transfer',
        action: 'TRANSFER',
      },
      include: {
        user: {
          select: {
            name: true,
            username: true,
          },
        },
      },
    }),
  ])

  const transferByMap = new Map<string, string>()
  for (const log of transferLogs) {
    try {
      const details = log.details ? JSON.parse(log.details) : {}
      // Use entityId (which is the transfer ID) to match
      if (log.entityId) {
        transferByMap.set(log.entityId, getAuditActorName(log))
      } else if (details.transferId) {
        // Fallback to transferId in details
        transferByMap.set(details.transferId, getAuditActorName(log))
      }
    } catch (e) {
      // Ignore
    }
  }

  const headerRow = sheet.addRow([
    'Transfer Date & Time',
    'Equipment Type',
    'Model',
    'Serial Number',
    'IMEI',
    'From Employee',
    'From Office',
    'To Employee',
    'To Office',
    'Transferred By',
    'Transfer Notes',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const transfer of transfers) {
    // Use entityId to match with audit log
    const transferredBy = transferByMap.get(transfer.id) || ''

    sheet.addRow([
      formatDate(transfer.transferDate),
      transfer.equipment.equipmentType.category,
      transfer.equipment.equipmentType.name,
      transfer.equipment.serialNumber || '',
      transfer.equipment.imei || '',
      transfer.fromEmployee.name,
      transfer.fromEmployee.office.name,
      transfer.toEmployee.name,
      transfer.toEmployee.office.name,
      transferredBy,
      transfer.notes || '',
    ])
  }

  autoSizeColumns(sheet)
  return workbook
}

// Export Assignments
export async function generateAssignmentsExport(userId?: string) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  // Metadata sheet removed per user request
  
  const sheet = workbook.addWorksheet('Assignments')

  const [assignments, assignLogs] = await Promise.all([
    prisma.equipmentAssignment.findMany({
      include: {
        equipment: {
          include: {
            equipmentType: true,
            office: true,
            assignments: {
              include: {
                employee: true,
              },
              orderBy: { assignedDate: 'desc' },
            },
          },
        },
        employee: {
          include: { office: true },
        },
      },
      orderBy: { assignedDate: 'desc' },
    }),
    // Get audit logs to find who assigned
    prisma.auditLog.findMany({
      where: {
        entity: 'Assignment',
        action: 'ASSIGN',
      },
      include: {
        user: {
          select: {
            name: true,
            username: true,
          },
        },
      },
    }),
  ])

  const assignedByMap = new Map<string, string>()
  for (const log of assignLogs) {
    try {
      const details = log.details ? JSON.parse(log.details) : {}
      // Use entityId (which is the assignment ID) to match
      if (log.entityId) {
        assignedByMap.set(log.entityId, getAuditActorName(log))
      } else if (details.assignmentId) {
        // Fallback to assignmentId in details
        assignedByMap.set(details.assignmentId, getAuditActorName(log))
      }
    } catch (e) {
      // Ignore
    }
  }

  const headerRow = sheet.addRow([
    'Assignment Date & Time',
    'Employee Name',
    'Office',
    'Equipment Type',
    'Model',
    'Serial Number',
    'IMEI',
    'CPU',
    'RAM',
    'Storage',
    'GPU',
    'Assigned Date',
    'Purchase Ticket',
    'Assignment Request Ticket',
    'Assigned By',
    'Current Status',
    'Assignment Notes',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const assignment of assignments) {
    const eq = assignment.equipment
    const specs = getEquipmentSpecs(eq)
    const currentStatus = eq.status === 'ASSIGNED' ? 'Active' : 
                         eq.status === 'TRANSFERRED' ? 'Transferred' : 
                         'Recovered'
    // Use entityId to match with audit log
    const assignedBy = assignedByMap.get(assignment.id) || ''

    const row = sheet.addRow([
      formatDate(assignment.assignedDate),
      assignment.employee.name,
      assignment.employee.office.name,
      eq.equipmentType.category,
      eq.equipmentType.name,
      eq.serialNumber || '',
      eq.imei || '',
      specs.cpu,
      specs.ram,
      specs.storage,
      specs.gpu,
      formatDateOnly(assignment.assignedDate),
      assignment.purchaseTicket || '',
      assignment.requestTicket || '',
      assignedBy,
      currentStatus,
      assignment.notes || '',
    ])

    if (assignment.purchaseTicket) {
      row.getCell(13).value = createJiraLink(assignment.purchaseTicket)
    }
    if (assignment.requestTicket) {
      row.getCell(14).value = createJiraLink(assignment.requestTicket)
    }
  }

  autoSizeColumns(sheet)
  return workbook
}

// Helper: Generate All Offices Sheet (for entire export) - Consolidated
async function generateAllOfficesSheet(workbook: ExcelJS.Workbook, offices: any[]) {
  for (const office of offices) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- ExcelJS workbook sheets are generated sequentially to preserve office sheet order.
    await generateConsolidatedOfficeSheet(workbook, office)
  }
}

// Helper: Generate Consolidated Office Sheet (all data in one tab)
async function generateConsolidatedOfficeSheet(workbook: ExcelJS.Workbook, office: any) {
  const sheet = workbook.addWorksheet(office.name)
  let currentRow = 1

  // Fetch all data for this office
  const officeData = await prisma.office.findUnique({
    where: { id: office.id },
    include: {
      employees: {
        include: {
          equipmentAssignments: {
            include: {
              equipment: {
                include: {
                  equipmentType: true,
                  office: true,
                },
              },
            },
            orderBy: { assignedDate: 'desc' },
          },
          notes: {
            include: {
              user: {
                select: {
                  name: true,
                  username: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
          transferHistoryFrom: {
            include: {
              equipment: {
                include: {
                  equipmentType: true,
                },
              },
              toEmployee: {
                include: { office: true },
              },
            },
          },
          transferHistoryTo: {
            include: {
              equipment: {
                include: {
                  equipmentType: true,
                },
              },
              fromEmployee: {
                include: { office: true },
              },
            },
          },
        },
        orderBy: { name: 'asc' },
      },
      equipment: {
        include: {
          equipmentType: true,
          assignments: {
            include: {
              employee: true,
            },
            orderBy: { assignedDate: 'desc' },
          },
          transfers: {
            include: {
              fromEmployee: {
                include: { office: true },
              },
              toEmployee: {
                include: { office: true },
              },
            },
          },
        },
        orderBy: [{ equipmentType: { name: 'asc' } }],
      },
    },
  })

  if (!officeData) return

  const employees = officeData.employees || []
  const equipment = officeData.equipment || []
  const activeEmployees = employees.filter(emp => !emp.endDate).length
  const inactiveEmployees = employees.filter(emp => emp.endDate).length
  const inStock = equipment.filter(eq => eq.status === 'IN_STOCK').length
  const assigned = equipment.filter(eq => eq.status === 'ASSIGNED').length
  const transferred = equipment.filter(eq => eq.status === 'TRANSFERRED').length

  // Office Overview Section
  sheet.addRow([`${office.name} - Complete Inventory Data`])
  sheet.getRow(currentRow).font = { bold: true, size: 14 }
  currentRow++
  sheet.addRow(['Export Date', formatDateOnly(new Date())])
  sheet.addRow(['Office Created', formatDateOnly(officeData.createdAt)])
  currentRow += 2

  sheet.addRow(['Statistics'])
  sheet.getRow(currentRow).font = { bold: true }
  currentRow++
  sheet.addRow(['Total Employees', employees.length])
  sheet.addRow(['Active Employees', activeEmployees])
  sheet.addRow(['Inactive Employees', inactiveEmployees])
  sheet.addRow(['Total Equipment', equipment.length])
  sheet.addRow(['Equipment in Stock', inStock])
  sheet.addRow(['Assigned Equipment', assigned])
  sheet.addRow(['Transferred Equipment', transferred])
  currentRow += 8

  // Employees Section
  currentRow += 2
  const empSectionRow = sheet.addRow(['EMPLOYEES'])
  sheet.getRow(currentRow).font = { bold: true, size: 12 }
  sheet.getRow(currentRow).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE5E7EB' },
  }
  currentRow++

  const empHeaderRow = sheet.addRow([
    'Employee Name',
    'Start Date',
    'End Date',
    'Status',
    'Tenure (Days)',
    'Request Ticket',
    'Equipment Count',
    'Notes Count',
    'Created',
    'Last Updated',
  ])
  setHeaderStyle(sheet, empHeaderRow.number)
  // Merge employees section header across all header columns (10 columns: A-J)
  sheet.mergeCells(`A${currentRow - 1}:J${currentRow - 1}`)
  currentRow++

  for (const employee of employees) {
    const tenure = calculateDays(employee.startDate, employee.endDate || new Date())
    const row = sheet.addRow([
      employee.name,
      formatDateOnly(employee.startDate),
      formatDateOnly(employee.endDate),
      employee.endDate ? 'Inactive' : 'Active',
      tenure,
      employee.requestTicket || '',
      employee.equipmentAssignments?.length || 0,
      employee.notes?.length || 0,
      formatDateOnly(employee.createdAt),
      formatDateOnly(employee.updatedAt),
    ])
    if (employee.requestTicket) {
      row.getCell(6).value = createJiraLink(employee.requestTicket)
    }
    currentRow++
  }

  // Employee Notes Section
  const employeesWithNotes = employees.filter(emp => emp.notes && emp.notes.length > 0)
  if (employeesWithNotes.length > 0) {
    currentRow += 2
    const notesSectionRow = sheet.addRow(['EMPLOYEE NOTES'])
    sheet.getRow(currentRow).font = { bold: true, size: 12 }
    sheet.getRow(currentRow).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE5E7EB' },
    }
    currentRow++

    const notesHeaderRow = sheet.addRow([
      'Employee Name',
      'Note',
      'Created By',
      'Created Date',
    ])
    setHeaderStyle(sheet, notesHeaderRow.number)
    // Merge employee notes section header across all header columns (4 columns: A-D)
    sheet.mergeCells(`A${currentRow - 1}:D${currentRow - 1}`)
    currentRow++

    for (const employee of employeesWithNotes) {
      for (const note of employee.notes || []) {
        sheet.addRow([
          employee.name,
          note.note,
          note.user?.name || note.user?.username || '',
          formatDate(note.createdAt),
        ])
        currentRow++
      }
    }
  }

  // Equipment Section
  currentRow += 2
  const eqSectionRow = sheet.addRow(['EQUIPMENT'])
  sheet.getRow(currentRow).font = { bold: true, size: 12 }
  sheet.getRow(currentRow).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE5E7EB' },
  }
  currentRow++

  const eqHeaderRow = sheet.addRow([
    'Equipment Type',
    'Category',
    'Model',
    'Serial Number',
    'IMEI',
    'Status',
    'CPU',
    'RAM',
    'Storage',
    'GPU',
    'Assigned To',
    'Equipment Age (Days)',
    'Created',
    'Last Updated',
  ])
  setHeaderStyle(sheet, eqHeaderRow.number)
  // Merge equipment section header across all header columns (14 columns: A-N)
  sheet.mergeCells(`A${currentRow - 1}:N${currentRow - 1}`)
  currentRow++

  for (const eq of equipment) {
    const specs = getEquipmentSpecs(eq)
    const assignedTo = eq.assignments?.length > 0 
      ? eq.assignments[0].employee?.name || ''
      : ''
    const equipmentAge = calculateDays(eq.createdAt, new Date())

    sheet.addRow([
      eq.equipmentType?.name || '',
      eq.equipmentType?.category || '',
      eq.equipmentType?.name || '',
      eq.serialNumber || '',
      eq.imei || '',
      getStatusLabel(eq.status),
      specs.cpu,
      specs.ram,
      specs.storage,
      specs.gpu,
      assignedTo,
      equipmentAge,
      formatDateOnly(eq.createdAt),
      formatDateOnly(eq.updatedAt),
    ])
    currentRow++
  }

  // Assignments Section
  const allAssignments = employees.flatMap(emp => 
    (emp.equipmentAssignments || []).map((assign: any) => ({
      ...assign,
      employee: emp,
    }))
  )

  if (allAssignments.length > 0) {
    // Fetch all assignment audit logs at once for performance
    const assignmentIds = allAssignments.map((a: any) => a.id)
    const assignLogs = await prisma.auditLog.findMany({
      where: {
        entity: 'Assignment',
        action: 'ASSIGN',
        entityId: { in: assignmentIds },
      },
      include: {
        user: {
          select: {
            name: true,
            username: true,
          },
        },
      },
    })

    const assignedByMap = new Map<string, string>()
    for (const log of assignLogs) {
      try {
        const details = log.details ? JSON.parse(log.details) : {}
        if (details.assignmentId && log.entityId) {
          assignedByMap.set(log.entityId, getAuditActorName(log))
        }
      } catch {
        // Ignore
      }
    }

    currentRow += 2
    const assignSectionRow = sheet.addRow(['ASSIGNMENTS'])
    sheet.getRow(currentRow).font = { bold: true, size: 12 }
    sheet.getRow(currentRow).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE5E7EB' },
    }
    currentRow++

    const assignHeaderRow = sheet.addRow([
      'Employee Name',
      'Equipment Type',
      'Model',
      'Serial Number',
      'Assigned Date',
      'Assignment Age (Days)',
      'Purchase Ticket',
      'Assignment Request Ticket',
      'Assigned By',
      'Notes',
      'Created',
    ])
    setHeaderStyle(sheet, assignHeaderRow.number)
    // Merge assignments section header across all header columns (11 columns: A-K)
    sheet.mergeCells(`A${currentRow - 1}:K${currentRow - 1}`)
    currentRow++

    for (const assignment of allAssignments) {
      const assignmentAge = calculateDays(assignment.assignedDate, new Date())
      const assignedBy = assignedByMap.get(assignment.id) || ''
      const row = sheet.addRow([
      assignment.employee.name,
      assignment.equipment.equipmentType.category,
      assignment.equipment.equipmentType.name,
      assignment.equipment.serialNumber || '',
        formatDateOnly(assignment.assignedDate),
        assignmentAge,
        assignment.purchaseTicket || '',
        assignment.requestTicket || '',
        assignedBy,
        assignment.notes || '',
        formatDateOnly(assignment.createdAt),
      ])
      if (assignment.purchaseTicket) {
        row.getCell(7).value = createJiraLink(assignment.purchaseTicket)
      }
      if (assignment.requestTicket) {
        row.getCell(8).value = createJiraLink(assignment.requestTicket)
      }
      currentRow++
    }
  }

  // Transfers Section
  const allTransfers = employees.flatMap(emp => [
    ...(emp.transferHistoryFrom || []).map((t: any) => ({ ...t, direction: 'From' })),
    ...(emp.transferHistoryTo || []).map((t: any) => ({ ...t, direction: 'To' })),
  ])

  if (allTransfers.length > 0) {
    currentRow += 2
    const transferSectionRow = sheet.addRow(['TRANSFERS'])
    sheet.getRow(currentRow).font = { bold: true, size: 12 }
    sheet.getRow(currentRow).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE5E7EB' },
    }
    currentRow++

    const transferHeaderRow = sheet.addRow([
      'Transfer Date',
      'Equipment Type',
      'Model',
      'Serial Number',
      'From Employee',
      'From Office',
      'To Employee',
      'To Office',
      'Notes',
      'Created',
    ])
    setHeaderStyle(sheet, transferHeaderRow.number)
    // Merge transfers section header across all header columns (10 columns: A-J)
    sheet.mergeCells(`A${currentRow - 1}:J${currentRow - 1}`)
    currentRow++

    for (const transfer of allTransfers) {
      sheet.addRow([
        formatDateOnly(transfer.transferDate),
        transfer.equipment.equipmentType.name,
        transfer.equipment.equipmentType.name,
        transfer.equipment.serialNumber || '',
        transfer.fromEmployee?.name || '',
        transfer.fromEmployee?.office?.name || '',
        transfer.toEmployee?.name || '',
        transfer.toEmployee?.office?.name || '',
        transfer.notes || '',
        formatDateOnly(transfer.createdAt),
      ])
      currentRow++
    }
  }

  // Auto-size all columns for proper spacing
  autoSizeColumns(sheet)
  
  // Set minimum column widths for better readability
  sheet.columns.forEach((column) => {
    if (column.width) {
      column.width = Math.max(column.width || 10, 12)
    } else {
      column.width = 12
    }
  })
}

// Helper: Generate All Employees Sheet (for entire export)
async function generateAllEmployeesSheet(workbook: ExcelJS.Workbook, active: boolean) {
  const sheetName = active ? 'Active Employees' : 'Inactive Employees'
  const sheet = workbook.addWorksheet(sheetName)

  const employees = await prisma.employee.findMany({
    where: active ? { endDate: null } : { endDate: { not: null } },
    include: {
      office: true,
      notes: true,
      equipmentAssignments: {
        include: {
          equipment: {
            include: {
              equipmentType: true,
            },
          },
        },
      },
    },
    orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
  })

  const headerRow = sheet.addRow([
    'Employee Name',
    'Office',
    'Start Date',
    'End Date',
    active ? 'Tenure (Days)' : 'Employment Duration (Days)',
    'Request Ticket',
    'Equipment Count',
    'Notes Count',
    'Created',
    'Last Updated',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const employee of employees) {
    const tenure = active 
      ? calculateDays(employee.startDate, new Date())
      : calculateDays(employee.startDate, employee.endDate)
    const row = sheet.addRow([
      employee.name,
      employee.office.name,
      formatDateOnly(employee.startDate),
      formatDateOnly(employee.endDate),
      tenure,
      employee.requestTicket || '',
      employee.equipmentAssignments.length,
      employee.notes?.length || 0,
      formatDateOnly(employee.createdAt),
      formatDateOnly(employee.updatedAt),
    ])
    if (employee.requestTicket) {
      row.getCell(6).value = createJiraLink(employee.requestTicket)
    }
  }

  autoSizeColumns(sheet)
}

// Helper: Generate All Equipment Sheet (for entire export)
async function generateAllEquipmentSheet(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet('All Equipment')

  const equipment = await prisma.equipment.findMany({
    include: {
      equipmentType: true,
      office: true,
      assignments: {
        include: {
          employee: true,
        },
        orderBy: { assignedDate: 'desc' },
      },
    },
    orderBy: [{ office: { name: 'asc' } }, { equipmentType: { name: 'asc' } }],
  })

  const headerRow = sheet.addRow([
    'Office',
    'Equipment Type',
    'Category',
    'Model',
    'Serial Number',
    'IMEI',
    'Status',
    'CPU',
    'RAM',
    'Storage',
    'GPU',
    'Assigned To',
    'Assigned Date',
    'Equipment Age (Days)',
    'Created',
    'Last Updated',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const eq of equipment) {
    const specs = getEquipmentSpecs(eq)
    const assignment = eq.assignments[0]
    const equipmentAge = calculateDays(eq.createdAt, new Date())
    
    sheet.addRow([
      eq.office.name,
      eq.equipmentType.category,
      eq.equipmentType.category,
      eq.equipmentType.name,
      eq.serialNumber || '',
      eq.imei || '',
      getStatusLabel(eq.status),
      specs.cpu,
      specs.ram,
      specs.storage,
      specs.gpu,
      assignment?.employee.name || '',
      assignment ? formatDateOnly(assignment.assignedDate) : '',
      equipmentAge,
      formatDateOnly(eq.createdAt),
      formatDateOnly(eq.updatedAt),
    ])
  }

  autoSizeColumns(sheet)
}

// Helper: Generate Assignments History Sheet (for entire export)
async function generateAssignmentsHistorySheet(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet('Assignments History')

  const assignments = await prisma.equipmentAssignment.findMany({
    include: {
      equipment: {
        include: {
          equipmentType: true,
        },
      },
      employee: {
        include: { office: true },
      },
    },
    orderBy: { assignedDate: 'desc' },
  })

  // Get audit logs to find who assigned
  const assignmentIds = assignments.map(a => a.id)
  const assignLogs = await prisma.auditLog.findMany({
    where: {
      entity: 'Assignment',
      action: 'ASSIGN',
      entityId: { in: assignmentIds },
    },
    include: {
      user: {
        select: {
          name: true,
          username: true,
        },
      },
    },
  })

  const assignedByMap = new Map<string, string>()
  for (const log of assignLogs) {
    try {
      const details = log.details ? JSON.parse(log.details) : {}
      if (details.assignmentId && log.entityId) {
        assignedByMap.set(log.entityId, getAuditActorName(log))
      }
    } catch {
      // Ignore
    }
  }

  const headerRow = sheet.addRow([
    'Assignment Date',
    'Employee Name',
    'Office',
    'Equipment Type',
    'Model',
    'Quantity',
    'Serial Number',
    'Assigned Date',
    'Assignment Age (Days)',
    'Purchase Ticket',
    'Assignment Request Ticket',
    'Assigned By',
    'Created',
  ])
  setHeaderStyle(sheet, headerRow.number, 13)

  // Group assignments by category and model
  const groupedData = new Map<string, Map<string, typeof assignments>>()
  
  for (const assignment of assignments) {
    const category = assignment.equipment.equipmentType.category || 'Other'
    const model = assignment.equipment.equipmentType.name || 'Unknown'
    
    if (!groupedData.has(category)) {
      groupedData.set(category, new Map())
    }
    const categoryMap = groupedData.get(category)!
    if (!categoryMap.has(model)) {
      categoryMap.set(model, [])
    }
    categoryMap.get(model)!.push(assignment)
  }

  // Sort categories and models
  const sortedCategories = Array.from(groupedData.keys()).sort()
  
  for (const category of sortedCategories) {
    const modelMap = groupedData.get(category)!
    const sortedModels = Array.from(modelMap.keys()).sort()
    
    // Add category header row with color
    const categoryColor = getEquipmentTypeColor(category)
    const categoryRow = sheet.addRow([category, '', '', '', '', '', '', '', '', '', '', '', ''])
    categoryRow.getCell(4).font = { bold: true, size: 12 }
    categoryRow.getCell(4).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: categoryColor },
    }
    
    for (const [modelIndex, model] of sortedModels.entries()) {
      const modelAssignments = modelMap.get(model)!
      const quantity = modelAssignments.length
      
      // For each assignment in this model group, add a row
      for (const [assignmentIndex, assignment] of modelAssignments.entries()) {
        const assignmentAge = calculateDays(assignment.assignedDate, new Date())
        const isFirstRow = modelIndex === 0 && assignmentIndex === 0
        
        const row = sheet.addRow([
          formatDateOnly(assignment.assignedDate),
          assignment.employee.name,
          assignment.employee.office.name,
          '', // Category already shown in header
          model,
          isFirstRow ? quantity : '', // Quantity only on first row of model
          assignment.equipment.serialNumber || '',
          formatDateOnly(assignment.assignedDate),
          assignmentAge,
          assignment.purchaseTicket || '',
          assignment.requestTicket || '',
          assignedByMap.get(assignment.id) || '',
          formatDateOnly(assignment.createdAt),
        ])
        
        // Apply equipment type color
        row.getCell(5).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: categoryColor },
        }
        
        // Apply office color
        const officeColor = getOfficeColor(assignment.employee.office.name)
        row.getCell(3).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: officeColor },
        }
        
        // Apply user color for assigned by
        const assignedBy = assignedByMap.get(assignment.id)
        if (assignedBy) {
          const userColor = getUserColor(assignedBy)
          row.getCell(12).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: userColor },
          }
        }
        
        if (assignment.purchaseTicket) {
          row.getCell(10).value = createJiraLink(assignment.purchaseTicket)
        }
        if (assignment.requestTicket) {
          row.getCell(11).value = createJiraLink(assignment.requestTicket)
        }
      }
    }
  }

  autoSizeColumns(sheet)
}

// Helper: Generate Transfers History Sheet (for entire export)
async function generateTransfersHistorySheet(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet('Transfers History')

  const transfers = await prisma.equipmentTransfer.findMany({
    include: {
      equipment: {
        include: {
          equipmentType: true,
          assignments: {
            orderBy: { assignedDate: 'desc' },
            take: 1,
          },
        },
      },
      fromEmployee: {
        include: { office: true },
      },
      toEmployee: {
        include: { office: true },
      },
    },
    orderBy: { transferDate: 'desc' },
  })

  // Get audit logs to find who performed the transfer
  const transferIds = transfers.map(t => t.id)
  const transferLogs = await prisma.auditLog.findMany({
    where: {
      entity: 'Transfer',
      action: 'TRANSFER',
      entityId: { in: transferIds },
    },
    include: {
      user: {
        select: {
          name: true,
          username: true,
        },
      },
    },
  })

  const transferByMap = new Map<string, string>()
  for (const log of transferLogs) {
    try {
      const details = log.details ? JSON.parse(log.details) : {}
      if (details.transferId && log.entityId) {
        transferByMap.set(log.entityId, getAuditActorName(log))
      }
    } catch {
      // Ignore
    }
  }

  const headerRow = sheet.addRow([
    'Transfer Date',
    'Equipment Type',
    'Model',
    'Quantity',
    'Serial Number',
    'Equipment Age (Days)',
    'Days Since Assignment',
    'From Employee',
    'From Office',
    'To Employee',
    'To Office',
    'Transferred By',
    'Transfer Notes',
    'Created',
  ])
  setHeaderStyle(sheet, headerRow.number, 14)

  // Group transfers by category and model
  const groupedData = new Map<string, Map<string, typeof transfers>>()
  
  for (const transfer of transfers) {
    const category = transfer.equipment.equipmentType.category || 'Other'
    const model = transfer.equipment.equipmentType.name || 'Unknown'
    
    if (!groupedData.has(category)) {
      groupedData.set(category, new Map())
    }
    const categoryMap = groupedData.get(category)!
    if (!categoryMap.has(model)) {
      categoryMap.set(model, [])
    }
    categoryMap.get(model)!.push(transfer)
  }

  // Sort categories and models
  const sortedCategories = Array.from(groupedData.keys()).sort()
  
  for (const category of sortedCategories) {
    const modelMap = groupedData.get(category)!
    const sortedModels = Array.from(modelMap.keys()).sort()
    
    // Add category header row with color
    const categoryColor = getEquipmentTypeColor(category)
    const categoryRow = sheet.addRow([category, '', '', '', '', '', '', '', '', '', '', '', '', ''])
    categoryRow.getCell(2).font = { bold: true, size: 12 }
    categoryRow.getCell(2).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: categoryColor },
    }
    
    for (const [modelIndex, model] of sortedModels.entries()) {
      const modelTransfers = modelMap.get(model)!
      const quantity = modelTransfers.length
      
      // For each transfer in this model group, add a row
      for (const [transferIndex, transfer] of modelTransfers.entries()) {
        const equipmentAge = calculateDays(transfer.equipment.createdAt, transfer.transferDate)
        const daysSinceAssignment = transfer.equipment.assignments.length > 0
          ? calculateDays(transfer.equipment.assignments[0].assignedDate, transfer.transferDate)
          : 0

        const isFirstRow = modelIndex === 0 && transferIndex === 0

        const row = sheet.addRow([
          formatDateOnly(transfer.transferDate),
          '', // Category already shown in header
          model,
          isFirstRow ? quantity : '', // Quantity only on first row of model
          transfer.equipment.serialNumber || '',
          equipmentAge,
          daysSinceAssignment,
          transfer.fromEmployee.name,
          transfer.fromEmployee.office.name,
          transfer.toEmployee.name,
          transfer.toEmployee.office.name,
          transferByMap.get(transfer.id) || '',
          transfer.notes || '',
          formatDateOnly(transfer.createdAt),
        ])
        
        // Apply equipment type color
        row.getCell(3).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: categoryColor },
        }
        
        // Apply office colors
        const fromOfficeColor = getOfficeColor(transfer.fromEmployee.office.name)
        row.getCell(9).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: fromOfficeColor },
        }
        
        const toOfficeColor = getOfficeColor(transfer.toEmployee.office.name)
        row.getCell(11).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: toOfficeColor },
        }
        
        // Apply user color for transferred by
        const transferredBy = transferByMap.get(transfer.id)
        if (transferredBy) {
          const userColor = getUserColor(transferredBy)
          row.getCell(12).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: userColor },
          }
        }
      }
    }
  }

  autoSizeColumns(sheet)
}

// Helper: Generate Recoveries History Sheet (for entire export)
async function generateRecoveriesHistorySheet(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet('Recoveries History')

  const logs = await prisma.auditLog.findMany({
    where: {
      action: 'RECOVER',
      entity: 'Equipment',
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
  })

  const headerRow = sheet.addRow([
    'Recovery Date',
    'Equipment Type',
    'Model',
    'Quantity',
    'Serial Number',
    'Equipment Age (Days)',
    'From Employee',
    'From Office',
    'Recovery Type',
    'Destination Office',
    'Destination Employee',
    'Recovered By',
    'Recovery Notes',
  ])
  setHeaderStyle(sheet, headerRow.number, 13)

  // Group logs by category and model
  const groupedData = new Map<string, Map<string, typeof logs>>()
  const recoveryDetails = new Map<string, any>()
  logs.forEach((log) => {
    try {
      recoveryDetails.set(log.id, log.details ? JSON.parse(log.details) : {})
    } catch {
      recoveryDetails.set(log.id, {})
    }
  })
  const equipmentIds = entityIdsFor(logs)
  const { employeeIds, officeIds } = recoveryLookupIdsFor(recoveryDetails.values())
  const [equipmentRecords, employeeRecords, officeRecords] = await Promise.all([
    equipmentIds.length
      ? prisma.equipment.findMany({
          where: { id: { in: equipmentIds } },
          include: {
            equipmentType: true,
            assignments: {
              orderBy: { assignedDate: 'asc' },
              take: 1,
            },
          },
        })
      : Promise.resolve([]),
    employeeIds.length
      ? prisma.employee.findMany({ where: { id: { in: employeeIds } }, include: { office: true } })
      : Promise.resolve([]),
    officeIds.length
      ? prisma.office.findMany({ where: { id: { in: officeIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ])
  const equipmentById = new Map(equipmentRecords.map((equipment) => [equipment.id, equipment]))
  const employeeById = new Map(employeeRecords.map((employee) => [employee.id, employee]))
  const officeById = new Map(officeRecords.map((office) => [office.id, office]))
  
  // First pass: extract equipment info and group
  for (const log of logs) {
    let equipmentType = ''
    let model = ''

    try {
      if (log.entityId) {
        const equipment = equipmentById.get(log.entityId)
        if (equipment) {
          equipmentType = equipment.equipmentType.category || 'Other'
          model = equipment.equipmentType.name || 'Unknown'
        }
      }
    } catch (e) {
      // Ignore
    }

    if (equipmentType && model) {
      if (!groupedData.has(equipmentType)) {
        groupedData.set(equipmentType, new Map())
      }
      const categoryMap = groupedData.get(equipmentType)!
      if (!categoryMap.has(model)) {
        categoryMap.set(model, [])
      }
      categoryMap.get(model)!.push(log)
    }
  }

  // Sort categories and models, then output grouped data
  const sortedCategories = Array.from(groupedData.keys()).sort()
  
  for (const category of sortedCategories) {
    const modelMap = groupedData.get(category)!
    const sortedModels = Array.from(modelMap.keys()).sort()
    
    // Add category header row with color
    const categoryColor = getEquipmentTypeColor(category)
    const categoryRow = sheet.addRow([category, '', '', '', '', '', '', '', '', '', '', '', ''])
    categoryRow.getCell(2).font = { bold: true, size: 12 }
    categoryRow.getCell(2).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: categoryColor },
    }
    
    for (const [modelIndex, model] of sortedModels.entries()) {
      const modelLogs = modelMap.get(model)!
      const quantity = modelLogs.length
      
      // For each log in this model group, add a row
      for (const [logIndex, log] of modelLogs.entries()) {
        let serialNumber = ''
        let employeeName = ''
        let officeName = ''
        let destinationOffice = ''
        let destinationEmployee = ''
        let recoveryType = ''
        let equipmentAge = 0
        let recoveryNotes = ''

        try {
          const details = recoveryDetails.get(log.id) || {}
          recoveryNotes = details.notes || details.recoveryNotes || ''
          
          if (details.fromEmployeeId) {
            const employee = employeeById.get(details.fromEmployeeId)
            if (employee) {
              employeeName = employee.name
              officeName = employee.office.name
            }
          }

          if (details.recoveryType === 'office' && details.toOfficeId) {
            destinationOffice = officeById.get(details.toOfficeId)?.name || ''
            recoveryType = 'Office'
          } else if (details.recoveryType === 'employee' && details.toEmployeeId) {
            const employee = employeeById.get(details.toEmployeeId)
            destinationEmployee = employee?.name || ''
            recoveryType = 'Employee'
          }

          if (log.entityId) {
            const equipment = equipmentById.get(log.entityId)
            if (equipment) {
              serialNumber = equipment.serialNumber || ''
              equipmentAge = calculateDays(equipment.createdAt, log.createdAt)
            }
          }
        } catch (e) {
          // Ignore
        }

        const isFirstRow = modelIndex === 0 && logIndex === 0

        const row = sheet.addRow([
          formatDateOnly(log.createdAt),
          '', // Category already shown in header
          model,
          isFirstRow ? quantity : '', // Quantity only on first row of model
          serialNumber,
          equipmentAge,
          employeeName,
          officeName,
          recoveryType,
          destinationOffice,
          destinationEmployee,
          getAuditActorName(log),
          recoveryNotes,
        ])
        
        // Apply equipment type color
        row.getCell(3).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: categoryColor },
        }
        
        // Apply office colors
        if (officeName) {
          const officeColor = getOfficeColor(officeName)
          row.getCell(8).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: officeColor },
          }
        }
        
        if (destinationOffice) {
          const destOfficeColor = getOfficeColor(destinationOffice)
          row.getCell(10).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: destOfficeColor },
          }
        }
        
        // Apply recovery type/action color
        const recoveryActionColor = getActionColor('Recovered')
        row.getCell(9).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: recoveryActionColor },
        }
        
        // Apply user color
        const userName = getAuditActorName(log)
        if (userName) {
          const userColor = getUserColor(userName)
          row.getCell(12).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: userColor },
          }
        }
      }
    }
  }

  autoSizeColumns(sheet)
}

// Helper: Generate Inventory Changes Sheet (for entire export)
async function generateInventoryChangesSheet(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet('Inventory Changes')

  const logs = await prisma.auditLog.findMany({
    where: {
      entity: 'Equipment',
      action: { in: ['CREATE', 'UPDATE', 'DELETE'] },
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
  })

  const headerRow = sheet.addRow([
    'Date & Time',
    'Action',
    'Changed By',
    'Office',
    'Equipment Type',
    'Model',
    'Quantity',
    'Serial Number',
  ])
  setHeaderStyle(sheet, headerRow.number, 8)

  // Group logs by category and model to calculate quantities
  const groupedData = new Map<string, Map<string, any[]>>()
  const equipmentIds = Array.from(new Set(logs.map((log) => log.entityId).filter((id): id is string => Boolean(id))))
  const equipmentRecords = equipmentIds.length
    ? await prisma.equipment.findMany({
        where: { id: { in: equipmentIds } },
        include: {
          equipmentType: true,
          office: true,
        },
      })
    : []
  const equipmentById = new Map(equipmentRecords.map((equipment) => [equipment.id, equipment]))
  
  // First pass: group logs
  for (const log of logs) {
    let equipmentType = ''
    let model = ''

    try {
      if (log.entityId) {
        const equipment = equipmentById.get(log.entityId)
        if (equipment) {
          equipmentType = equipment.equipmentType.category || 'Other'
          model = equipment.equipmentType.name || 'Unknown'
        }
      }
    } catch (e) {
      // Ignore
    }

    if (equipmentType && model) {
      if (!groupedData.has(equipmentType)) {
        groupedData.set(equipmentType, new Map())
      }
      const categoryMap = groupedData.get(equipmentType)!
      if (!categoryMap.has(model)) {
        categoryMap.set(model, [])
      }
      categoryMap.get(model)!.push(log)
    }
  }

  // Sort categories and models, then output grouped data
  const sortedCategories = Array.from(groupedData.keys()).sort()
  
  for (const category of sortedCategories) {
    const modelMap = groupedData.get(category)!
    const sortedModels = Array.from(modelMap.keys()).sort()
    
    // Add category header row with color
    const categoryColor = getEquipmentTypeColor(category)
    const categoryRow = sheet.addRow([category, '', '', '', '', '', '', ''])
    categoryRow.getCell(5).font = { bold: true, size: 12 }
    categoryRow.getCell(5).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: categoryColor },
    }
    
    for (const [modelIndex, model] of sortedModels.entries()) {
      const modelLogs = modelMap.get(model)!
      const quantity = modelLogs.length
      
      // For each log in this model group, add a row
      for (const [logIndex, log] of modelLogs.entries()) {
        let officeName = ''
        let serialNumber = ''

        try {
          if (log.entityId) {
            const equipment = equipmentById.get(log.entityId)
            if (equipment) {
              officeName = equipment.office.name
              serialNumber = equipment.serialNumber || ''
            }
          }
        } catch (e) {
          // Ignore
        }

        const actionLabels: Record<string, string> = {
          CREATE: 'Created',
          UPDATE: 'Updated',
          DELETE: 'Deleted',
        }
        
        const actionLabel = actionLabels[log.action] || log.action

        const isFirstRow = modelIndex === 0 && logIndex === 0

        const row = sheet.addRow([
          formatDate(log.createdAt),
          actionLabel,
          getAuditActorName(log),
          officeName,
          '', // Category already shown in header
          model,
          isFirstRow ? quantity : '', // Quantity only on first row of model
          serialNumber,
        ])
        
        // Apply action color
        const actionColor = getActionColor(actionLabel)
        row.getCell(2).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: actionColor },
        }
        
        // Apply equipment type color
        row.getCell(6).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: categoryColor },
        }
        
        // Apply office color
        if (officeName) {
          const officeColor = getOfficeColor(officeName)
          row.getCell(4).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: officeColor },
          }
        }
        
        // Apply user color
        const userName = getAuditActorName(log)
        if (userName) {
          const userColor = getUserColor(userName)
          row.getCell(3).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: userColor },
          }
        }
      }
    }
  }

  autoSizeColumns(sheet)
}

// Helper function to get all IT Helpdesk who assigned equipment to an employee
async function getAllProvidedBy(employeeId: string): Promise<string> {
  try {
    const assignments = await prisma.equipmentAssignment.findMany({
      where: { employeeId },
      select: { id: true },
    })
    
    if (assignments.length === 0) return ''
    
    const assignmentIds = assignments.map(a => a.id)
    const logs = await prisma.auditLog.findMany({
      where: {
        entity: 'Assignment',
        action: 'ASSIGN',
        entityId: { in: assignmentIds },
      },
      include: {
        user: {
          select: {
            name: true,
            username: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    })
    
    const uniqueUsers = new Set<string>()
    for (const log of logs) {
      const userName = getAuditActorName(log)
      if (userName) {
        uniqueUsers.add(userName)
      }
    }
    
    return Array.from(uniqueUsers).join(', ')
  } catch {
    return ''
  }
}

// Helper function to get the IT Helpdesk who assigned a specific equipment to an employee
async function getProvidedByForAssignment(assignmentId: string): Promise<string> {
  try {
    const log = await prisma.auditLog.findFirst({
      where: {
        entity: 'Assignment',
        action: 'ASSIGN',
        entityId: assignmentId,
      },
      include: {
        user: {
          select: {
            name: true,
            username: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    })
    
    if (log) {
      return getAuditActorName(log)
    }
    return ''
  } catch {
    return ''
  }
}

// Helper function to format a single equipment item
function formatSingleEquipment(assign: any): string {
  const eq = assign.equipment
  const category = eq.equipmentType?.category || 'Equipment'
  const model = eq.equipmentType?.name || ''
  const specs = getEquipmentSpecs(eq)
  
  let line = `${category}: `
  
  // Add model
  if (model) {
    line += `${model}`
  }
  
  // Add specs
  const specParts: string[] = []
  if (specs.cpu) specParts.push(specs.cpu)
  if (specs.ram) specParts.push(specs.ram)
  if (specs.storage) specParts.push(specs.storage)
  if (specs.gpu) specParts.push(specs.gpu)
  
  if (specParts.length > 0) {
    line += `, ${specParts.join(', ')}`
  }
  
  // Add serial number
  if (eq.serialNumber) {
    line += ` with SN: ${eq.serialNumber}`
  }
  
  // Add IMEI for phones
  if (eq.imei) {
    line += ` with IMEI: ${eq.imei}`
  }
  
  return line
}

// Helper function to format employee notes
function formatEmployeeNotes(notes: any[]): string {
  if (!notes || notes.length === 0) return ''
  return notes.map(note => note.note).join('\n\n')
}

// Helper function to get all purchase tickets for an employee
function getAllPurchaseTickets(assignments: any[]): string {
  if (!assignments || assignments.length === 0) return ''
  const tickets = assignments
    .flatMap(a => a.purchaseTicket ? [a.purchaseTicket.toUpperCase()] : [])
  return [...new Set(tickets)].join(', ')
}

// Helper function to enable filters on a sheet
function enableFilters(sheet: ExcelJS.Worksheet, headerRow: number, dataRowCount: number) {
  if (dataRowCount > 0 && sheet.columnCount > 0) {
    const lastCol = sheet.columnCount
    sheet.autoFilter = {
      from: { row: headerRow, column: 1 },
      to: { row: headerRow + dataRowCount, column: lastCol },
    }
  }
}

// Helper function to add Excel table formatting (creates actual Excel tables with filters)
// Note: Excel tables format entire rows, but we limit the table range to only our data columns
function addTableFormatting(
  sheet: ExcelJS.Worksheet,
  headerRow: number,
  dataRowCount: number,
  startColumn: number = 1,
  explicitColumnCount?: number
) {
  if (dataRowCount === 0) return
  
  try {
    // Determine the actual column count
    let columnCount = explicitColumnCount
    
    if (!columnCount) {
      // Count columns by checking header row
      const headerRowObj = sheet.getRow(headerRow)
      columnCount = 0
      for (let col = startColumn; col <= 100; col++) {
        const cell = headerRowObj.getCell(col)
        if (cell.value !== null && cell.value !== undefined && cell.value !== '') {
          columnCount = col - startColumn + 1
        } else if (columnCount > 0) {
          break
        }
      }
      columnCount = columnCount || 1
    }
    
    const lastCol = startColumn + columnCount - 1
    const lastRow = headerRow + dataRowCount
    
    if (columnCount <= 0 || lastCol < startColumn) return
    
    const startColLetter = sheet.getColumn(startColumn).letter
    const endColLetter = sheet.getColumn(lastCol).letter
    
    // Get header row to extract column names
    const headerRowObj = sheet.getRow(headerRow)
    const columnHeaders: Array<{ name: string; filterButton: boolean }> = []
    
    for (let col = startColumn; col <= lastCol; col++) {
      const headerCell = headerRowObj.getCell(col)
      const headerValue = headerCell.value
      let headerText = `Column${col - startColumn + 1}`
      
      if (headerValue !== null && headerValue !== undefined && headerValue !== '') {
        headerText = String(headerValue).substring(0, 255) // Excel column name limit
      }
      
      columnHeaders.push({
        name: headerText,
        filterButton: true,
      })
    }
    
    // Create unique table name
    const safeSheetName = sheet.name.substring(0, 15).replace(/[^a-zA-Z0-9_]/g, '_')
    const timestamp = Date.now().toString().slice(-6)
    const tableName = `Tbl_${safeSheetName}_${timestamp}`
    
    // Create table with EXACT column range (e.g., A1:K10, not entire row)
    // This should create a proper Excel table that only formats these specific columns
    const tableRef = `${startColLetter}${headerRow}:${endColLetter}${lastRow}`
    const tableRows: ExcelJS.CellValue[][] = []
    for (let rowNumber = headerRow + 1; rowNumber <= lastRow; rowNumber += 1) {
      const values: ExcelJS.CellValue[] = []
      for (let column = startColumn; column <= lastCol; column += 1) {
        values.push(sheet.getRow(rowNumber).getCell(column).value)
      }
      tableRows.push(values)
    }
    
    sheet.addTable({
      name: tableName,
      ref: tableRef,
      headerRow: true,
      totalsRow: false,
      style: {
        theme: 'TableStyleLight1',
        showFirstColumn: false,
        showLastColumn: false,
        showRowStripes: true,
        showColumnStripes: false,
      },
      columns: columnHeaders,
      rows: tableRows,
    })
  } catch (error) {
    enableFilters(sheet, headerRow, dataRowCount)
  }
}

// Export Selected Offices
export async function generateSelectedOfficesExport(
  officeIds: string[],
  includeEquipmentHistory: boolean,
  includeTransferHistory: boolean,
  includeAssignmentsHistory: boolean,
  includeRecoveriesHistory: boolean,
  userId?: string
) {
  // Initialize Jira config
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  // Fetch all offices with their data
  const offices = await prisma.office.findMany({
    where: { id: { in: officeIds } },
    include: {
      employees: {
        include: {
          equipmentAssignments: {
            include: {
              equipment: {
                include: {
                  equipmentType: true,
                },
              },
            },
          },
          notes: {
            include: {
              user: {
                select: {
                  name: true,
                  username: true,
                },
              },
            },
          },
          office: true,
        },
      },
      equipment: {
        include: {
          equipmentType: true,
          assignments: {
            include: {
              employee: true,
            },
          },
        },
      },
    },
    orderBy: { name: 'asc' },
  })
  
  // Overview Sheet
  const overviewSheet = workbook.addWorksheet('Overview')
  let currentRow = 1
  
  overviewSheet.addRow(['StockIMS Inventory Management System - Selected Offices Export'])
  overviewSheet.getRow(currentRow).font = { bold: true, size: 14 }
  currentRow++
  
  // Export metadata
  const exportDate = new Date()
  const exporter = userId ? await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, username: true },
  }) : null
  
  overviewSheet.addRow(['Export Date', formatDate(exportDate)])
  if (exporter) {
    overviewSheet.addRow(['Exported By', exporter.name || exporter.username])
  }
  currentRow += exporter ? 3 : 2
  
  // Office Statistics
  overviewSheet.addRow(['Office Inventory Statistics'])
  overviewSheet.getRow(currentRow).font = { bold: true, size: 12 }
  currentRow++
  
  const statsHeader = overviewSheet.addRow([
    'Office Name',
    'Total Employees',
    'Active Employees',
    'Inactive Employees',
    'Total Equipment',
    'In Stock',
    'Assigned',
    'Transferred',
  ])
  setHeaderStyle(overviewSheet, statsHeader.number)
  currentRow++
  
  for (const office of offices) {
    const activeEmployees = office.employees.filter(e => !e.endDate).length
    const inactiveEmployees = office.employees.filter(e => e.endDate).length
    const inStock = office.equipment.filter(e => e.status === 'IN_STOCK').length
    const assigned = office.equipment.filter(e => e.status === 'ASSIGNED').length
    const transferred = office.equipment.filter(e => e.status === 'TRANSFERRED').length
    
    const row = overviewSheet.addRow([
      office.name,
      office.employees.length,
      activeEmployees,
      inactiveEmployees,
      office.equipment.length,
      inStock,
      assigned,
      transferred,
    ])
    
    // Apply office color to office name
    const officeColor = getOfficeColor(office.name)
    row.getCell(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: officeColor },
    }
    
    currentRow++
  }
  
  // Employee data table removed per user request
  autoSizeColumns(overviewSheet, 12)
  
  // Check if single office export
  const isSingleOffice = offices.length === 1
  
  // Per-office sheets
  for (const office of offices) {
    const officeName = office.name
    if (isSingleOffice) {
      // Single office: Create separate Active tab
      const shortenedOfficeName = officeName.length > 26 ? officeName.substring(0, 26) : officeName
      const activeSheetName = `${shortenedOfficeName} - Active`
      const sheet = workbook.addWorksheet(activeSheetName)
      currentRow = 1
    
    const activeHeader = sheet.addRow([
      'Status',
      'Employee Name',
      'Office Location',
      'Job Title',
      'Start Date',
      'Leave Date',
      'Request Tickets',
      'Purchase Tickets',
      'Equipments Assigned (Incl. S/N and IMEI)',
      'Provided By',
      'Notes',
    ])
    setHeaderStyle(sheet, activeHeader.number)
    currentRow++
    
    const activeEmployees = office.employees.filter(e => !e.endDate)
    let totalRows = 0
    for (const employee of activeEmployees) {
      const notes = formatEmployeeNotes(employee.notes)
      const equipmentAssignments = employee.equipmentAssignments
      
      // If employee has no equipment, create one row with empty equipment cell
      if (!equipmentAssignments || equipmentAssignments.length === 0) {
        const row = sheet.addRow([
          'Active',
          employee.name,
          officeName,
          employee.jobTitle || '',
          formatDateOnly(employee.startDate),
          '',
          employee.requestTicket || '',
          '',
          '',
          '',
          notes,
        ])
        
        if (employee.requestTicket) {
          row.getCell(7).value = createJiraLink(employee.requestTicket)
        }
        currentRow++
        totalRows++
      } else {
        // Create one row per equipment assignment
        for (const assignment of equipmentAssignments) {
          const equipmentText = formatSingleEquipment(assignment)
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Assignment rows are written sequentially so employee equipment order is stable.
          const providedBy = await getProvidedByForAssignment(assignment.id)
          const purchaseTicket = assignment.purchaseTicket || ''
          const eq = assignment.equipment
          
          const row = sheet.addRow([
            'Active',
            employee.name,
            officeName,
            employee.jobTitle || '',
            formatDateOnly(employee.startDate),
            '',
            employee.requestTicket || '',
            purchaseTicket,
            equipmentText,
            providedBy,
            notes,
          ])
          
          // Apply status color
          const statusColor = getStatusColor('Active')
          row.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: statusColor },
          }
          
          // Apply office color
          const officeColor = getOfficeColor(officeName)
          row.getCell(3).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: officeColor },
          }
          
          // Apply equipment type color
          const equipmentType = eq?.equipmentType
          const equipmentCategory = equipmentType?.category
          if (equipmentCategory) {
            const eqTypeColor = getEquipmentTypeColor(equipmentCategory)
            row.getCell(9).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: eqTypeColor },
            }
          }
          
          // Apply user color for provided by
          if (providedBy) {
            const userColor = getUserColor(providedBy)
            row.getCell(10).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: userColor },
            }
          }
          
          if (employee.requestTicket) {
            row.getCell(7).value = createJiraLink(employee.requestTicket)
          }
          
          if (purchaseTicket) {
            row.getCell(8).value = createJiraLink(purchaseTicket.toUpperCase())
          }
          
          currentRow++
          totalRows++
        }
      }
    }
    
      enableFilters(sheet, activeHeader.number, totalRows)
      autoSizeColumns(sheet, 12)
      
      // Single office: Create separate Inactive tab
      const inactiveSheetName = `${office.name.length > 24 ? office.name.substring(0, 24) : office.name} - Inactive`
      const inactiveSheet = workbook.addWorksheet(inactiveSheetName)
      let inactiveRow = 1
      
      inactiveSheet.addRow([`${office.name} - Inactive Inventory`])
      inactiveSheet.getRow(inactiveRow).font = { bold: true, size: 14 }
      inactiveRow += 2
      
      const inactiveHeader = inactiveSheet.addRow([
        'Status',
        'Employee Name',
        'Office Location',
        'Job Title',
        'Start Date',
        'Leave Date',
        'Request Tickets',
        'Purchase Tickets',
        'Equipments Assigned (Incl. S/N and IMEI)',
        'Provided By',
        'Notes',
      ])
      setHeaderStyle(inactiveSheet, inactiveHeader.number, 11)
      inactiveRow++
      
      const inactiveEmployees = office.employees.filter(e => e.endDate)
      let inactiveTotalRows = 0
      for (const employee of inactiveEmployees) {
        const notes = formatEmployeeNotes(employee.notes)
        
        if (!employee.equipmentAssignments || employee.equipmentAssignments.length === 0) {
          const row = inactiveSheet.addRow([
            'Inactive',
            employee.name,
            office.name,
            employee.jobTitle || '',
            formatDateOnly(employee.startDate),
            formatDateOnly(employee.endDate),
            employee.requestTicket || '',
            '',
            '',
            '',
            notes,
          ])
          
          // Apply status color
          const statusColor = getStatusColor('Inactive')
          row.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: statusColor },
          }
          
          // Apply office color
          const officeColor = getOfficeColor(office.name)
          row.getCell(3).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: officeColor },
          }
          
          if (employee.requestTicket) {
            row.getCell(7).value = createJiraLink(employee.requestTicket)
          }
          inactiveRow++
          inactiveTotalRows++
        } else {
          for (const assignment of employee.equipmentAssignments) {
            const equipmentText = formatSingleEquipment(assignment)
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Assignment rows are written sequentially so employee equipment order is stable.
            const providedBy = await getProvidedByForAssignment(assignment.id)
            const purchaseTicket = assignment.purchaseTicket || ''
            const eq = assignment.equipment
            
            const row = inactiveSheet.addRow([
              'Inactive',
              employee.name,
              office.name,
              employee.jobTitle || '',
              formatDateOnly(employee.startDate),
              formatDateOnly(employee.endDate),
              employee.requestTicket || '',
              purchaseTicket,
              equipmentText,
              providedBy,
              notes,
            ])
            
            // Apply status color
            const statusColor = getStatusColor('Inactive')
            row.getCell(1).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: statusColor },
            }
            
            // Apply office color
            const officeColor = getOfficeColor(office.name)
            row.getCell(3).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: officeColor },
            }
            
            // Apply equipment type color
            if (eq?.equipmentType?.category) {
              const eqTypeColor = getEquipmentTypeColor(eq.equipmentType.category)
              row.getCell(9).fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: eqTypeColor },
              }
            }
            
            // Apply user color for provided by
            if (providedBy) {
              const userColor = getUserColor(providedBy)
              row.getCell(10).fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: userColor },
              }
            }
            
            if (employee.requestTicket) {
              row.getCell(7).value = createJiraLink(employee.requestTicket)
            }
            
            if (purchaseTicket) {
              row.getCell(8).value = createJiraLink(purchaseTicket.toUpperCase())
            }
            
            inactiveRow++
            inactiveTotalRows++
          }
        }
      }
      
      enableFilters(inactiveSheet, inactiveHeader.number, inactiveTotalRows)
      autoSizeColumns(inactiveSheet, 12)
    } else {
      // Multiple offices: Use consolidated sheet (existing structure)
      const sheetName = office.name.length > 31 ? office.name.substring(0, 31) : office.name
      const sheet = workbook.addWorksheet(sheetName)
      currentRow = 1
      
      sheet.addRow([`${office.name} - Active Inventory`])
      sheet.getRow(currentRow).font = { bold: true, size: 14 }
      currentRow += 2
      
      const activeHeader = sheet.addRow([
        'Status',
        'Employee Name',
        'Office Location',
        'Job Title',
        'Start Date',
        'Leave Date',
        'Request Tickets',
        'Purchase Tickets',
        'Equipments Assigned (Incl. S/N and IMEI)',
        'Provided By',
        'Notes',
      ])
      setHeaderStyle(sheet, activeHeader.number, 11)
      currentRow++
      
      const activeEmployees = office.employees.filter(e => !e.endDate)
      let totalRows = 0
      for (const employee of activeEmployees) {
        const notes = formatEmployeeNotes(employee.notes)
        
        if (!employee.equipmentAssignments || employee.equipmentAssignments.length === 0) {
          const row = sheet.addRow([
            'Active',
            employee.name,
            office.name,
            employee.jobTitle || '',
            formatDateOnly(employee.startDate),
            '',
            employee.requestTicket || '',
            '',
            '',
            '',
            notes,
          ])
          
          // Apply status color
          const statusColor = getStatusColor('Active')
          row.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: statusColor },
          }
          
          // Apply office color
          const officeColor = getOfficeColor(office.name)
          row.getCell(3).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: officeColor },
          }
          
          if (employee.requestTicket) {
            row.getCell(7).value = createJiraLink(employee.requestTicket)
          }
          currentRow++
          totalRows++
        } else {
          for (const assignment of employee.equipmentAssignments) {
            const equipmentText = formatSingleEquipment(assignment)
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Assignment rows are written sequentially so employee equipment order is stable.
            const providedBy = await getProvidedByForAssignment(assignment.id)
            const purchaseTicket = assignment.purchaseTicket || ''
            
            const row = sheet.addRow([
              'Active',
              employee.name,
              office.name,
              employee.jobTitle || '',
              formatDateOnly(employee.startDate),
              '',
              employee.requestTicket || '',
              purchaseTicket,
              equipmentText,
              providedBy,
              notes,
            ])
            
            if (employee.requestTicket) {
              row.getCell(7).value = createJiraLink(employee.requestTicket)
            }
            
            if (purchaseTicket) {
              row.getCell(8).value = createJiraLink(purchaseTicket.toUpperCase())
            }
            
            currentRow++
            totalRows++
          }
        }
      }
      
      enableFilters(sheet, activeHeader.number, totalRows)
      autoSizeColumns(sheet, 12)
    }
  }
  
  // Create separate Stock Inventory tab (only for single office exports)
  if (isSingleOffice) {
    for (const office of offices) {
      const stockSheetName = `${office.name.length > 26 ? office.name.substring(0, 26) : office.name} - In Stock`
      const stockSheet = workbook.addWorksheet(stockSheetName)
    let stockRow = 1
    
    stockSheet.addRow([`${office.name} - Stock Inventory`])
    stockSheet.getRow(stockRow).font = { bold: true, size: 14 }
    stockRow += 2
    
    const stockHeader = stockSheet.addRow([
      'Equipment Type',
      'Equipment Model',
      'Quantity',
      'Purchase Tickets',
      'S/N',
      'IMEI',
      'CPU',
      'RAM',
      'STORAGE',
      'GPU',
    ])
    setHeaderStyle(stockSheet, stockHeader.number, 10)
    stockRow++
    
    const inStockEquipment = office.equipment.filter(e => e.status === 'IN_STOCK')
    
    // Group equipment by category and model
    const groupedByCategory = new Map<string, Map<string, typeof inStockEquipment>>()
    
    for (const eq of inStockEquipment) {
      const equipmentType = eq.equipmentType
      const category = equipmentType?.category || 'Other'
      const model = equipmentType?.name || 'Unknown'
      
      if (!groupedByCategory.has(category)) {
        groupedByCategory.set(category, new Map())
      }
      
      const categoryMap = groupedByCategory.get(category)!
      if (!categoryMap.has(model)) {
        categoryMap.set(model, [])
      }
      
      categoryMap.get(model)!.push(eq)
    }
    
    // Sort categories and models
    const sortedCategories = Array.from(groupedByCategory.keys()).sort()
    let totalRows = 0
    
    for (const category of sortedCategories) {
      const modelMap = groupedByCategory.get(category)!
      const sortedModels = Array.from(modelMap.keys()).sort()
      
      // Add category header row with color
      const categoryColor = getEquipmentTypeColor(category)
      const categoryRow = stockSheet.addRow([category, '', '', '', '', '', '', '', '', ''])
      categoryRow.getCell(1).font = { bold: true, size: 12 }
      categoryRow.getCell(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: categoryColor },
      }
      stockRow++
      totalRows++
      
      for (const model of sortedModels) {
        const equipmentList = modelMap.get(model)!
        const quantity = equipmentList.length
        
        // Collect all purchase tickets for this model
        const allPurchaseTickets = new Set<string>()
        for (const eq of equipmentList) {
          const purchaseTickets = eq.assignments
            ?.map(a => a.purchaseTicket)
            .filter((t): t is string => !!t)
            .map(t => t.toUpperCase()) || []
          purchaseTickets.forEach(t => allPurchaseTickets.add(t))
        }
        const purchaseTicketsStr = Array.from(allPurchaseTickets).join(', ')
        
        // Get specs from first item (assuming same model has same specs)
        const firstEq = equipmentList[0]
        const specs = getEquipmentSpecs(firstEq)
        
        // Create one row per model with quantity
        const row = stockSheet.addRow([
          '', // Category already shown in header
          model,
          quantity,
          purchaseTicketsStr,
          '', // S/N - individual items shown below
          '', // IMEI - individual items shown below
          specs.cpu,
          specs.ram,
          specs.storage,
          specs.gpu,
        ])
        
        // Apply category color to model row
        for (let col = 1; col <= 10; col++) {
          row.getCell(col).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: categoryColor },
          }
        }
        row.getCell(2).font = { bold: true }
        
        if (purchaseTicketsStr) {
          const tickets = purchaseTicketsStr.split(', ')
          const cell = row.getCell(4)
          if (tickets.length === 1) {
            cell.value = createJiraLink(tickets[0])
          }
        }
        
        stockRow++
        totalRows++
        
        // Add individual equipment items below the model summary
        for (const eq of equipmentList) {
          const itemRow = stockSheet.addRow([
            '', // Category
            '', // Model already shown in summary
            '', // Quantity already shown in summary
            '', // purchase tickets already shown in summary
            eq.serialNumber || '',
            eq.imei || '',
            '', // Specs already shown in summary
            '',
            '',
            '',
          ])
          
          // Apply lighter category color to item rows
          const lighterColor = categoryColor.replace('FF', 'E6') // Make it lighter
          for (let col = 1; col <= 10; col++) {
            itemRow.getCell(col).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: lighterColor },
            }
          }
          
          stockRow++
          totalRows++
        }
      }
    }
    
      enableFilters(stockSheet, stockHeader.number, totalRows)
      autoSizeColumns(stockSheet, 12)
    }
  }
  
  // Optional History Tabs
  if (includeEquipmentHistory) {
    const historyWorkbook = await generateInventoryChangesExport(userId)
    // Copy all sheets except Metadata
    historyWorkbook.worksheets.forEach((ws) => {
      if (ws.name !== 'Metadata') {
        const newSheet = workbook.addWorksheet(ws.name)
        ws.eachRow((row, rowNumber) => {
          if (!row.values) return
          const values: any[] = row.values as any[]
          const newRow = newSheet.addRow(values.slice(1))
          if (rowNumber === 1 && row.hasValues) {
            // Copy header style
            setHeaderStyle(newSheet, newRow.number)
          }
        })
        // Copy column widths
        ws.columns.forEach((col, idx) => {
          if (col.width) {
            newSheet.getColumn(idx + 1).width = col.width
          }
        })
      }
    })
  }
  if (includeTransferHistory) {
    const historyWorkbook = await generateTransfersExport(userId)
    historyWorkbook.worksheets.forEach((ws) => {
      if (ws.name !== 'Metadata') {
        const newSheet = workbook.addWorksheet(ws.name)
        ws.eachRow((row, rowNumber) => {
          if (!row.values) return
          const values: any[] = row.values as any[]
          const newRow = newSheet.addRow(values.slice(1))
          if (rowNumber === 1 && row.hasValues) {
            setHeaderStyle(newSheet, newRow.number)
          }
        })
        ws.columns.forEach((col, idx) => {
          if (col.width) {
            newSheet.getColumn(idx + 1).width = col.width
          }
        })
      }
    })
  }
  if (includeAssignmentsHistory) {
    const historyWorkbook = await generateAssignmentsExport(userId)
    historyWorkbook.worksheets.forEach((ws) => {
      if (ws.name !== 'Metadata') {
        const newSheet = workbook.addWorksheet(ws.name)
        ws.eachRow((row, rowNumber) => {
          if (!row.values) return
          const values: any[] = row.values as any[]
          const newRow = newSheet.addRow(values.slice(1))
          if (rowNumber === 1 && row.hasValues) {
            setHeaderStyle(newSheet, newRow.number)
          }
        })
        ws.columns.forEach((col, idx) => {
          if (col.width) {
            newSheet.getColumn(idx + 1).width = col.width
          }
        })
      }
    })
  }
  if (includeRecoveriesHistory) {
    const historyWorkbook = await generateRecoveriesExport(userId)
    historyWorkbook.worksheets.forEach((ws) => {
      if (ws.name !== 'Metadata') {
        const newSheet = workbook.addWorksheet(ws.name)
        ws.eachRow((row, rowNumber) => {
          if (!row.values) return
          const values: any[] = row.values as any[]
          const newRow = newSheet.addRow(values.slice(1))
          if (rowNumber === 1 && row.hasValues) {
            setHeaderStyle(newSheet, newRow.number)
          }
        })
        ws.columns.forEach((col, idx) => {
          if (col.width) {
            newSheet.getColumn(idx + 1).width = col.width
          }
        })
      }
    })
  }
  
  return workbook
}

// Export All Offices
export async function generateAllOfficesExport(userId?: string) {
  const workbook = new ExcelJS.Workbook()
  
  // Add metadata sheet first
  // Metadata sheet removed per user request
  
  // Fetch all offices
  const offices = await prisma.office.findMany({
    include: {
      employees: {
        include: {
          equipmentAssignments: {
            include: {
              equipment: {
                include: {
                  equipmentType: true,
                },
              },
            },
          },
          notes: {
            include: {
              user: {
                select: {
                  name: true,
                  username: true,
                },
              },
            },
          },
          office: true,
        },
      },
      equipment: {
        include: {
          equipmentType: true,
          assignments: {
            include: {
              employee: true,
            },
          },
        },
      },
    },
    orderBy: { name: 'asc' },
  })
  
  // Overview Sheet
  const overviewSheet = workbook.addWorksheet('Overview')
  let currentRow = 1
  
  overviewSheet.addRow(['StockIMS Inventory Management System - All Offices Export'])
  overviewSheet.getRow(currentRow).font = { bold: true, size: 14 }
  currentRow++
  
  // Export metadata
  const exportDate = new Date()
  const exporter = userId ? await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, username: true },
  }) : null
  
  overviewSheet.addRow(['Export Date', formatDate(exportDate)])
  if (exporter) {
    overviewSheet.addRow(['Exported By', exporter.name || exporter.username])
  }
  currentRow += exporter ? 3 : 2
  
  // Offices Statistics
  overviewSheet.addRow(['Offices Inventory Statistics'])
  overviewSheet.getRow(currentRow).font = { bold: true, size: 12 }
  currentRow++
  
  const statsHeader = overviewSheet.addRow([
    'Office Name',
    'Total Employees',
    'Active Employees',
    'Inactive Employees',
    'Total Equipment',
    'In Stock',
    'Assigned',
    'Transferred',
  ])
  setHeaderStyle(overviewSheet, statsHeader.number)
  currentRow++
  
  for (const office of offices) {
    const activeEmployees = office.employees.filter(e => !e.endDate).length
    const inactiveEmployees = office.employees.filter(e => e.endDate).length
    const inStock = office.equipment.filter(e => e.status === 'IN_STOCK').length
    const assigned = office.equipment.filter(e => e.status === 'ASSIGNED').length
    const transferred = office.equipment.filter(e => e.status === 'TRANSFERRED').length
    
    const row = overviewSheet.addRow([
      office.name,
      office.employees.length,
      activeEmployees,
      inactiveEmployees,
      office.equipment.length,
      inStock,
      assigned,
      transferred,
    ])
    
    // Apply office color to office name
    const officeColor = getOfficeColor(office.name)
    row.getCell(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: officeColor },
    }
    
    currentRow++
  }
  
  // Employee data table removed per user request
  autoSizeColumns(overviewSheet, 12)
  
  // Per-office sheets
  for (const office of offices) {
    const sheetName = office.name.length > 31 ? office.name.substring(0, 31) : office.name
    const sheet = workbook.addWorksheet(sheetName)
    currentRow = 1
    
    // Stock Inventory at the top
    sheet.addRow([`${office.name} - Stock Inventory`])
    sheet.getRow(currentRow).font = { bold: true, size: 14 }
    currentRow += 2
    
    const stockHeader = sheet.addRow([
      'Equipment Type',
      'Equipment Model',
      'Quantity',
      'Purchase Tickets',
      'S/N',
      'IMEI',
      'CPU',
      'RAM',
      'STORAGE',
      'GPU',
    ])
    setHeaderStyle(sheet, stockHeader.number, 10)
    currentRow++
    
    const inStockEquipment = office.equipment.filter(e => e.status === 'IN_STOCK')
    
    // Group equipment by category and model
    const groupedByCategory = new Map<string, Map<string, typeof inStockEquipment>>()
    
    for (const eq of inStockEquipment) {
      const equipmentType = eq.equipmentType
      const category = equipmentType?.category || 'Other'
      const model = equipmentType?.name || 'Unknown'
      
      if (!groupedByCategory.has(category)) {
        groupedByCategory.set(category, new Map())
      }
      
      const categoryMap = groupedByCategory.get(category)!
      if (!categoryMap.has(model)) {
        categoryMap.set(model, [])
      }
      
      categoryMap.get(model)!.push(eq)
    }
    
    // Sort categories and models
    const sortedCategories = Array.from(groupedByCategory.keys()).sort()
    let stockTotalRows = 0
    
    for (const category of sortedCategories) {
      const modelMap = groupedByCategory.get(category)!
      const sortedModels = Array.from(modelMap.keys()).sort()
      
      // Add category header row with color
      const categoryColor = getEquipmentTypeColor(category)
      const categoryRow = sheet.addRow([category, '', '', '', '', '', '', '', '', ''])
      categoryRow.getCell(1).font = { bold: true, size: 12 }
      categoryRow.getCell(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: categoryColor },
      }
      currentRow++
      stockTotalRows++
      
      for (const model of sortedModels) {
        const equipmentList = modelMap.get(model)!
        const quantity = equipmentList.length
        
        // Collect all purchase tickets for this model
        const allPurchaseTickets = new Set<string>()
        for (const eq of equipmentList) {
          const purchaseTickets = eq.assignments
            ?.map(a => a.purchaseTicket)
            .filter((t): t is string => !!t)
            .map(t => t.toUpperCase()) || []
          purchaseTickets.forEach(t => allPurchaseTickets.add(t))
        }
        const purchaseTicketsStr = Array.from(allPurchaseTickets).join(', ')
        
        // Get specs from first item (assuming same model has same specs)
        const firstEq = equipmentList[0]
        const specs = getEquipmentSpecs(firstEq)
        
        // Create one row per model with quantity
        const row = sheet.addRow([
          '', // Category already shown in header
          model,
          quantity,
          purchaseTicketsStr,
          '', // S/N - individual items shown below
          '', // IMEI - individual items shown below
          specs.cpu,
          specs.ram,
          specs.storage,
          specs.gpu,
        ])
        
        // Apply category color to model row
        for (let col = 1; col <= 10; col++) {
          row.getCell(col).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: categoryColor },
          }
        }
        row.getCell(2).font = { bold: true }
        
        if (purchaseTicketsStr) {
          const tickets = purchaseTicketsStr.split(', ')
          const cell = row.getCell(4)
          if (tickets.length === 1) {
            cell.value = createJiraLink(tickets[0])
          }
        }
        
        currentRow++
        stockTotalRows++
        
        // Add individual equipment items below the model summary
        for (const eq of equipmentList) {
          const itemRow = sheet.addRow([
            '', // Category
            '', // Model already shown in summary
            '', // Quantity already shown in summary
            '', // purchase tickets already shown in summary
            eq.serialNumber || '',
            eq.imei || '',
            '', // Specs already shown in summary
            '',
            '',
            '',
          ])
          
          // Apply lighter category color to item rows
          const lighterColor = categoryColor.replace('FF', 'E6') // Make it lighter
          for (let col = 1; col <= 10; col++) {
            itemRow.getCell(col).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: lighterColor },
            }
          }
          
          currentRow++
          stockTotalRows++
        }
      }
    }
    
    enableFilters(sheet, stockHeader.number, stockTotalRows)
    
    // Active Inventory
    currentRow += 2
    sheet.addRow([`${office.name} - Active Inventory`])
    sheet.getRow(currentRow).font = { bold: true, size: 14 }
    currentRow += 2
    
    const activeHeader = sheet.addRow([
      'Status',
      'Employee Name',
      'Office Location',
      'Job Title',
      'Start Date',
      'Leave Date',
      'Request Tickets',
      'Purchase Tickets',
      'Equipments Assigned (Incl. S/N and IMEI)',
      'Provided By',
      'Notes',
    ])
    setHeaderStyle(sheet, activeHeader.number)
    currentRow++
    
    const activeEmployees = office.employees.filter(e => !e.endDate)
    let totalRows = 0
    for (const employee of activeEmployees) {
      const notes = formatEmployeeNotes(employee.notes)
      
      // If employee has no equipment, create one row with empty equipment cell
        if (!employee.equipmentAssignments || employee.equipmentAssignments.length === 0) {
        const row = sheet.addRow([
          'Active',
          employee.name,
          office.name,
          employee.jobTitle || '',
          formatDateOnly(employee.startDate),
          '',
          employee.requestTicket || '',
          '',
          '',
          '',
          notes,
        ])
        
        // Apply status color
        const statusColor = getStatusColor('Active')
        row.getCell(1).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: statusColor },
        }
        
        // Apply office color
        const officeColor = getOfficeColor(office.name)
        row.getCell(3).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: officeColor },
        }
        
        if (employee.requestTicket) {
          row.getCell(7).value = createJiraLink(employee.requestTicket)
        }
        currentRow++
        totalRows++
      } else {
        // Create one row per equipment assignment
        for (const assignment of employee.equipmentAssignments) {
          const equipmentText = formatSingleEquipment(assignment)
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Assignment rows are written sequentially so employee equipment order is stable.
          const providedBy = await getProvidedByForAssignment(assignment.id)
          const purchaseTicket = assignment.purchaseTicket || ''
          const eq = assignment.equipment
          
          const row = sheet.addRow([
            'Active',
            employee.name,
            office.name,
            employee.jobTitle || '',
            formatDateOnly(employee.startDate),
            '',
            employee.requestTicket || '',
            purchaseTicket,
            equipmentText,
            providedBy,
            notes,
          ])
          
          // Apply status color
          const statusColor = getStatusColor('Active')
          row.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: statusColor },
          }
          
          // Apply office color
          const officeColor = getOfficeColor(office.name)
          row.getCell(3).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: officeColor },
          }
          
          // Apply equipment type color
          const equipmentType = eq?.equipmentType
          const equipmentCategory = equipmentType?.category
          if (equipmentCategory) {
            const eqTypeColor = getEquipmentTypeColor(equipmentCategory)
            row.getCell(9).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: eqTypeColor },
            }
          }
          
          // Apply user color for provided by
          if (providedBy) {
            const userColor = getUserColor(providedBy)
            row.getCell(10).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: userColor },
            }
          }
          
          if (employee.requestTicket) {
            row.getCell(7).value = createJiraLink(employee.requestTicket)
          }
          
          if (purchaseTicket) {
            row.getCell(8).value = createJiraLink(purchaseTicket.toUpperCase())
          }
          
          currentRow++
          totalRows++
        }
      }
    }
    
    enableFilters(sheet, activeHeader.number, totalRows)
    
    // Inactive Inventory
    currentRow += 2
    sheet.addRow([`${office.name} - Inactive Inventory`])
    sheet.getRow(currentRow).font = { bold: true, size: 14 }
    currentRow += 2
    
    const inactiveHeader = sheet.addRow([
      'Status',
      'Employee Name',
      'Office Location',
      'Job Title',
      'Start Date',
      'Leave Date',
      'Request Tickets',
      'Purchase Tickets',
      'Equipments Assigned (Incl. S/N and IMEI)',
      'Provided By',
      'Notes',
    ])
    setHeaderStyle(sheet, inactiveHeader.number, 11)
    currentRow++
    
    const inactiveEmployees = office.employees.filter(e => e.endDate)
    let inactiveTotalRows = 0
    for (const employee of inactiveEmployees) {
      const notes = formatEmployeeNotes(employee.notes)
      
      if (!employee.equipmentAssignments || employee.equipmentAssignments.length === 0) {
        const row = sheet.addRow([
          'Inactive',
          employee.name,
          office.name,
          employee.jobTitle || '',
          formatDateOnly(employee.startDate),
          formatDateOnly(employee.endDate),
          employee.requestTicket || '',
          '',
          '',
          '',
          notes,
        ])
        
        // Apply status color
        const statusColor = getStatusColor('Inactive')
        row.getCell(1).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: statusColor },
        }
        
        // Apply office color
        const officeColor = getOfficeColor(office.name)
        row.getCell(3).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: officeColor },
        }
        
        if (employee.requestTicket) {
          row.getCell(7).value = createJiraLink(employee.requestTicket)
        }
        currentRow++
        inactiveTotalRows++
      } else {
        for (const assignment of employee.equipmentAssignments) {
          const equipmentText = formatSingleEquipment(assignment)
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Assignment rows are written sequentially so employee equipment order is stable.
          const providedBy = await getProvidedByForAssignment(assignment.id)
          const purchaseTicket = assignment.purchaseTicket || ''
          const eq = assignment.equipment
          
          const row = sheet.addRow([
            'Inactive',
            employee.name,
            office.name,
            employee.jobTitle || '',
            formatDateOnly(employee.startDate),
            formatDateOnly(employee.endDate),
            employee.requestTicket || '',
            purchaseTicket,
            equipmentText,
            providedBy,
            notes,
          ])
          
          // Apply status color
          const statusColor = getStatusColor('Inactive')
          row.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: statusColor },
          }
          
          // Apply office color
          const officeColor = getOfficeColor(office.name)
          row.getCell(3).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: officeColor },
          }
          
          // Apply equipment type color
          if (eq?.equipmentType?.category) {
            const eqTypeColor = getEquipmentTypeColor(eq.equipmentType.category)
            row.getCell(9).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: eqTypeColor },
            }
          }
          
          // Apply user color for provided by
          if (providedBy) {
            const userColor = getUserColor(providedBy)
            row.getCell(10).fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: userColor },
            }
          }
          
          if (employee.requestTicket) {
            row.getCell(7).value = createJiraLink(employee.requestTicket)
          }
          
          if (purchaseTicket) {
            row.getCell(8).value = createJiraLink(purchaseTicket.toUpperCase())
          }
          
          currentRow++
          inactiveTotalRows++
        }
      }
    }
    
    enableFilters(sheet, inactiveHeader.number, inactiveTotalRows)
    // Consolidated sheet has multiple sections
    autoSizeColumns(sheet, 12)
  }
  
  return workbook
}

// Helper function to sanitize sheet name for Excel
function sanitizeSheetName(name: string): string {
  // Excel sheet names have restrictions: max 31 chars, no : \ / ? * [ ]
  let sanitized = name.replace(/[:\\\/\?\*\[\]]/g, '')
  if (sanitized.length > 31) {
    sanitized = sanitized.substring(0, 31)
  }
  return sanitized || 'Sheet'
}

// Helper function to generate Overview tab for multi-office exports
async function generateOverviewTab(
  workbook: ExcelJS.Workbook,
  offices: Array<{ id: string; name: string }>,
  stats: {
    totalEmployees?: number
    activeEmployees?: number
    inactiveEmployees?: number
    totalEquipment?: number
    assignedEquipment?: number
    inStockEquipment?: number
    totalNetworkEquipment?: number
    activeNetworkEquipment?: number
    inactiveNetworkEquipment?: number
    totalLicenses?: number
  },
  userId?: string
) {
  const overviewSheet = workbook.addWorksheet('Overview')
  
  overviewSheet.addRow(['StockIMS IMS Export Overview'])
  overviewSheet.getRow(1).font = { bold: true, size: 14 }
  overviewSheet.addRow([])
  
  overviewSheet.addRow(['Export Date', formatDateOnly(new Date())])
  overviewSheet.addRow(['Export Time', format(new Date(), 'HH:mm:ss')])
  
  if (userId) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, username: true },
      })
      if (user) {
        overviewSheet.addRow(['Exported By', user.name || user.username])
      }
    } catch {
      // Ignore
    }
  }
  
  overviewSheet.addRow([])
  overviewSheet.addRow(['Summary Statistics'])
  overviewSheet.getRow(overviewSheet.rowCount).font = { bold: true }
  overviewSheet.addRow([])
  
  if (stats.totalEmployees !== undefined) {
    overviewSheet.addRow(['Total Employees', stats.totalEmployees])
  }
  if (stats.activeEmployees !== undefined) {
    overviewSheet.addRow(['Active Employees', stats.activeEmployees])
  }
  if (stats.inactiveEmployees !== undefined) {
    overviewSheet.addRow(['Inactive Employees', stats.inactiveEmployees])
  }
  if (stats.totalEquipment !== undefined) {
    overviewSheet.addRow(['Total Equipment', stats.totalEquipment])
  }
  if (stats.assignedEquipment !== undefined) {
    overviewSheet.addRow(['Assigned Equipment', stats.assignedEquipment])
  }
  if (stats.inStockEquipment !== undefined) {
    overviewSheet.addRow(['In Stock Equipment', stats.inStockEquipment])
  }
  if (stats.totalNetworkEquipment !== undefined) {
    overviewSheet.addRow(['Total Network Equipment', stats.totalNetworkEquipment])
  }
  if (stats.activeNetworkEquipment !== undefined) {
    overviewSheet.addRow(['Active Network Equipment', stats.activeNetworkEquipment])
  }
  if (stats.inactiveNetworkEquipment !== undefined) {
    overviewSheet.addRow(['Inactive Network Equipment', stats.inactiveNetworkEquipment])
  }
  if (stats.totalLicenses !== undefined) {
    overviewSheet.addRow(['Total Licenses', stats.totalLicenses])
  }
  
  overviewSheet.addRow([])
  overviewSheet.addRow(['Offices Included'])
  overviewSheet.getRow(overviewSheet.rowCount).font = { bold: true }
  const officesHeader = overviewSheet.addRow(['Office Name'])
  setHeaderStyle(overviewSheet, officesHeader.number)
  offices.forEach(office => {
    overviewSheet.addRow([office.name])
  })
  
  autoSizeColumns(overviewSheet)
}

// Export Equipment Inventory per Office
export async function generateEquipmentInventoryPerOffice(officeId: string, userId?: string) {
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  const office = await prisma.office.findUnique({
    where: { id: officeId },
    include: {
      equipment: {
        include: {
          equipmentType: true,
          assignments: {
            include: {
              employee: true,
            },
            orderBy: { assignedDate: 'desc' },
          },
        },
        orderBy: [{ status: 'asc' }, { equipmentType: { category: 'asc' } }],
      },
    },
  })

  if (!office) {
    throw new Error('Office not found')
  }

  const sheet = workbook.addWorksheet(sanitizeSheetName(office.name))
  
  const headerRow = sheet.addRow([
    'Equipment Type',
    'Model',
    'Serial Number',
    'IMEI',
    'Status',
    'CPU',
    'RAM',
    'Storage',
    'GPU',
    'Assigned To',
    'Assigned Date',
    'Purchase Ticket',
    'Request Ticket',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const equipment of office.equipment) {
    const specs = getEquipmentSpecs(equipment)
    const assignment = equipment.assignments[0]
    
    const row = sheet.addRow([
      equipment.equipmentType.category,
      equipment.equipmentType.name,
      equipment.serialNumber || '',
      equipment.imei || '',
      getStatusLabel(equipment.status),
      specs.cpu,
      specs.ram,
      specs.storage,
      specs.gpu,
      assignment?.employee?.name || '',
      assignment ? formatDateOnly(assignment.assignedDate) : '',
      assignment?.purchaseTicket || '',
      assignment?.requestTicket || '',
    ])
    
    if (assignment?.purchaseTicket) {
      row.getCell(12).value = createJiraLink(assignment.purchaseTicket)
    }
    if (assignment?.requestTicket) {
      row.getCell(13).value = createJiraLink(assignment.requestTicket)
    }
  }

  autoSizeColumns(sheet)
  addTableFormatting(sheet, headerRow.number, office.equipment.length)
  return workbook
}

// Export Equipment Inventory for All Offices
export async function generateEquipmentInventoryAllOffices(userId?: string) {
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  const offices = await prisma.office.findMany({
    include: {
      equipment: {
        include: {
          equipmentType: true,
          assignments: {
            include: {
              employee: true,
            },
            orderBy: { assignedDate: 'desc' },
          },
        },
        orderBy: [{ status: 'asc' }, { equipmentType: { category: 'asc' } }],
      },
    },
    orderBy: { name: 'asc' },
  })

  // Generate Overview tab
  const totalEquipment = offices.reduce((sum, o) => sum + o.equipment.length, 0)
  const assignedEquipment = offices.reduce((sum, o) => 
    sum + o.equipment.filter(eq => eq.status === 'ASSIGNED').length, 0)
  const inStockEquipment = offices.reduce((sum, o) => 
    sum + o.equipment.filter(eq => eq.status === 'IN_STOCK').length, 0)
  
  await generateOverviewTab(workbook, offices, {
    totalEquipment,
    assignedEquipment,
    inStockEquipment,
  }, userId)

  // Generate sheet per office
  for (const office of offices) {
    const sheet = workbook.addWorksheet(sanitizeSheetName(office.name))
    
    const headerRow = sheet.addRow([
      'Equipment Type',
      'Model',
      'Serial Number',
      'IMEI',
      'Status',
      'CPU',
      'RAM',
      'Storage',
      'GPU',
      'Assigned To',
      'Assigned Date',
      'Purchase Ticket',
      'Request Ticket',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const equipment of office.equipment) {
      const specs = getEquipmentSpecs(equipment)
      const assignment = equipment.assignments[0]
      
      const row = sheet.addRow([
        equipment.equipmentType.category,
        equipment.equipmentType.name,
        equipment.serialNumber || '',
        equipment.imei || '',
        getStatusLabel(equipment.status),
        specs.cpu,
        specs.ram,
        specs.storage,
        specs.gpu,
        assignment?.employee?.name || '',
        assignment ? formatDateOnly(assignment.assignedDate) : '',
        assignment?.purchaseTicket || '',
        assignment?.requestTicket || '',
      ])
      
      if (assignment?.purchaseTicket) {
        row.getCell(12).value = createJiraLink(assignment.purchaseTicket)
      }
      if (assignment?.requestTicket) {
        row.getCell(13).value = createJiraLink(assignment.requestTicket)
      }
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, office.equipment.length)
  }

  return workbook
}

// Export Network Equipment per Office
export async function generateNetworkEquipmentPerOffice(officeId: string, userId?: string) {
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  const office = await prisma.office.findUnique({
    where: { id: officeId },
    include: {
      networkingEquipment: {
        include: {
          type: true,
        },
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
      },
    },
  })

  if (!office) {
    throw new Error('Office not found')
  }

  const sheet = workbook.addWorksheet(sanitizeSheetName(office.name))
  
  const headerRow = sheet.addRow([
    'Asset Tag',
    'Equipment Name',
    'Type',
    'IP Address',
    'MAC Address',
    'Model',
    'Serial Number',
    'Status',
    'Notes',
    'Created Date',
    'Last Updated',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const equipment of office.networkingEquipment) {
    sheet.addRow([
      equipment.assetTag || '',
      equipment.name,
      equipment.type.name,
      equipment.ipAddress || '',
      equipment.macAddress || '',
      equipment.model || '',
      equipment.serialNumber || '',
      equipment.status,
      equipment.notes || '',
      formatDateOnly(equipment.createdAt),
      formatDateOnly(equipment.updatedAt),
    ])
  }

  autoSizeColumns(sheet)
  addTableFormatting(sheet, headerRow.number, office.networkingEquipment.length)
  return workbook
}

// Export Network Equipment for All Offices
export async function generateNetworkEquipmentAllOffices(userId?: string) {
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  
  const offices = await prisma.office.findMany({
    include: {
      networkingEquipment: {
        include: {
          type: true,
        },
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
      },
    },
    orderBy: { name: 'asc' },
  })

  // Generate Overview tab
  const totalNetworkEquipment = offices.reduce((sum, o) => sum + o.networkingEquipment.length, 0)
  const activeNetworkEquipment = offices.reduce((sum, o) => 
    sum + o.networkingEquipment.filter(eq => eq.status === 'ACTIVE').length, 0)
  const inactiveNetworkEquipment = offices.reduce((sum, o) => 
    sum + o.networkingEquipment.filter(eq => eq.status === 'INACTIVE').length, 0)
  
  await generateOverviewTab(workbook, offices, {
    totalNetworkEquipment,
    activeNetworkEquipment,
    inactiveNetworkEquipment,
  }, userId)

  // Generate sheet per office
  for (const office of offices) {
    const sheet = workbook.addWorksheet(sanitizeSheetName(office.name))
    
    const headerRow = sheet.addRow([
      'Asset Tag',
      'Equipment Name',
      'Type',
      'IP Address',
      'MAC Address',
      'Model',
      'Serial Number',
      'Status',
      'Notes',
      'Created Date',
      'Last Updated',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const equipment of office.networkingEquipment) {
      sheet.addRow([
        equipment.assetTag || '',
        equipment.name,
        equipment.type.name,
        equipment.ipAddress || '',
        equipment.macAddress || '',
        equipment.model || '',
        equipment.serialNumber || '',
        equipment.status,
        equipment.notes || '',
        formatDateOnly(equipment.createdAt),
        formatDateOnly(equipment.updatedAt),
      ])
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, office.networkingEquipment.length)
  }

  return workbook
}

// Export Licenses with Filters
export async function generateLicensesExport(
  filters: { categoryId?: string; status?: string; assignedEmployeeId?: string; assignmentStatus?: string } & ExportDateRange,
  userId?: string
) {
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Licenses')

  const where: any = {
    ...buildDateRangeWhere('createdAt', filters),
  }
  if (filters.categoryId) {
    where.categoryId = filters.categoryId
  }
  if (filters.status) {
    where.status = filters.status
  }
  if (filters.assignedEmployeeId) {
    where.assignedEmployees = {
      some: {
        employeeId: filters.assignedEmployeeId,
      },
    }
  }

  const licenses = await prisma.license.findMany({
    where,
    include: {
      category: true,
      assignedEmployees: {
        include: {
          employee: {
            include: {
              office: true,
            },
          },
        },
      },
    },
    orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
  })

  // Filter by assignment status after fetching (since we need to check assignedEmployees count)
  let filteredLicenses = licenses
  if (filters.assignmentStatus === 'assigned') {
    filteredLicenses = licenses.filter(license => license.assignedEmployees.length > 0)
  } else if (filters.assignmentStatus === 'inStock') {
    filteredLicenses = licenses.filter(license => license.assignedEmployees.length === 0)
  }

  const headerRow = sheet.addRow([
    'License Name',
    'Category',
    'License Key',
    'Purchase Date',
    'Expiration Date',
    'Status',
    'Assigned Employees',
    'Assigned Offices',
    'Created Date',
    'Last Updated',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const license of filteredLicenses) {
    const assignedEmployees = license.assignedEmployees.map(la => la.employee.name).join(', ')
    const assignedOffices = [...new Set(license.assignedEmployees.map(la => la.employee.office.name))].join(', ')
    
    sheet.addRow([
      license.name,
      license.category.name,
      license.licenseKey || '',
      license.purchaseDate ? formatDateOnly(license.purchaseDate) : '',
      license.expirationDate ? formatDateOnly(license.expirationDate) : '',
      license.status,
      assignedEmployees || 'Unassigned',
      assignedOffices || 'Unassigned',
      formatDateOnly(license.createdAt),
      formatDateOnly(license.updatedAt),
    ])
  }

  autoSizeColumns(sheet)
  addTableFormatting(sheet, headerRow.number, filteredLicenses.length)
  return workbook
}

function parseAuditDetailsForExport(details: string | null) {
  if (!details) return {} as Record<string, any>
  try {
    const parsed = JSON.parse(details)
    return parsed && typeof parsed === 'object' ? parsed as Record<string, any> : {}
  } catch {
    return { summary: details }
  }
}

function humanizeAuditDetails(details: Record<string, any>) {
  if (typeof details.summary === 'string' && details.summary.trim()) return details.summary.trim()
  const readableKeys = [
    ['equipmentName', 'Equipment'],
    ['equipmentTypeName', 'Product'],
    ['employeeName', 'Employee'],
    ['fromEmployeeName', 'From employee'],
    ['toEmployeeName', 'To employee'],
    ['officeName', 'Office'],
    ['fromOfficeName', 'From office'],
    ['toOfficeName', 'To office'],
    ['destinationName', 'Destination'],
    ['serialNumber', 'Serial'],
    ['assetTag', 'Asset tag'],
    ['oldStatus', 'Previous status'],
    ['newStatus', 'New status'],
    ['connectionType', 'Connection'],
  ] as const
  const parts = readableKeys.flatMap(([key, label]) => {
    const value = details[key]
    return typeof value === 'string' && value.trim() ? [`${label}: ${value.trim()}`] : []
  })
  return parts.join(' • ') || 'Recorded inventory change'
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE: 'Created', UPDATE: 'Updated', DELETE: 'Deleted', ASSIGN: 'Assigned',
  UNASSIGN: 'Unassigned', TRANSFER: 'Transferred', RECOVER: 'Recovered',
  LOGIN: 'Logged In', LOGIN_FAILED: 'Login Failed', LOGOUT: 'Logged Out',
  VERIFY: 'Verified', RESTORE: 'Restored', MOVE: 'Moved', TRACK: 'Started Tracking',
  UNTRACK: 'Stopped Tracking', SECURITY_UPDATE: 'Security Updated',
}

function getAuditDisplayAction(action: string, details: Record<string, any>) {
  const displayAction = action === 'LOGIN' && details.success === false ? 'LOGIN_FAILED' : action
  return AUDIT_ACTION_LABELS[displayAction] || displayAction.replace(/_/g, ' ')
}

async function getAuditExportDetails(log: {
  action: string
  entity: string
  entityId: string | null
  details: string | null
}) {
  const details = parseAuditDetailsForExport(log.details)

  if (log.entity === 'User') {
    if (log.action === 'LOGIN' && details.success === false) {
      return `Failed login for ${details.username || 'unknown user'}${details.reason ? `: ${details.reason}` : ''}`
    }
    if (log.action === 'LOGIN') return 'Logged in'
    if (log.action === 'LOGOUT') return 'Logged out'
    if (log.action === 'DELETE') {
      const deletedName = details.targetUserName || details.userName || details.name || 'Unknown user'
      return `Deleted user account: ${deletedName}${details.targetUsername ? ` (@${details.targetUsername})` : ''}`
    }
    if (log.action === 'CREATE' || log.action === 'UPDATE') {
      const user = log.entityId
        ? await prisma.user.findUnique({ where: { id: log.entityId }, select: { name: true, username: true } })
        : null
      const userName = details.name || details.userName || user?.name || user?.username || 'Unknown user'
      return log.action === 'CREATE' ? `Created user: ${userName}` : `Updated user: ${userName}`
    }
  }

  if (log.entity === 'Equipment' && log.action === 'CREATE' && !details.integration && !details.qrMode) {
    const equipment = log.entityId
      ? await prisma.equipment.findUnique({
          where: { id: log.entityId },
          select: { equipmentType: { select: { name: true } }, office: { select: { name: true } } },
        })
      : null
    const productName = equipment?.equipmentType.name || details.equipmentTypeName || details.equipmentName || 'Equipment'
    const officeName = equipment?.office.name || details.officeName || 'Unknown Office'
    return `Added ${productName} to ${officeName} Inventory`
  }

  const readable = humanizeAuditDetails(details)
  if (readable !== 'Recorded inventory change') return readable

  const subject = details.name || details.productName || details.employeeName || details.equipmentName
  const verb = AUDIT_ACTION_LABELS[log.action] || log.action.replace(/_/g, ' ')
  return `${verb} ${subject || log.entity}`
}

// Export Reports Data (selectable report types)
async function addReportsDataSheets(
  workbook: ExcelJS.Workbook,
  selectedReports: {
    assignments?: boolean
    inventoryChanges?: boolean
    transfers?: boolean
    recoveries?: boolean
    onboards?: boolean
    offboards?: boolean
  },
  dateRange: ExportDateRange = {},
  officeIds?: string[],
) {
  const officeScope = officeIds?.length ? { officeId: { in: officeIds } } : {}
  const scopedOffices = officeIds?.length
    ? await prisma.office.findMany({ where: { id: { in: officeIds } }, select: { name: true } })
    : []
  const scopedOfficeNames = scopedOffices.map((office) => office.name.toLowerCase())
  const scopedEquipmentIds = officeIds?.length
    ? await prisma.equipment.findMany({ where: officeScope, select: { id: true } }).then((items) => items.map((item) => item.id))
    : []
  const matchesOfficeScope = (log: { entityId: string | null; details: string | null }) => {
    if (!officeIds?.length) return true
    if (log.entityId && scopedEquipmentIds.includes(log.entityId)) return true
    const details = (log.details || '').toLowerCase()
    return officeIds.some((officeId) => details.includes(officeId.toLowerCase()))
      || scopedOfficeNames.some((officeName) => details.includes(officeName))
  }

  if (selectedReports.assignments) {
    const assignments = await prisma.equipmentAssignment.findMany({
      where: {
        ...buildDateRangeWhere('assignedDate', dateRange),
        ...(officeIds?.length ? { employee: officeScope } : {}),
      },
      include: {
        equipment: {
          include: {
            equipmentType: true,
            office: true,
          },
        },
        employee: {
          include: { office: true },
        },
      },
      orderBy: { assignedDate: 'desc' },
    })

    const sheet = workbook.addWorksheet('Assignments History')
    const headerRow = sheet.addRow([
      'Assignment Date',
      'Employee Name',
      'Employee Office',
      'Equipment Type',
      'Model',
      'Serial Number',
      'IMEI',
      'Equipment Office',
      'Purchase Ticket',
      'Request Ticket',
      'Notes',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const assignment of assignments) {
      const row = sheet.addRow([
        formatDateOnly(assignment.assignedDate),
        assignment.employee.name,
        assignment.employee.office.name,
        assignment.equipment.equipmentType.category,
        assignment.equipment.equipmentType.name,
        assignment.equipment.serialNumber || '',
        assignment.equipment.imei || '',
        assignment.equipment.office.name,
        assignment.purchaseTicket || '',
        assignment.requestTicket || '',
        assignment.notes || '',
      ])
      
      if (assignment.purchaseTicket) {
        row.getCell(9).value = createJiraLink(assignment.purchaseTicket)
      }
      if (assignment.requestTicket) {
        row.getCell(10).value = createJiraLink(assignment.requestTicket)
      }
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, assignments.length)
  }

  if (selectedReports.inventoryChanges) {
    const allLogs = await prisma.auditLog.findMany({
      where: {
        OR: [
          { entity: 'Equipment', action: { in: ['CREATE', 'UPDATE', 'DELETE', 'ASSIGN', 'TRANSFER', 'RECOVER'] } },
          { entity: 'Assignment', action: 'ASSIGN' },
          { entity: 'Transfer' },
        ],
        ...buildDateRangeWhere('createdAt', dateRange),
      },
      include: {
        user: {
          select: { name: true, username: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
    const logs = allLogs.filter(matchesOfficeScope)

    const sheet = workbook.addWorksheet('Inventory Changes')
    const headerRow = sheet.addRow([
      'Date & Time',
      'Action',
      'Office',
      'User',
      'Equipment / Product',
      'Serial / Asset Tag',
      'Details',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const log of logs) {
      const details = parseAuditDetailsForExport(log.details)
      const office = details.officeName || details.toOfficeName || details.fromOfficeName || details.destinationName || ''
      const equipment = details.equipmentName || details.equipmentTypeName || details.model || details.name || ''
      const identifier = details.serialNumber || details.assetTag || details.imei || ''

      sheet.addRow([
        formatDate(log.createdAt),
        log.action,
        office,
        getAuditActorName(log),
        equipment,
        identifier,
        humanizeAuditDetails(details),
      ])
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, logs.length)
  }

  if (selectedReports.transfers) {
    const transfers = await prisma.equipmentTransfer.findMany({
      where: {
        ...buildDateRangeWhere('transferDate', dateRange),
        ...(officeIds?.length
          ? { OR: [{ fromEmployee: officeScope }, { toEmployee: officeScope }] }
          : {}),
      },
      include: {
        equipment: {
          include: {
            equipmentType: true,
          },
        },
        fromEmployee: {
          include: { office: true },
        },
        toEmployee: {
          include: { office: true },
        },
      },
      orderBy: { transferDate: 'desc' },
    })

    const sheet = workbook.addWorksheet('Transfer History')
    const headerRow = sheet.addRow([
      'Transfer Date',
      'Equipment Type',
      'Model',
      'Serial Number',
      'IMEI',
      'From Employee',
      'From Office',
      'To Employee',
      'To Office',
      'Notes',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const transfer of transfers) {
      sheet.addRow([
        formatDateOnly(transfer.transferDate),
        transfer.equipment.equipmentType.category,
        transfer.equipment.equipmentType.name,
        transfer.equipment.serialNumber || '',
        transfer.equipment.imei || '',
        transfer.fromEmployee.name,
        transfer.fromEmployee.office.name,
        transfer.toEmployee.name,
        transfer.toEmployee.office.name,
        transfer.notes || '',
      ])
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, transfers.length)
  }

  if (selectedReports.recoveries) {
    const allLogs = await prisma.auditLog.findMany({
      where: {
        entity: 'Equipment',
        action: 'RECOVER',
        ...buildDateRangeWhere('createdAt', dateRange),
      },
      include: {
        user: {
          select: { name: true, username: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
    const logs = allLogs.filter(matchesOfficeScope)

    const sheet = workbook.addWorksheet('Recovery History')
    const headerRow = sheet.addRow([
      'Recovery Date',
      'Recovered By',
      'Employee',
      'From Office',
      'Destination',
      'Equipment',
      'Asset Tag',
      'Serial Number',
      'Recovery Type',
      'Offboarding Ticket',
      'Notes',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const log of logs) {
      const details = parseAuditDetailsForExport(log.details)

      sheet.addRow([
        formatDate(log.createdAt),
        getAuditActorName(log),
        String(details.fromEmployeeName || details.employeeName || ''),
        String(details.fromOfficeName || ''),
        String(details.destinationName || details.toEmployeeName || details.toOfficeName || ''),
        String(details.equipmentTypeName || details.equipmentName || ''),
        String(details.assetTag || ''),
        String(details.serialNumber || ''),
        String(details.recoveryType || ''),
        String(details.offboardingTicket || details.ticket || ''),
        String(details.notes || details.note || ''),
      ])
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, logs.length)
  }

  if (selectedReports.onboards) {
    const employees = await prisma.employee.findMany({
      where: { ...buildDateRangeWhere('startDate', dateRange), ...officeScope },
      include: { office: true },
      orderBy: { startDate: 'desc' },
    })

    const sheet = workbook.addWorksheet('Onboards History')
    const headerRow = sheet.addRow([
      'Start Date',
      'Employee Name',
      'Office',
      'Role',
      'Entity',
      'Remote Work',
      'Onboarding Ticket',
      'Status',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const employee of employees) {
      const row = sheet.addRow([
        formatDateOnly(employee.startDate),
        employee.name,
        employee.office.name,
        employee.jobTitle,
        employee.entity || '',
        employee.remoteWork || '',
        employee.requestTicket || '',
        employee.endDate ? 'Offboarded' : 'Active',
      ])
      if (employee.requestTicket) {
        row.getCell(7).value = createJiraLink(employee.requestTicket)
      }
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, employees.length)
  }

  if (selectedReports.offboards) {
    const employees = await prisma.employee.findMany({
      where: {
        ...officeScope,
        endDate: {
          not: null,
          ...(buildDateRangeWhere('endDate', dateRange).endDate || {}),
        },
      },
      include: { office: true },
      orderBy: { endDate: 'desc' },
    })

    const sheet = workbook.addWorksheet('Offboards History')
    const headerRow = sheet.addRow([
      'End Date',
      'Employee Name',
      'Office',
      'Role',
      'Entity',
      'Start Date',
      'Offboarding Ticket',
      'Status',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const employee of employees) {
      const row = sheet.addRow([
        formatDateOnly(employee.endDate),
        employee.name,
        employee.office.name,
        employee.jobTitle,
        employee.entity || '',
        formatDateOnly(employee.startDate),
        employee.offboardingTicket || '',
        'Offboarded',
      ])
      if (employee.offboardingTicket) {
        row.getCell(7).value = createJiraLink(employee.offboardingTicket)
      }
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, employees.length)
  }

}

export async function generateReportsDataExport(
  selectedReports: {
    assignments?: boolean
    inventoryChanges?: boolean
    transfers?: boolean
    recoveries?: boolean
    onboards?: boolean
    offboards?: boolean
  },
  dateRange: ExportDateRange = {},
  userId?: string
) {
  await initJiraConfig()
  const workbook = new ExcelJS.Workbook()
  await addReportsDataSheets(workbook, selectedReports, dateRange)
  return workbook
}

// Export Audit Log
export async function generateAuditLogExport(
  userId?: string,
  filters: ExportDateRange & { action?: string; entity?: string; actorOrTarget?: string } = {},
) {
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Audit Log')

  const where: any = {
    ...buildDateRangeWhere('createdAt', filters),
  }
  if (filters.action) {
    where.action = filters.action
  }
  if (filters.entity) {
    where.entity = filters.entity
  }
  if (filters.actorOrTarget) {
    const query = filters.actorOrTarget
    where.OR = [
      { entityId: { contains: query, mode: 'insensitive' } },
      { details: { contains: query, mode: 'insensitive' } },
      { user: { name: { contains: query, mode: 'insensitive' } } },
      { user: { username: { contains: query, mode: 'insensitive' } } },
    ]
  }

  const logs = await prisma.auditLog.findMany({
    where,
    include: {
      user: {
        select: { name: true, username: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  const headerRow = sheet.addRow(['Date & Time', 'Actor', 'Action', 'Entity', 'Details'])
  setHeaderStyle(sheet, headerRow.number)

  const exportRows = await Promise.all(logs.map(async (log) => ({
    log,
    parsedDetails: parseAuditDetailsForExport(log.details),
    details: await getAuditExportDetails(log),
  })))
  for (const { log, parsedDetails, details } of exportRows) {
    sheet.addRow([
      formatDate(log.createdAt),
      getAuditActorName(log),
      getAuditDisplayAction(log.action, parsedDetails),
      log.entity,
      details,
    ])
  }

  autoSizeColumns(sheet)
  sheet.getColumn(1).width = Math.max(sheet.getColumn(1).width || 0, 22)
  sheet.getColumn(2).width = Math.max(sheet.getColumn(2).width || 0, 24)
  sheet.getColumn(3).width = Math.max(sheet.getColumn(3).width || 0, 20)
  sheet.getColumn(4).width = Math.max(sheet.getColumn(4).width || 0, 22)
  sheet.getColumn(5).width = Math.min(Math.max(sheet.getColumn(5).width || 0, 48), 80)
  addTableFormatting(sheet, headerRow.number, logs.length)
  return workbook
}

async function addAccessoriesSheet(workbook: ExcelJS.Workbook, sheetName: string, where: any = {}) {
  const accessories = await prisma.inventoryAccessory.findMany({
    where,
    include: {
      office: true,
      assignments: {
        where: { returnedAt: null },
        include: {
          employee: {
            include: { office: true },
          },
        },
      },
    },
    orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
  })

  const sheet = workbook.addWorksheet(sanitizeSheetName(sheetName))
  const headerRow = sheet.addRow([
    'Name',
    'Category',
    'Asset Tag',
    'Serial Number',
    'Status',
    'Office',
    'Assigned To',
    'Assigned Employee Office',
    'Notes',
    'Created',
    'Last Updated',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const item of accessories) {
    const assignment = item.assignments[0]
    sheet.addRow([
      item.name,
      item.category || '',
      item.assetTag || '',
      item.serialNumber || '',
      item.status,
      item.office.name,
      assignment?.employee?.name || '',
      assignment?.employee?.office?.name || '',
      item.notes || '',
      formatDateOnly(item.createdAt),
      formatDateOnly(item.updatedAt),
    ])
  }

  autoSizeColumns(sheet)
  addTableFormatting(sheet, headerRow.number, accessories.length)
}

async function addConsumablesSheet(workbook: ExcelJS.Workbook, sheetName: string, where: any = {}) {
  const consumables = await prisma.inventoryConsumable.findMany({
    where,
    include: {
      office: true,
    },
    orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
  })

  const sheet = workbook.addWorksheet(sanitizeSheetName(sheetName))
  const headerRow = sheet.addRow([
    'Name',
    'Category',
    'Office',
    'Quantity',
    'Minimum Stock',
    'Unit',
    'Stock State',
    'Notes',
    'Created',
    'Last Updated',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const item of consumables) {
    sheet.addRow([
      item.name,
      item.category || '',
      item.office.name,
      item.quantity,
      item.minimumStock,
      item.unit || '',
      item.quantity <= item.minimumStock ? 'Low Stock' : 'OK',
      item.notes || '',
      formatDateOnly(item.createdAt),
      formatDateOnly(item.updatedAt),
    ])
  }

  autoSizeColumns(sheet)
  addTableFormatting(sheet, headerRow.number, consumables.length)
}

async function addComponentsSheet(workbook: ExcelJS.Workbook, sheetName: string, where: any = {}) {
  const components = await prisma.inventoryComponent.findMany({
    where,
    include: {
      office: true,
      installedEquipment: {
        include: {
          equipmentType: true,
        },
      },
    },
    orderBy: [{ office: { name: 'asc' } }, { componentType: 'asc' }, { name: 'asc' }],
  })

  const sheet = workbook.addWorksheet(sanitizeSheetName(sheetName))
  const headerRow = sheet.addRow([
    'Name',
    'Component Type',
    'Asset Tag',
    'Serial Number',
    'Specs',
    'Status',
    'Office',
    'Installed Equipment',
    'Installed Equipment Type',
    'Installed At',
    'Notes',
    'Created',
    'Last Updated',
  ])
  setHeaderStyle(sheet, headerRow.number)

  for (const item of components) {
    sheet.addRow([
      item.name,
      item.componentType,
      item.assetTag || '',
      item.serialNumber || '',
      item.specs || '',
      item.status,
      item.office.name,
      item.installedEquipment?.assetTag || item.installedEquipment?.serialNumber || '',
      item.installedEquipment?.equipmentType?.name || '',
      formatDateOnly(item.installedAt),
      item.notes || '',
      formatDateOnly(item.createdAt),
      formatDateOnly(item.updatedAt),
    ])
  }

  autoSizeColumns(sheet)
  addTableFormatting(sheet, headerRow.number, components.length)
}

// Custom Export Per Office
async function generateCustomExportPerOffice(
  officeId: string,
  options: {
    activeEmployees?: boolean
    inactiveEmployees?: boolean
    equipment?: boolean
    network?: boolean
    licenses?: boolean
    accessories?: boolean
    consumables?: boolean
    components?: boolean
    history?: boolean
    startDate?: string
    endDate?: string
  },
  userId?: string
) {
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  const office = await prisma.office.findUnique({
    where: { id: officeId },
  })

  if (!office) {
    throw new Error('Office not found')
  }

  // Generate Overview tab
  const stats: any = {}
  
  if (options.activeEmployees || options.inactiveEmployees) {
    const [activeCount, inactiveCount] = await Promise.all([
      options.activeEmployees
        ? prisma.employee.count({ where: { officeId, endDate: null } })
        : Promise.resolve(0),
      options.inactiveEmployees
        ? prisma.employee.count({ where: { officeId, endDate: { not: null } } })
        : Promise.resolve(0),
    ])
    stats.activeEmployees = activeCount
    stats.inactiveEmployees = inactiveCount
    stats.totalEmployees = activeCount + inactiveCount
  }
  
  if (options.equipment) {
    const [total, assigned, inStock] = await Promise.all([
      prisma.equipment.count({ where: { officeId } }),
      prisma.equipment.count({ where: { officeId, status: 'ASSIGNED' } }),
      prisma.equipment.count({ where: { officeId, status: 'IN_STOCK' } }),
    ])
    stats.totalEquipment = total
    stats.assignedEquipment = assigned
    stats.inStockEquipment = inStock
  }
  
  if (options.network) {
    const [total, active, inactive] = await Promise.all([
      prisma.networkingEquipment.count({ where: { officeId } }),
      prisma.networkingEquipment.count({ where: { officeId, status: 'ACTIVE' } }),
      prisma.networkingEquipment.count({ where: { officeId, status: 'INACTIVE' } }),
    ])
    stats.totalNetworkEquipment = total
    stats.activeNetworkEquipment = active
    stats.inactiveNetworkEquipment = inactive
  }
  
  if (options.licenses) {
    const total = await prisma.license.count()
    stats.totalLicenses = total
  }

  if (options.accessories) {
    stats.totalAccessories = await prisma.inventoryAccessory.count({ where: { officeId } })
  }
  if (options.consumables) {
    stats.totalConsumables = await prisma.inventoryConsumable.count({ where: { officeId } })
  }
  if (options.components) {
    stats.totalComponents = await prisma.inventoryComponent.count({ where: { officeId } })
  }

  await generateOverviewTab(workbook, [office], stats, userId)

  // Generate sheets based on options
  if (options.activeEmployees) {
    const employees = await prisma.employee.findMany({
      where: { officeId, endDate: null },
      include: {
        office: true,
        equipmentAssignments: {
          include: {
            equipment: {
              include: {
                equipmentType: true,
              },
            },
          },
        },
      },
    })

    const sheet = workbook.addWorksheet('Active Employees')
    const headerRow = sheet.addRow([
      'Employee Name',
      'Office',
      'Start Date',
      'Request Ticket',
      'Equipment Count',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const employee of employees) {
      const row = sheet.addRow([
        employee.name,
        employee.office.name,
        formatDateOnly(employee.startDate),
        employee.requestTicket || '',
        employee.equipmentAssignments.length,
      ])
      if (employee.requestTicket) {
        row.getCell(4).value = createJiraLink(employee.requestTicket)
      }
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, employees.length)
  }

  if (options.inactiveEmployees) {
    const employees = await prisma.employee.findMany({
      where: { officeId, endDate: { not: null } },
      include: {
        office: true,
      },
    })

    const sheet = workbook.addWorksheet('Inactive Employees')
    const headerRow = sheet.addRow([
      'Employee Name',
      'Office',
      'Start Date',
      'End Date',
      'Request Ticket',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const employee of employees) {
      const row = sheet.addRow([
        employee.name,
        employee.office.name,
        formatDateOnly(employee.startDate),
        formatDateOnly(employee.endDate),
        employee.requestTicket || '',
      ])
      if (employee.requestTicket) {
        row.getCell(5).value = createJiraLink(employee.requestTicket)
      }
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, employees.length)
  }

  if (options.equipment) {
    const equipment = await prisma.equipment.findMany({
      where: { officeId },
      include: {
        equipmentType: true,
        assignments: {
          include: {
            employee: true,
          },
          orderBy: { assignedDate: 'desc' },
        },
      },
    })

    const sheet = workbook.addWorksheet('Equipment Inventory')
    const headerRow = sheet.addRow([
      'Equipment Type',
      'Model',
      'Serial Number',
      'IMEI',
      'Status',
      'Assigned To',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const eq of equipment) {
      sheet.addRow([
        eq.equipmentType.category,
        eq.equipmentType.name,
        eq.serialNumber || '',
        eq.imei || '',
        getStatusLabel(eq.status),
        eq.assignments[0]?.employee?.name || '',
      ])
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, equipment.length)
  }

  if (options.network) {
    const networkEquipment = await prisma.networkingEquipment.findMany({
      where: { officeId },
      include: {
        type: true,
      },
    })

    const sheet = workbook.addWorksheet('Network Equipment')
    const headerRow = sheet.addRow([
      'Asset Tag',
      'Equipment Name',
      'Type',
      'IP Address',
      'MAC Address',
      'Status',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const eq of networkEquipment) {
      sheet.addRow([
        eq.assetTag || '',
        eq.name,
        eq.type.name,
        eq.ipAddress || '',
        eq.macAddress || '',
        eq.status,
      ])
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, networkEquipment.length)
  }

  if (options.licenses) {
    const licenses = await prisma.license.findMany({
      include: {
        category: true,
        assignedEmployees: {
          include: {
            employee: {
              include: { office: true },
            },
          },
        },
      },
    })

    const sheet = workbook.addWorksheet('Licenses')
    const headerRow = sheet.addRow([
      'License Name',
      'Category',
      'Status',
      'Assigned Employees',
    ])
    setHeaderStyle(sheet, headerRow.number)

    for (const license of licenses) {
      const assignedEmployees = license.assignedEmployees
        .reduce<string[]>((names, licenseAssignment) => {
          if (licenseAssignment.employee.officeId === officeId) {
            names.push(licenseAssignment.employee.name)
          }
          return names
        }, [])
        .join(', ')
      
      sheet.addRow([
        license.name,
        license.category.name,
        license.status,
        assignedEmployees || 'Unassigned',
      ])
    }

    autoSizeColumns(sheet)
    addTableFormatting(sheet, headerRow.number, licenses.length)
  }

  const dateRange = { startDate: options.startDate, endDate: options.endDate }
  if (options.accessories) {
    await addAccessoriesSheet(workbook, 'Accessories', {
      officeId,
      ...buildDateRangeWhere('createdAt', dateRange),
    })
  }
  if (options.consumables) {
    await addConsumablesSheet(workbook, 'Consumables', {
      officeId,
      ...buildDateRangeWhere('createdAt', dateRange),
    })
  }
  if (options.components) {
    await addComponentsSheet(workbook, 'Components', {
      officeId,
      ...buildDateRangeWhere('createdAt', dateRange),
    })
  }

  if (options.history) {
    // Add history sheets (assignments, transfers, recoveries, inventory changes)
    // This is a simplified version - you can expand based on existing functions
  }

  return workbook
}

// Custom Export for All Offices
async function generateCustomExportAllOfficesLegacy(
  options: {
    activeEmployees?: boolean
    inactiveEmployees?: boolean
    equipment?: boolean
    network?: boolean
    licenses?: boolean
    accessories?: boolean
    consumables?: boolean
    components?: boolean
    history?: boolean
    startDate?: string
    endDate?: string
  },
  userId?: string
) {
  await initJiraConfig()
  
  const workbook = new ExcelJS.Workbook()
  const offices = await prisma.office.findMany({
    orderBy: { name: 'asc' },
  })

  // Generate Overview tab
  const stats: any = {}
  
  if (options.activeEmployees || options.inactiveEmployees) {
    const [activeCount, inactiveCount] = await Promise.all([
      options.activeEmployees
        ? prisma.employee.count({ where: { endDate: null } })
        : Promise.resolve(0),
      options.inactiveEmployees
        ? prisma.employee.count({ where: { endDate: { not: null } } })
        : Promise.resolve(0),
    ])
    stats.activeEmployees = activeCount
    stats.inactiveEmployees = inactiveCount
    stats.totalEmployees = activeCount + inactiveCount
  }
  
  if (options.equipment) {
    const [total, assigned, inStock] = await Promise.all([
      prisma.equipment.count(),
      prisma.equipment.count({ where: { status: 'ASSIGNED' } }),
      prisma.equipment.count({ where: { status: 'IN_STOCK' } }),
    ])
    stats.totalEquipment = total
    stats.assignedEquipment = assigned
    stats.inStockEquipment = inStock
  }
  
  if (options.network) {
    const [total, active, inactive] = await Promise.all([
      prisma.networkingEquipment.count(),
      prisma.networkingEquipment.count({ where: { status: 'ACTIVE' } }),
      prisma.networkingEquipment.count({ where: { status: 'INACTIVE' } }),
    ])
    stats.totalNetworkEquipment = total
    stats.activeNetworkEquipment = active
    stats.inactiveNetworkEquipment = inactive
  }
  
  if (options.licenses) {
    const total = await prisma.license.count()
    stats.totalLicenses = total
  }

  if (options.accessories) {
    stats.totalAccessories = await prisma.inventoryAccessory.count()
  }
  if (options.consumables) {
    stats.totalConsumables = await prisma.inventoryConsumable.count()
  }
  if (options.components) {
    stats.totalComponents = await prisma.inventoryComponent.count()
  }

  await generateOverviewTab(workbook, offices, stats, userId)

  // Generate sheets per office with all selected data types horizontally
  for (const office of offices) {
    const sheet = workbook.addWorksheet(sanitizeSheetName(office.name))
    let currentColumn = 1
    const emptyColumns = 4

    // Helper function to add empty columns
    const addEmptyColumns = (row: ExcelJS.Row, startCol: number, count: number) => {
      for (let i = 0; i < count; i++) {
        row.getCell(startCol + i).value = ''
      }
    }

    // Helper function to get max rows needed across all sections
    const getMaxRows = async () => {
      const counts: number[] = []
      
      if (options.activeEmployees) {
        const count = await prisma.employee.count({ where: { officeId: office.id, endDate: null } })
        counts.push(count + 1) // +1 for header
      }
      if (options.inactiveEmployees) {
        const count = await prisma.employee.count({ where: { officeId: office.id, endDate: { not: null } } })
        counts.push(count + 1)
      }
      if (options.equipment) {
        const count = await prisma.equipment.count({ where: { officeId: office.id } })
        counts.push(count + 1)
      }
      if (options.network) {
        const count = await prisma.networkingEquipment.count({ where: { officeId: office.id } })
        counts.push(count + 1)
      }
      if (options.licenses) {
        const licenses = await prisma.license.findMany({
          include: {
            assignedEmployees: {
              include: {
                employee: {
                  include: { office: true },
                },
              },
            },
          },
        })
        const officeId = office.id
        const officeLicenses = licenses.filter(l =>
          l.assignedEmployees.some(({ employee: { officeId: employeeOfficeId } }) => employeeOfficeId === officeId)
        )
        counts.push(officeLicenses.length + 1)
      }
      if (options.history) {
        // History sections will be added separately
        counts.push(1)
      }
      
      return Math.max(...counts, 1)
    }

    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each office section computes layout height before mutating its Excel columns.
    const maxRows = await getMaxRows()

    // Active Employees Section
    if (options.activeEmployees) {
      const employees = await prisma.employee.findMany({
        where: { officeId: office.id, endDate: null },
        include: {
          office: true,
          equipmentAssignments: {
            include: {
              equipment: {
                include: {
                  equipmentType: true,
                },
              },
            },
          },
        },
        orderBy: { name: 'asc' },
      })

      const headers = ['Employee Name', 'Start Date', 'Request Ticket', 'Equipment Count']
      const headerRow = sheet.getRow(1)
      headers.forEach((header, idx) => {
        const cell = headerRow.getCell(currentColumn + idx)
        cell.value = header
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1F2937' },
        }
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      })

      employees.forEach((employee, rowIdx) => {
        const row = sheet.getRow(rowIdx + 2)
        const rowData = [
          employee.name,
          formatDateOnly(employee.startDate),
          employee.requestTicket || '',
          employee.equipmentAssignments.length,
        ]
        rowData.forEach((value, idx) => {
          const cell = row.getCell(currentColumn + idx)
          cell.value = value
          if (idx === 2 && employee.requestTicket) {
            cell.value = createJiraLink(employee.requestTicket)
          }
        })
      })

      currentColumn += headers.length + emptyColumns
    }

    // Inactive Employees Section
    if (options.inactiveEmployees) {
      const employees = await prisma.employee.findMany({
        where: { officeId: office.id, endDate: { not: null } },
        include: {
          office: true,
        },
        orderBy: { name: 'asc' },
      })

      const headers = ['Employee Name', 'Start Date', 'End Date', 'Request Ticket']
      const headerRow = sheet.getRow(1)
      headers.forEach((header, idx) => {
        const cell = headerRow.getCell(currentColumn + idx)
        cell.value = header
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1F2937' },
        }
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      })

      employees.forEach((employee, rowIdx) => {
        const row = sheet.getRow(rowIdx + 2)
        const rowData = [
          employee.name,
          formatDateOnly(employee.startDate),
          formatDateOnly(employee.endDate),
          employee.requestTicket || '',
        ]
        rowData.forEach((value, idx) => {
          const cell = row.getCell(currentColumn + idx)
          cell.value = value
          if (idx === 3 && employee.requestTicket) {
            cell.value = createJiraLink(employee.requestTicket)
          }
        })
      })

      currentColumn += headers.length + emptyColumns
    }

    // Equipment Inventory Section
    if (options.equipment) {
      const equipment = await prisma.equipment.findMany({
        where: { officeId: office.id },
        include: {
          equipmentType: true,
          assignments: {
            include: {
              employee: true,
            },
            orderBy: { assignedDate: 'desc' },
          },
        },
        orderBy: [{ status: 'asc' }, { equipmentType: { category: 'asc' } }],
      })

      const headers = ['Equipment Type', 'Model', 'Serial Number', 'IMEI', 'Status', 'Assigned To']
      const headerRow = sheet.getRow(1)
      headers.forEach((header, idx) => {
        const cell = headerRow.getCell(currentColumn + idx)
        cell.value = header
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1F2937' },
        }
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      })

      equipment.forEach((eq, rowIdx) => {
        const row = sheet.getRow(rowIdx + 2)
        const specs = getEquipmentSpecs(eq)
        const rowData = [
          eq.equipmentType.category,
          eq.equipmentType.name,
          eq.serialNumber || '',
          eq.imei || '',
          getStatusLabel(eq.status),
          eq.assignments[0]?.employee?.name || '',
        ]
        rowData.forEach((value, idx) => {
          row.getCell(currentColumn + idx).value = value
        })
      })

      currentColumn += headers.length + emptyColumns
    }

    // Network Equipment Section
    if (options.network) {
      const networkEquipment = await prisma.networkingEquipment.findMany({
        where: { officeId: office.id },
        include: {
          type: true,
        },
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
      })

      const headers = ['Asset Tag', 'Equipment Name', 'Type', 'IP Address', 'MAC Address', 'Status']
      const headerRow = sheet.getRow(1)
      headers.forEach((header, idx) => {
        const cell = headerRow.getCell(currentColumn + idx)
        cell.value = header
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1F2937' },
        }
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      })

      networkEquipment.forEach((eq, rowIdx) => {
        const row = sheet.getRow(rowIdx + 2)
        const rowData = [
          eq.assetTag || '',
          eq.name,
          eq.type.name,
          eq.ipAddress || '',
          eq.macAddress || '',
          eq.status,
        ]
        rowData.forEach((value, idx) => {
          row.getCell(currentColumn + idx).value = value
        })
      })

      currentColumn += headers.length + emptyColumns
    }

    // Licenses Section
    if (options.licenses) {
      const licenses = await prisma.license.findMany({
        include: {
          category: true,
          assignedEmployees: {
            include: {
              employee: {
                include: { office: true },
              },
            },
          },
        },
      })

      const officeLicenses = licenses.filter(l => 
        l.assignedEmployees.some(la => la.employee.officeId === office.id)
      )

      const headers = ['License Name', 'Category', 'Status', 'Assigned Employees']
      const headerRow = sheet.getRow(1)
      headers.forEach((header, idx) => {
        const cell = headerRow.getCell(currentColumn + idx)
        cell.value = header
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1F2937' },
        }
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      })

      officeLicenses.forEach((license, rowIdx) => {
        const row = sheet.getRow(rowIdx + 2)
        const assignedEmployees = license.assignedEmployees
          .reduce<string[]>((names, licenseAssignment) => {
            if (licenseAssignment.employee.officeId === office.id) {
              names.push(licenseAssignment.employee.name)
            }
            return names
          }, [])
          .join(', ')
        const rowData = [
          license.name,
          license.category.name,
          license.status,
          assignedEmployees || 'Unassigned',
        ]
        rowData.forEach((value, idx) => {
          row.getCell(currentColumn + idx).value = value
        })
      })

      currentColumn += headers.length + emptyColumns
    }

    // History Data Section (combines multiple history types)
    if (options.history) {
      let historyStartColumn = currentColumn
      let historyMaxRows = 1

      // Assignments History
      const assignments = await prisma.equipmentAssignment.findMany({
        include: {
          equipment: {
            include: {
              equipmentType: true,
              office: true,
            },
          },
          employee: {
            include: { office: true },
          },
        },
        where: {
          employee: {
            officeId: office.id,
          },
        },
        orderBy: { assignedDate: 'desc' },
      })

      if (assignments.length > 0) {
        const headers = ['Assignment Date', 'Employee', 'Equipment Type', 'Serial Number']
        const headerRow = sheet.getRow(1)
        headers.forEach((header, idx) => {
          const cell = headerRow.getCell(currentColumn + idx)
          cell.value = header
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1F2937' },
          }
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
          cell.alignment = { vertical: 'middle', horizontal: 'center' }
        })

        assignments.forEach((assignment, rowIdx) => {
          const row = sheet.getRow(rowIdx + 2)
          const rowData = [
            formatDateOnly(assignment.assignedDate),
            assignment.employee.name,
            assignment.equipment.equipmentType.category,
            assignment.equipment.serialNumber || '',
          ]
          rowData.forEach((value, idx) => {
            row.getCell(currentColumn + idx).value = value
          })
        })

        historyMaxRows = Math.max(historyMaxRows, assignments.length + 1)
        currentColumn += headers.length + emptyColumns
      }

      // Transfers History
      const transfers = await prisma.equipmentTransfer.findMany({
        include: {
          equipment: {
            include: {
              equipmentType: true,
            },
          },
          fromEmployee: {
            include: { office: true },
          },
          toEmployee: {
            include: { office: true },
          },
        },
        where: {
          OR: [
            { fromEmployee: { officeId: office.id } },
            { toEmployee: { officeId: office.id } },
          ],
        },
        orderBy: { transferDate: 'desc' },
      })

      if (transfers.length > 0) {
        const headers = ['Transfer Date', 'Equipment', 'From', 'To']
        const headerRow = sheet.getRow(1)
        headers.forEach((header, idx) => {
          const cell = headerRow.getCell(currentColumn + idx)
          cell.value = header
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1F2937' },
          }
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
          cell.alignment = { vertical: 'middle', horizontal: 'center' }
        })

        transfers.forEach((transfer, rowIdx) => {
          const row = sheet.getRow(rowIdx + 2)
          const rowData = [
            formatDateOnly(transfer.transferDate),
            transfer.equipment.equipmentType.name,
            transfer.fromEmployee.name,
            transfer.toEmployee.name,
          ]
          rowData.forEach((value, idx) => {
            row.getCell(currentColumn + idx).value = value
          })
        })

        historyMaxRows = Math.max(historyMaxRows, transfers.length + 1)
        currentColumn += headers.length + emptyColumns
      }

      // Recoveries History
      const recoveryLogs = await prisma.auditLog.findMany({
        where: {
          entity: 'Equipment',
          action: 'RECOVER',
        },
        include: {
          user: {
            select: { name: true, username: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      })

      // Filter recoveries for this office
      const officeRecoveries = recoveryLogs.filter(log => {
        try {
          if (log.details) {
            const parsed = JSON.parse(log.details)
            return parsed.officeName === office.name || parsed.fromOfficeName === office.name
          }
        } catch {
          // Ignore
        }
        return false
      })

      if (officeRecoveries.length > 0) {
        const headers = ['Recovery Date', 'Recovered By', 'Details']
        const headerRow = sheet.getRow(1)
        headers.forEach((header, idx) => {
          const cell = headerRow.getCell(currentColumn + idx)
          cell.value = header
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1F2937' },
          }
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
          cell.alignment = { vertical: 'middle', horizontal: 'center' }
        })

        officeRecoveries.forEach((log, rowIdx) => {
          const row = sheet.getRow(rowIdx + 2)
          let details = ''
          try {
            if (log.details) {
              const parsed = JSON.parse(log.details)
              details = `${parsed.employeeName || ''} - ${parsed.destinationName || ''}`
            }
          } catch {
            details = log.details || ''
          }
          const rowData = [
            formatDate(log.createdAt),
            getAuditActorName(log),
            details,
          ]
          rowData.forEach((value, idx) => {
            row.getCell(currentColumn + idx).value = value
          })
        })

        historyMaxRows = Math.max(historyMaxRows, officeRecoveries.length + 1)
      }
    }

    autoSizeColumns(sheet)
  }

  const dateRange = { startDate: options.startDate, endDate: options.endDate }
  if (options.accessories) {
    await addAccessoriesSheet(workbook, 'All Accessories', buildDateRangeWhere('createdAt', dateRange))
  }
  if (options.consumables) {
    await addConsumablesSheet(workbook, 'All Consumables', buildDateRangeWhere('createdAt', dateRange))
  }
  if (options.components) {
    await addComponentsSheet(workbook, 'All Components', buildDateRangeWhere('createdAt', dateRange))
  }

  return workbook
}

type CustomAllExportOptions = {
  officeIds?: string[]
  activeEmployees?: boolean
  inactiveEmployees?: boolean
  equipment?: boolean
  network?: boolean
  licenses?: boolean
  accessories?: boolean
  consumables?: boolean
  components?: boolean
  history?: boolean
  startDate?: string
  endDate?: string
}

function addCustomAllDataSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  headers: string[],
  rows: Array<Array<string | number>>,
) {
  const sheet = workbook.addWorksheet(name)
  const headerRow = sheet.addRow(headers)
  setHeaderStyle(sheet, headerRow.number)

  rows.forEach((values) => sheet.addRow(values))
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  autoSizeColumns(sheet)
  sheet.autoFilter = {
    from: { row: headerRow.number, column: 1 },
    to: { row: Math.max(headerRow.number, headerRow.number + rows.length), column: headers.length },
  }
}

function formatSpecsForExport(equipment: {
  cpu?: string | null
  ram?: string | null
  storage?: string | null
  gpu?: string | null
  customCpu?: string | null
  customRam?: string | null
  customStorage?: string | null
  customGpu?: string | null
}) {
  const specs = getEquipmentSpecs(equipment)
  return [specs.cpu, specs.ram, specs.storage, specs.gpu].filter(Boolean).join(', ')
}

function summarizeStatuses(statuses: string[]) {
  const uniqueStatuses = [...new Set(statuses.map(getStatusLabel))]
  return uniqueStatuses.length === 1 ? uniqueStatuses[0] : 'Mixed'
}

export async function generateCustomExportAllOffices(
  options: CustomAllExportOptions,
  userId?: string,
) {
  await initJiraConfig()
  const workbook = new ExcelJS.Workbook()
  const officeScope = options.officeIds?.length
    ? { officeId: { in: options.officeIds } }
    : {}

  const employeeInclude = {
    office: true,
    equipmentAssignments: true,
  } as const

  if (options.activeEmployees) {
    const employees = await prisma.employee.findMany({
      where: { ...officeScope, endDate: null },
      include: employeeInclude,
      orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
    })

    addCustomAllDataSheet(
      workbook,
      'Active Employees',
      ['Employee Name', 'Office', 'Role', 'Line Manager', 'Remote Status', 'Entity', 'Onboarding Ticket', 'Start Date', 'Assets Assigned'],
      employees.map((employee) => [
        employee.name,
        employee.office.name,
        employee.jobTitle,
        employee.lineManager || '',
        employee.remoteWork || '',
        employee.entity || '',
        employee.requestTicket || '',
        formatDateOnly(employee.startDate),
        employee.equipmentAssignments.length,
      ]),
    )
  }

  if (options.inactiveEmployees) {
    const employees = await prisma.employee.findMany({
      where: { ...officeScope, endDate: { not: null } },
      include: employeeInclude,
      orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
    })

    addCustomAllDataSheet(
      workbook,
      'Inactive Employees',
      ['Employee Name', 'Office', 'Role', 'Line Manager', 'Remote Status', 'Entity', 'Onboarding Ticket', 'Offboarding Ticket', 'Start Date', 'Assets Assigned'],
      employees.map((employee) => [
        employee.name,
        employee.office.name,
        employee.jobTitle,
        employee.lineManager || '',
        employee.remoteWork || '',
        employee.entity || '',
        employee.requestTicket || '',
        employee.offboardingTicket || '',
        formatDateOnly(employee.startDate),
        employee.equipmentAssignments.length,
      ]),
    )
  }

  if (options.equipment) {
    const equipment = await prisma.equipment.findMany({
      where: officeScope,
      include: {
        equipmentType: { include: { equipmentCategory: true } },
        assignments: {
          include: { employee: true },
          orderBy: { assignedDate: 'desc' },
          take: 1,
        },
        invoices: { select: { id: true } },
      },
      orderBy: [{ equipmentType: { name: 'asc' } }, { assetTag: 'asc' }],
    })
    const totalsByType = new Map<string, { total: number; currentStock: number }>()
    equipment.forEach((item) => {
      const totals = totalsByType.get(item.equipmentTypeId) || { total: 0, currentStock: 0 }
      totals.total += 1
      if (item.status === 'IN_STOCK') totals.currentStock += 1
      totalsByType.set(item.equipmentTypeId, totals)
    })

    addCustomAllDataSheet(
      workbook,
      'Equipment Inventory',
      ['Asset Tag', 'Product / Model', 'Serial Number', 'IMEI', 'Category', 'Specs', 'Current Stock', 'Total Units', 'Status', 'Assigned To', 'Supplier', 'Cost', 'Currency', 'Documents'],
      equipment.map((item) => {
        const totals = totalsByType.get(item.equipmentTypeId) || { total: 0, currentStock: 0 }
        return [
          item.assetTag || '',
          item.equipmentType.name,
          item.serialNumber || '',
          item.imei || '',
          item.equipmentType.equipmentCategory?.name || item.equipmentType.category,
          formatSpecsForExport(item),
          totals.currentStock,
          totals.total,
          getStatusLabel(item.status),
          item.assignments[0]?.employee.name || '',
          item.supplier || '',
          item.purchaseCost == null ? '' : Number(item.purchaseCost),
          item.currency || '',
          item.invoices.length,
        ]
      }),
    )
  }

  if (options.network) {
    const equipment = await prisma.networkingEquipment.findMany({
      where: officeScope,
      include: { type: true, office: true },
      orderBy: [{ office: { name: 'asc' } }, { name: 'asc' }],
    })
    addCustomAllDataSheet(
      workbook,
      'Network Inventory',
      ['Asset Tag', 'Device Name', 'Type', 'IP', 'MAC', 'Hardware Model', 'Hardware Serial Number', 'Office'],
      equipment.map((item) => [
        item.assetTag || '',
        item.name,
        item.type.name,
        item.ipAddress || '',
        item.macAddress || '',
        item.model || '',
        item.serialNumber || '',
        item.office.name,
      ]),
    )
  }

  if (options.licenses) {
    const licenses = await prisma.license.findMany({
      where: options.officeIds?.length
        ? { assignedEmployees: { some: { employee: { officeId: { in: options.officeIds } } } } }
        : undefined,
      include: {
        category: true,
        product: true,
        assignedEmployees: { include: { employee: true } },
      },
      orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
    })
    addCustomAllDataSheet(
      workbook,
      'Licenses',
      ['Product', 'Category', 'Type', 'Status', 'Key / Seat', 'Assigned', 'Start', 'Expires'],
      licenses.map((license) => [
        license.product?.name || license.name,
        license.category.name,
        license.licenseType,
        getStatusLabel(license.status),
        license.licenseKey || license.name,
        license.assignedEmployees.map((assignment) => assignment.employee.name).join(', '),
        formatDateOnly(license.startDate),
        formatDateOnly(license.expirationDate),
      ]),
    )
  }

  if (options.accessories) {
    const accessories = await prisma.inventoryAccessory.findMany({
      where: officeScope,
      include: {
        office: true,
        accessoryCategory: true,
        assignments: {
          where: { returnedAt: null },
          include: { employee: true },
          orderBy: { assignedAt: 'desc' },
          take: 1,
        },
      },
      orderBy: [{ name: 'asc' }, { office: { name: 'asc' } }],
    })
    addCustomAllDataSheet(
      workbook,
      'Accessories',
      ['Asset Tag', 'Accessory Product', 'Category', 'Serial', 'Office', 'Assigned To'],
      accessories.map((item) => [
        item.assetTag || '',
        item.name,
        item.accessoryCategory?.name || item.category || '',
        item.serialNumber || '',
        item.office.name,
        item.assignments[0]?.employee.name || '',
      ]),
    )
  }

  if (options.consumables) {
    const consumables = await prisma.inventoryConsumable.findMany({
      where: officeScope,
      include: { office: true, consumableCategory: true },
      orderBy: [{ name: 'asc' }, { office: { name: 'asc' } }],
    })
    addCustomAllDataSheet(
      workbook,
      'Consumables',
      ['Name', 'Category', 'Office', 'Quantity', 'Minimum', 'Status'],
      consumables.map((item) => [
        item.name,
        item.consumableCategory?.name || item.category || '',
        item.office.name,
        item.quantity,
        item.minimumStock,
        item.quantity <= item.minimumStock ? 'Low Stock' : 'In Stock',
      ]),
    )
  }

  if (options.components) {
    const components = await prisma.inventoryComponent.findMany({
      where: officeScope,
      include: { office: true, componentCategory: true },
      orderBy: [{ name: 'asc' }, { office: { name: 'asc' } }],
    })
    const groups = new Map<string, typeof components>()
    components.forEach((item) => {
      const key = [item.name, item.specs || '', item.categoryId || item.componentType, item.officeId].join('|')
      groups.set(key, [...(groups.get(key) || []), item])
    })
    addCustomAllDataSheet(
      workbook,
      'Components',
      ['Component Product', 'Specs', 'Category', 'Office', 'Status', 'Available', 'Installed', 'Total'],
      [...groups.values()].map((items) => [
        items[0].name,
        items[0].specs || '',
        items[0].componentCategory?.name || items[0].componentType,
        items[0].office.name,
        summarizeStatuses(items.map((item) => item.status)),
        items.filter((item) => item.status === 'IN_STOCK').length,
        items.filter((item) => item.status === 'INSTALLED').length,
        items.length,
      ]),
    )
  }

  if (options.history) {
    await addReportsDataSheets(
      workbook,
      {
        assignments: true,
        inventoryChanges: true,
        transfers: true,
        recoveries: true,
        onboards: true,
        offboards: true,
      },
      { startDate: options.startDate, endDate: options.endDate },
      options.officeIds,
    )
  }

  void userId
  return workbook
}
