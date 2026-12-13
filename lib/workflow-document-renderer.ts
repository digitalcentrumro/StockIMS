import fs from 'node:fs/promises'
import path from 'node:path'

import { PDFDocument, type PDFFont, type PDFImage, type PDFPage, StandardFonts, rgb } from 'pdf-lib'
import sharp from 'sharp'

import { normalizeBrandingSettings, type BrandingSettings } from '@/lib/branding'
import { getWorkflowDocumentIdentity, type WorkflowDocumentKind } from '@/lib/workflow-document-identity'
import { DEFAULT_WORKFLOW_DOCUMENT_SETTINGS, type WorkflowDocumentSettings } from '@/lib/workflow-document-settings'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const PAGE_MARGIN = 42
const TEXT = rgb(0.12, 0.14, 0.18)
const MUTED = rgb(0.38, 0.42, 0.48)
const LINE = rgb(0.82, 0.84, 0.87)
const HEADER = rgb(0.95, 0.96, 0.97)
const DEFAULT_LOGO_URL = '/brand/stockims-mark-black.png'
const preparedLogoBytes = new Map<string, Promise<Uint8Array>>()

export interface WorkflowDocumentAssetRow {
  name: string
  category?: string | null
  specs?: string | null
  assetTag?: string | null
  serialNumber?: string | null
}

export interface WorkflowDocumentRenderInput {
  kind: WorkflowDocumentKind
  generatedAt: Date
  employee: {
    name: string
    officeName: string
    jobTitle?: string | null
    department?: string | null
    startDate: Date
    endDate?: Date | null
    remoteWork?: string | null
    entity?: string | null
    lineManager?: string | null
  }
  engineerName: string
  equipment: WorkflowDocumentAssetRow[]
  accessories: WorkflowDocumentAssetRow[]
  licenses: Array<{ name: string; category?: string | null }>
  settings?: WorkflowDocumentSettings
  branding?: Partial<BrandingSettings> | null
}

function cleanPdfText(value: unknown) {
  return String(value ?? '-')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number) {
  const words = cleanPdfText(text).split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !current) current = candidate
    else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['-']
}

async function prepareLogoBytes(logoUrl: string): Promise<Uint8Array> {
  const cached = preparedLogoBytes.get(logoUrl)
  if (cached) return cached
  const pending = (async () => {
    let bytes: Uint8Array
    if (/^data:image\/(png|jpe?g);base64,/i.test(logoUrl)) {
      bytes = Buffer.from(logoUrl.split(',')[1] || '', 'base64')
    } else if (/^https?:\/\//i.test(logoUrl)) {
      const response = await fetch(logoUrl, { signal: AbortSignal.timeout(5_000) })
      if (!response.ok) throw new Error('Unable to load branding logo')
      bytes = new Uint8Array(await response.arrayBuffer())
    } else {
      const relative = logoUrl.startsWith('/') ? logoUrl.slice(1) : logoUrl
      const safeRelative = relative && !relative.includes('..') ? relative : DEFAULT_LOGO_URL.slice(1)
      bytes = await fs.readFile(path.join(process.cwd(), 'public', safeRelative))
    }
    try {
      return new Uint8Array(await sharp(bytes)
        .resize({ width: 160, height: 160, fit: 'inside', withoutEnlargement: true })
        .png({ compressionLevel: 9 })
        .toBuffer())
    } catch {
      return bytes
    }
  })()
  preparedLogoBytes.set(logoUrl, pending)
  return pending
}

async function loadLogo(pdf: PDFDocument, logoUrl: string): Promise<PDFImage | null> {
  try {
    const bytes = await prepareLogoBytes(logoUrl)
    try {
      return await pdf.embedPng(bytes)
    } catch {
      return await pdf.embedJpg(bytes)
    }
  } catch {
    return null
  }
}

function drawLogo(page: PDFPage, logo: PDFImage | null, x: number, y: number, maxWidth = 38, maxHeight = 38) {
  if (!logo) return
  const scale = Math.min(maxWidth / logo.width, maxHeight / logo.height)
  page.drawImage(logo, { x, y, width: logo.width * scale, height: logo.height * scale })
}

export async function renderWorkflowDocumentPdf(input: WorkflowDocumentRenderInput) {
  const settings = input.settings || DEFAULT_WORKFLOW_DOCUMENT_SETTINGS
  const branding = normalizeBrandingSettings(input.branding)
  const identity = getWorkflowDocumentIdentity(input.kind, input.employee.name, input.generatedAt)
  const pdf = await PDFDocument.create()
  const [regular, bold, initialLogo] = await Promise.all([
    pdf.embedFont(StandardFonts.Helvetica),
    pdf.embedFont(StandardFonts.HelveticaBold),
    loadLogo(pdf, branding.logoUrl || DEFAULT_LOGO_URL),
  ])
  const logo = initialLogo || (branding.logoUrl ? await loadLogo(pdf, DEFAULT_LOGO_URL) : null)
  const metadataAuthor = branding.workspaceName || 'StockIMS'
  pdf.setTitle(identity.documentTitle)
  pdf.setSubject(`${identity.documentLabel} process document for ${input.employee.name}`)
  pdf.setAuthor(metadataAuthor)
  pdf.setCreator('StockIMS')
  pdf.setProducer('StockIMS')
  pdf.setKeywords([identity.documentLabel.toLowerCase(), 'employee', 'workflow', input.employee.name])
  pdf.setCreationDate(input.generatedAt)
  pdf.setModificationDate(input.generatedAt)

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  let y = PAGE_HEIGHT - PAGE_MARGIN
  const addPage = () => {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT])
    y = PAGE_HEIGHT - PAGE_MARGIN
    drawLogo(page, logo, PAGE_MARGIN, y - 30, 28, 28)
    page.drawText(`${identity.documentLabel} Process`, { x: PAGE_MARGIN + 40, y: y - 13, size: 14, font: bold, color: TEXT })
    y -= 52
  }
  const ensureSpace = (height: number) => {
    if (y - height < PAGE_MARGIN + 55) addPage()
  }
  const drawSectionTitle = (title: string) => {
    ensureSpace(34)
    page.drawText(cleanPdfText(title), { x: PAGE_MARGIN, y, size: 13, font: bold, color: TEXT })
    y -= 8
    page.drawLine({ start: { x: PAGE_MARGIN, y }, end: { x: PAGE_WIDTH - PAGE_MARGIN, y }, thickness: 1, color: LINE })
    y -= 22
  }
  const drawKeyValue = (label: string, value: unknown, x: number, width: number) => {
    page.drawText(cleanPdfText(label), { x, y, size: 8, font: regular, color: MUTED })
    wrapText(cleanPdfText(value), bold, 10, width).slice(0, 2).forEach((line, index) => {
      page.drawText(line, { x, y: y - 13 - index * 12, size: 10, font: bold, color: TEXT })
    })
  }
  const drawTable = (headers: string[], sourceRows: string[][], widths: number[]) => {
    const rowHeight = 26
    const tableWidth = widths.reduce((sum, width) => sum + width, 0)
    const drawHeader = () => {
      ensureSpace(rowHeight * 2)
      page.drawRectangle({ x: PAGE_MARGIN, y: y - rowHeight + 7, width: tableWidth, height: rowHeight, color: HEADER })
      let x = PAGE_MARGIN
      headers.forEach((header, index) => {
        page.drawText(cleanPdfText(header), { x: x + 5, y: y - 10, size: 7.5, font: bold, color: TEXT })
        x += widths[index]
      })
      y -= rowHeight
    }
    drawHeader()
    const rows = sourceRows.length ? sourceRows : [['No records', ...headers.slice(1).map(() => '-')]]
    rows.forEach((row) => {
      if (y - rowHeight < PAGE_MARGIN + 55) {
        addPage()
        drawHeader()
      }
      let x = PAGE_MARGIN
      row.forEach((cell, index) => {
        const maxWidth = widths[index] - 10
        let display = cleanPdfText(cell)
        while (display.length > 1 && regular.widthOfTextAtSize(display, 7.5) > maxWidth) display = `${display.slice(0, -4)}...`
        page.drawText(display, { x: x + 5, y: y - 10, size: 7.5, font: regular, color: TEXT })
        x += widths[index]
      })
      page.drawLine({ start: { x: PAGE_MARGIN, y: y - rowHeight + 7 }, end: { x: PAGE_MARGIN + tableWidth, y: y - rowHeight + 7 }, thickness: 0.5, color: LINE })
      y -= rowHeight
    })
    y -= 12
  }

  drawLogo(page, logo, PAGE_MARGIN, y - 40, 44, 44)
  page.drawText(`${identity.documentLabel} Process`, { x: PAGE_MARGIN + 58, y: y - 15, size: 20, font: bold, color: TEXT })
  const company = cleanPdfText(branding.workspaceName || 'StockIMS')
  page.drawText(company, { x: PAGE_WIDTH - PAGE_MARGIN - Math.min(180, bold.widthOfTextAtSize(company, 9)), y: y - 4, size: 9, font: bold, color: TEXT })
  if (branding.websiteUrl) {
    const url = cleanPdfText(branding.websiteUrl)
    page.drawText(url, { x: PAGE_WIDTH - PAGE_MARGIN - Math.min(220, regular.widthOfTextAtSize(url, 8)), y: y - 17, size: 8, font: regular, color: MUTED })
  }
  y -= 72

  drawSectionTitle('Employee and process details')
  const details: Array<[string, unknown]> = [
    ['Employee', input.employee.name], ['Office', input.employee.officeName],
    ['Job title', input.employee.jobTitle || '-'], ['Department', input.employee.department || '-'],
    ['Start date', input.employee.startDate.toLocaleDateString('en-GB', { timeZone: 'UTC' })],
  ]
  if (input.kind === 'OFFBOARDING') details.push(['End date', input.employee.endDate?.toLocaleDateString('en-GB', { timeZone: 'UTC' }) || '-'])
  if (settings.includeRemoteStatus) details.push(['Remote status', input.employee.remoteWork || '-'])
  if (settings.includeEntity) details.push(['Entity', input.employee.entity || '-'])
  if (settings.includeLineManager) details.push(['Line manager', input.employee.lineManager || '-'])
  for (let index = 0; index < details.length; index += 2) {
    ensureSpace(42)
    drawKeyValue(details[index][0], details[index][1], PAGE_MARGIN, 235)
    if (details[index + 1]) drawKeyValue(details[index + 1][0], details[index + 1][1], PAGE_MARGIN + 260, 235)
    y -= 42
  }

  const assetRows = [
    ...input.equipment.map((asset) => [asset.name, asset.specs || '-', asset.assetTag || '-', asset.serialNumber || '-', input.engineerName]),
    ...input.accessories.map((asset) => [asset.name, asset.category || 'Accessory', asset.assetTag || '-', asset.serialNumber || '-', input.engineerName]),
  ]
  drawSectionTitle(input.kind === 'ONBOARDING' ? 'Equipment handed over' : 'Equipment recovered or transferred')
  drawTable(['Equipment name', 'Specs / Category', 'Asset Tag', 'Serial Number', input.kind === 'ONBOARDING' ? 'Assigned By' : 'Processed By'], assetRows, [135, 125, 85, 95, 71])

  if (settings.includeLicenses) {
    drawSectionTitle(input.kind === 'ONBOARDING' ? 'Assigned licenses' : 'Recovered licenses')
    drawTable(['License Name', 'Category', input.kind === 'ONBOARDING' ? 'Assigned By' : 'Processed By'], input.licenses.map((license) => [license.name, license.category || '-', input.engineerName]), [220, 170, 121])
  }

  ensureSpace(150)
  drawSectionTitle('Acknowledgement')
  const acknowledgement = input.kind === 'ONBOARDING'
    ? 'This document records the onboarding process and the equipment, accessories, and licenses handed to the employee at completion.'
    : 'This document records the offboarding process and the equipment, accessories, and licenses recovered or transferred at completion.'
  wrapText(acknowledgement, regular, 9, PAGE_WIDTH - PAGE_MARGIN * 2).forEach((line) => {
    page.drawText(line, { x: PAGE_MARGIN, y, size: 9, font: regular, color: MUTED })
    y -= 13
  })
  y -= 25
  page.drawText(cleanPdfText(input.engineerName), { x: PAGE_MARGIN, y, size: 10, font: bold, color: TEXT })
  page.drawText(cleanPdfText(input.employee.name), { x: PAGE_WIDTH / 2 + 25, y, size: 10, font: bold, color: TEXT })
  y -= 30
  page.drawLine({ start: { x: PAGE_MARGIN, y }, end: { x: PAGE_MARGIN + 190, y }, thickness: 0.8, color: TEXT })
  page.drawLine({ start: { x: PAGE_WIDTH / 2 + 25, y }, end: { x: PAGE_WIDTH - PAGE_MARGIN, y }, thickness: 0.8, color: TEXT })
  page.drawText('Engineer signature', { x: PAGE_MARGIN, y: y - 13, size: 8, font: regular, color: MUTED })
  page.drawText('Employee signature', { x: PAGE_WIDTH / 2 + 25, y: y - 13, size: 8, font: regular, color: MUTED })

  pdf.getPages().forEach((currentPage, index) => {
    const footerY = 24
    const website = cleanPdfText(branding.websiteUrl || '')
    currentPage.drawText(website ? `${company} | ${website}` : company, { x: PAGE_MARGIN, y: footerY, size: 7.5, font: regular, color: MUTED })
    currentPage.drawText(`Page ${index + 1} of ${pdf.getPageCount()}`, { x: PAGE_WIDTH / 2 - 24, y: footerY, size: 7.5, font: regular, color: MUTED })
    drawLogo(currentPage, logo, PAGE_WIDTH - PAGE_MARGIN - 25, footerY - 3, 25, 25)
  })

  return { ...identity, bytes: Buffer.from(await pdf.save()) }
}
