'use client'

import { getAssetHistoryExportIdentity } from '@/lib/history-export-identity'

export interface AssetHistoryExportEvent {
  date: string | Date
  eventType: string
  action: string
  actor: string
  description: string
}

interface AssetHistoryExportOptions {
  assetKind: 'Equipment' | 'Accessory'
  assetName: string
  assetTag?: string | null
  serialNumber?: string | null
  events: AssetHistoryExportEvent[]
}

interface ClientBrandingSettings {
  workspaceName?: string
  logoUrl?: string
}

const DEFAULT_LOGO_URL = '/brand/stockims-mark-black.png'
const EXPORT_DATE = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

async function loadBranding() {
  try {
    const response = await fetch('/api/branding', { credentials: 'include', cache: 'no-store' })
    if (!response.ok) throw new Error('Branding request failed')
    const payload = await response.json() as { settings?: ClientBrandingSettings }
    return {
      workspaceName: payload.settings?.workspaceName?.trim() || 'StockIMS',
      logoUrl: payload.settings?.logoUrl?.trim() || DEFAULT_LOGO_URL,
    }
  } catch {
    return { workspaceName: 'StockIMS', logoUrl: DEFAULT_LOGO_URL }
  }
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('Failed to read branding image'))
    reader.readAsDataURL(blob)
  })
}

async function loadWorkbookLogo(logoUrl: string) {
  const candidates = logoUrl === DEFAULT_LOGO_URL ? [DEFAULT_LOGO_URL] : [logoUrl, DEFAULT_LOGO_URL]
  for (const candidate of candidates) {
    try {
      if (/^data:image\/(png|jpe?g);base64,/i.test(candidate)) {
        return {
          base64: candidate,
          extension: /^data:image\/png/i.test(candidate) ? 'png' as const : 'jpeg' as const,
        }
      }
      const response = await fetch(candidate, { credentials: 'include', cache: 'force-cache' })
      if (!response.ok) continue
      const blob = await response.blob()
      if (!['image/png', 'image/jpeg', 'image/jpg'].includes(blob.type)) continue
      return {
        base64: await blobToDataUrl(blob),
        extension: blob.type === 'image/png' ? 'png' as const : 'jpeg' as const,
      }
    } catch {
      // Try the default application logo when workspace branding cannot be embedded.
    }
  }
  return null
}

export async function exportAssetHistoryWorkbook(options: AssetHistoryExportOptions) {
  const [{ default: ExcelJS }, branding] = await Promise.all([
    import('exceljs'),
    loadBranding(),
  ])
  const logo = await loadWorkbookLogo(branding.logoUrl)
  const identity = getAssetHistoryExportIdentity({
    assetTag: options.assetTag,
    serialNumber: options.serialNumber,
    fallbackName: options.assetName,
  })
  const exportedAt = new Date()
  const reportTitle = `${options.assetKind} History - ${identity.assetIdentity}`
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'StockIMS'
  workbook.company = branding.workspaceName
  workbook.created = exportedAt
  workbook.modified = exportedAt
  workbook.title = reportTitle
  workbook.subject = `${options.assetKind} lifecycle history export`

  const sheet = workbook.addWorksheet(identity.worksheetName, {
    views: [{ state: 'frozen', ySplit: 6 }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  })
  for (let row = 1; row <= 5; row += 1) sheet.addRow([])
  const headerRow = sheet.addRow([null, 'Date', 'Event Type', 'Action', 'User', 'Description'])
  options.events.forEach((event) => {
    sheet.addRow([
      null,
      new Date(event.date),
      event.eventType,
      event.action,
      event.actor,
      event.description,
    ])
  })

  sheet.getColumn(1).width = 3
  sheet.getColumn(2).width = 23
  sheet.getColumn(2).numFmt = 'dd mmm yyyy, hh:mm'
  sheet.getColumn(3).width = 19
  sheet.getColumn(4).width = 19
  sheet.getColumn(5).width = 25
  sheet.getColumn(6).width = 80
  sheet.mergeCells(1, 2, 5, 2)
  sheet.mergeCells(2, 3, 2, 6)
  sheet.mergeCells(3, 3, 3, 6)

  if (logo) {
    const imageId = workbook.addImage(logo)
    sheet.addImage(imageId, {
      tl: { col: 1.3, row: 0.12 },
      ext: { width: 58, height: 58 },
      editAs: 'oneCell',
    })
  }

  for (let row = 1; row <= 5; row += 1) {
    for (let column = 2; column <= 6; column += 1) {
      sheet.getCell(row, column).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      }
    }
  }
  for (let column = 2; column <= 6; column += 1) {
    sheet.getCell(5, column).border = { bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } } }
  }
  sheet.getRow(1).height = 8
  sheet.getRow(2).height = 24
  sheet.getRow(3).height = 18
  sheet.getRow(4).height = 8
  sheet.getRow(5).height = 8

  const titleCell = sheet.getCell(2, 3)
  titleCell.value = reportTitle
  titleCell.font = { name: 'Arial', size: 18, bold: true, color: { argb: 'FF111827' } }
  titleCell.alignment = { vertical: 'middle' }
  const contextCell = sheet.getCell(3, 3)
  contextCell.value = `${branding.workspaceName}  •  Exported ${EXPORT_DATE.format(exportedAt)}`
  contextCell.font = { name: 'Arial', size: 10, color: { argb: 'FF6B7280' } }
  contextCell.alignment = { vertical: 'middle' }

  headerRow.height = 24
  for (let column = 2; column <= 6; column += 1) {
    const cell = headerRow.getCell(column)
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF374151' } }
    cell.alignment = { vertical: 'middle', horizontal: 'center' }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } } }
  }
  for (let row = 7; row <= sheet.rowCount; row += 1) {
    const dataRow = sheet.getRow(row)
    dataRow.alignment = { vertical: 'top' }
    for (let column = 2; column <= 6; column += 1) {
      const cell = dataRow.getCell(column)
      cell.font = { name: 'Arial', size: 10, color: { argb: 'FF111827' } }
      cell.alignment = { vertical: 'top', wrapText: column === 6 }
      cell.border = { bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } } }
      if (row % 2 === 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9FAFB' } }
      }
    }
  }
  sheet.autoFilter = {
    from: { row: 6, column: 2 },
    to: { row: Math.max(6, sheet.rowCount), column: 6 },
  }
  sheet.pageSetup.printTitlesRow = '1:6'

  const buffer = await workbook.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([buffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = identity.fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)

  return identity
}
