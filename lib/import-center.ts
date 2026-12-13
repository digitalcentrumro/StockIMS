import { prisma } from '@/lib/prisma'
import { withEquipmentIdentityRetry } from '@/lib/equipment-identity'
import { withInventoryAssetTagRetry } from '@/lib/inventory-asset-tags'
import { withAllocatedAssetTag } from '@/lib/asset-tags'

export const IMPORT_TYPES = [
  'employees',
  'equipment',
  'licenses',
  'networking',
  'accessories',
  'consumables',
  'components',
] as const

export type ImportType = (typeof IMPORT_TYPES)[number]
export type ImportCommitMode = 'CREATE_ONLY' | 'CREATE_MISSING' | 'UPDATE_SELECTED'

export const IMPORT_FIELDS: Record<ImportType, Array<{ key: string; label: string; required?: boolean }>> = {
  employees: [
    { key: 'name', label: 'Name', required: true },
    { key: 'jobTitle', label: 'Job Title' },
    { key: 'officeName', label: 'Office', required: true },
    { key: 'startDate', label: 'Start Date' },
    { key: 'endDate', label: 'End Date' },
    { key: 'requestTicket', label: 'Request Ticket' },
    { key: 'remoteWork', label: 'Remote Work' },
    { key: 'entity', label: 'Entity' },
  ],
  equipment: [
    { key: 'equipmentTypeName', label: 'Equipment Type', required: true },
    { key: 'category', label: 'Category' },
    { key: 'officeName', label: 'Office', required: true },
    { key: 'assetTag', label: 'Existing Asset Tag (matching only)' },
    { key: 'serialNumber', label: 'Serial Number' },
    { key: 'imei', label: 'IMEI' },
    { key: 'status', label: 'Status' },
    { key: 'lifecycleStage', label: 'Lifecycle Stage' },
    { key: 'supplier', label: 'Supplier' },
    { key: 'purchaseCost', label: 'Purchase Cost' },
    { key: 'currency', label: 'Currency' },
    { key: 'warrantyEndDate', label: 'Warranty End Date' },
  ],
  licenses: [
    { key: 'productName', label: 'Product', required: true },
    { key: 'categoryName', label: 'Category', required: true },
    { key: 'licenseType', label: 'License Type' },
    { key: 'licenseKey', label: 'License Key' },
    { key: 'status', label: 'Status' },
    { key: 'purchaseDate', label: 'Purchase Date' },
    { key: 'expirationDate', label: 'Expiration Date' },
  ],
  networking: [
    { key: 'name', label: 'Name', required: true },
    { key: 'typeName', label: 'Type', required: true },
    { key: 'officeName', label: 'Office', required: true },
    { key: 'ipAddress', label: 'IP Address' },
    { key: 'macAddress', label: 'MAC Address' },
    { key: 'model', label: 'Model' },
    { key: 'serialNumber', label: 'Serial Number' },
    { key: 'rack', label: 'Rack' },
    { key: 'room', label: 'Room' },
    { key: 'port', label: 'Port' },
  ],
  accessories: [
    { key: 'name', label: 'Name', required: true },
    { key: 'category', label: 'Category' },
    { key: 'officeName', label: 'Office', required: true },
    { key: 'assetTag', label: 'Existing Asset Tag (matching only)' },
    { key: 'serialNumber', label: 'Serial Number' },
  ],
  consumables: [
    { key: 'name', label: 'Name', required: true },
    { key: 'category', label: 'Category' },
    { key: 'officeName', label: 'Office', required: true },
    { key: 'quantity', label: 'Quantity' },
    { key: 'minimumStock', label: 'Minimum Stock' },
    { key: 'unit', label: 'Unit' },
  ],
  components: [
    { key: 'name', label: 'Name', required: true },
    { key: 'componentType', label: 'Component Type', required: true },
    { key: 'officeName', label: 'Office', required: true },
    { key: 'assetTag', label: 'Existing Asset Tag (matching only)' },
    { key: 'serialNumber', label: 'Serial Number' },
    { key: 'specs', label: 'Specs' },
  ],
}

export interface ImportPreviewIssue {
  row: number
  severity: 'error' | 'warning'
  message: string
  duplicateKey?: string
  existingId?: string
}

export interface ImportReportRow {
  row: number
  action: 'create' | 'update' | 'skip' | 'error'
  duplicateKey: string
  existingId: string | null
  message: string
}

export interface ImportPreviewResult {
  importType: ImportType
  totalRows: number
  validRows: number
  duplicateRows: number
  proposedActions: {
    create: number
    update: number
    skip: number
    error: number
  }
  issues: ImportPreviewIssue[]
  mappedRows: Array<Record<string, string>>
  reportRows: ImportReportRow[]
}

export function isImportType(value: unknown): value is ImportType {
  return typeof value === 'string' && IMPORT_TYPES.includes(value as ImportType)
}

function valueFor(row: Record<string, string>, field: string, mapping: Record<string, string>) {
  const source = mapping[field] || field
  return (row[source] || '').trim()
}

function mappedRowFor(type: ImportType, row: Record<string, string>, mapping: Record<string, string>) {
  const mapped: Record<string, string> = {}
  for (const field of IMPORT_FIELDS[type]) {
    mapped[field.key] = valueFor(row, field.key, mapping)
  }
  return mapped
}

function duplicateKey(type: ImportType, row: Record<string, string>) {
  if (type === 'employees') return row.name && row.officeName ? `${row.name}|${row.officeName}` : ''
  if (type === 'equipment') return row.assetTag || row.serialNumber || row.imei || ''
  if (type === 'licenses') return row.licenseKey || `${row.productName}|${row.categoryName}`
  if (type === 'networking') return row.macAddress || row.serialNumber || `${row.ipAddress}|${row.officeName}`
  if (type === 'components') return row.assetTag || row.serialNumber || `${row.name}|${row.componentType}|${row.officeName}`
  if (type === 'accessories') return row.assetTag || row.serialNumber || `${row.name}|${row.officeName}`
  return `${row.name}|${row.officeName}`
}

export async function previewImport(input: {
  importType: ImportType
  rows: Array<Record<string, string>>
  mapping: Record<string, string>
  mode?: ImportCommitMode
}): Promise<ImportPreviewResult> {
  const issues: ImportPreviewIssue[] = []
  const seen = new Set<string>()
  let duplicateRows = 0
  const mode = input.mode || 'CREATE_MISSING'
  const mappedRows: Array<Record<string, string>> = []
  const reportRows: ImportReportRow[] = []
  const rowDrafts: Array<{
    rowNumber: number
    mapped: Record<string, string>
    key: string
    rowIssues: ImportPreviewIssue[]
  }> = []

  for (const [index, row] of input.rows.entries()) {
    const mapped = mappedRowFor(input.importType, row, input.mapping)
    mappedRows.push(mapped)
    const rowIssues: ImportPreviewIssue[] = []
    const rowNumber = index + 1

    for (const field of IMPORT_FIELDS[input.importType]) {
      if (field.required && !mapped[field.key]) {
        rowIssues.push({ row: rowNumber, severity: 'error', message: `${field.label} is required` })
      }
    }

    const key = duplicateKey(input.importType, mapped)
    if (key) {
      if (seen.has(key)) {
        duplicateRows += 1
        rowIssues.push({ row: rowNumber, severity: 'warning', message: `Duplicate in file: ${key}`, duplicateKey: key })
      }
      seen.add(key)
    }

    rowDrafts.push({ rowNumber, mapped, key, rowIssues })
  }

  const existingRecords = await Promise.all(rowDrafts.map((draft) =>
    draft.rowIssues.some((issue) => issue.severity === 'error')
      ? null
      : findExistingImportRecord(input.importType, draft.mapped),
  ))

  rowDrafts.forEach((draft, index) => {
    const existing = existingRecords[index]
    const rowIssues = draft.rowIssues

    if (existing) {
      rowIssues.push({
        row: draft.rowNumber,
        severity: 'warning',
        message: `Existing ${existing.model} matched: ${existing.label}`,
        duplicateKey: draft.key,
        existingId: existing.id,
      })
    }

    issues.push(...rowIssues)
    const hasError = rowIssues.some((issue) => issue.severity === 'error')
    const action = hasError
      ? 'error'
      : existing
        ? mode === 'UPDATE_SELECTED'
          ? 'update'
          : 'skip'
        : 'create'

    reportRows.push({
      row: draft.rowNumber,
      action,
      duplicateKey: draft.key,
      existingId: existing?.id || null,
      message: hasError
        ? 'Fix blocking errors before commit.'
        : existing
          ? mode === 'UPDATE_SELECTED'
            ? `Will update existing ${existing.model}.`
            : `Will skip existing ${existing.model}.`
          : 'Will create a new record.',
    })
  })

  const proposedActions = reportRows.reduce(
    (totals, row) => {
      totals[row.action] += 1
      return totals
    },
    { create: 0, update: 0, skip: 0, error: 0 },
  )

  return {
    importType: input.importType,
    totalRows: input.rows.length,
    validRows: Math.max(0, input.rows.length - issues.filter((issue) => issue.severity === 'error').length),
    duplicateRows,
    proposedActions,
    issues,
    mappedRows,
    reportRows,
  }
}

async function findExistingImportRecord(type: ImportType, row: Record<string, string>) {
  if (type === 'employees' && row.name && row.officeName) {
    const office = await prisma.office.findUnique({ where: { name: row.officeName }, select: { id: true } })
    if (!office) return null
    const existing = await prisma.employee.findFirst({ where: { name: row.name, officeId: office.id }, select: { id: true, name: true } })
    return existing ? { model: 'employee', id: existing.id, label: existing.name } : null
  }

  if (type === 'equipment') {
    const or: Array<Record<string, string>> = []
    if (row.assetTag) or.push({ assetTag: row.assetTag })
    if (row.serialNumber) or.push({ serialNumber: row.serialNumber })
    if (row.imei) or.push({ imei: row.imei })
    if (or.length === 0) return null
    const existing = await prisma.equipment.findFirst({ where: { OR: or }, select: { id: true, assetTag: true, serialNumber: true, imei: true } })
    return existing ? { model: 'equipment', id: existing.id, label: existing.assetTag || existing.serialNumber || existing.imei || existing.id } : null
  }

  if (type === 'licenses') {
    const existing = row.licenseKey
      ? await prisma.license.findFirst({ where: { licenseKey: row.licenseKey }, select: { id: true, name: true, licenseKey: true } })
      : null
    return existing ? { model: 'license', id: existing.id, label: existing.licenseKey || existing.name } : null
  }

  if (type === 'networking') {
    const office = row.officeName ? await prisma.office.findUnique({ where: { name: row.officeName }, select: { id: true } }) : null
    const or: Array<Record<string, string>> = []
    if (row.macAddress) or.push({ macAddress: row.macAddress })
    if (row.serialNumber) or.push({ serialNumber: row.serialNumber })
    if (row.ipAddress && office) or.push({ ipAddress: row.ipAddress, officeId: office.id })
    if (or.length === 0) return null
    const existing = await prisma.networkingEquipment.findFirst({ where: { OR: or }, select: { id: true, name: true } })
    return existing ? { model: 'networking equipment', id: existing.id, label: existing.name } : null
  }

  if (type === 'accessories') {
    const or: Array<Record<string, string>> = []
    if (row.assetTag) or.push({ assetTag: row.assetTag })
    if (row.serialNumber) or.push({ serialNumber: row.serialNumber })
    const office = row.officeName ? await prisma.office.findUnique({ where: { name: row.officeName }, select: { id: true } }) : null
    const existing = await prisma.inventoryAccessory.findFirst({
      where: or.length > 0 ? { OR: or } : row.name && office ? { name: row.name, officeId: office.id } : { id: '__no_match__' },
      select: { id: true, name: true, assetTag: true, serialNumber: true },
    })
    return existing ? { model: 'accessory', id: existing.id, label: existing.assetTag || existing.serialNumber || existing.name } : null
  }

  if (type === 'consumables' && row.name && row.officeName) {
    const office = await prisma.office.findUnique({ where: { name: row.officeName }, select: { id: true } })
    if (!office) return null
    const existing = await prisma.inventoryConsumable.findUnique({ where: { name_officeId: { name: row.name, officeId: office.id } }, select: { id: true, name: true } })
    return existing ? { model: 'consumable', id: existing.id, label: existing.name } : null
  }

  if (type === 'components') {
    const or: Array<Record<string, string>> = []
    if (row.assetTag) or.push({ assetTag: row.assetTag })
    if (row.serialNumber) or.push({ serialNumber: row.serialNumber })
    const office = row.officeName ? await prisma.office.findUnique({ where: { name: row.officeName }, select: { id: true } }) : null
    const existing = await prisma.inventoryComponent.findFirst({
      where: or.length > 0 ? { OR: or } : row.name && row.componentType && office ? { name: row.name, componentType: row.componentType, officeId: office.id } : { id: '__no_match__' },
      select: { id: true, name: true, assetTag: true, serialNumber: true },
    })
    return existing ? { model: 'component', id: existing.id, label: existing.assetTag || existing.serialNumber || existing.name } : null
  }

  return null
}

async function officeIdFor(name: string) {
  const office = await prisma.office.findUnique({ where: { name } })
  if (!office) throw new Error(`Office not found: ${name}`)
  return office.id
}

async function equipmentTypeIdFor(name: string, category?: string) {
  const existing = await prisma.equipmentType.findFirst({ where: { name } })
  if (existing) return existing.id
  const created = await prisma.equipmentType.create({
    data: {
      name,
      category: category || 'Imported',
      isCustom: false,
    },
  })
  return created.id
}

async function licenseProductFor(productName: string, categoryName: string) {
  const category = await prisma.licenseCategory.upsert({
    where: { name: categoryName },
    update: {},
    create: { name: categoryName },
  })
  return prisma.licenseProduct.upsert({
    where: { categoryId_name: { categoryId: category.id, name: productName } },
    update: {},
    create: { categoryId: category.id, name: productName },
  })
}

function createImportCommitContext() {
  const officeCache = new Map<string, Promise<string>>()
  const equipmentTypeCache = new Map<string, Promise<string>>()
  const licenseProductCache = new Map<string, ReturnType<typeof licenseProductFor>>()
  const networkingTypeCache = new Map<string, ReturnType<typeof prisma.networkingEquipmentType.upsert>>()

  return {
    officeIdFor(name: string) {
      const key = name.trim()
      if (!officeCache.has(key)) {
        officeCache.set(key, officeIdFor(key))
      }
      return officeCache.get(key)!
    },
    equipmentTypeIdFor(name: string, category?: string) {
      const key = `${name.trim()}|${(category || '').trim()}`
      if (!equipmentTypeCache.has(key)) {
        equipmentTypeCache.set(key, equipmentTypeIdFor(name, category))
      }
      return equipmentTypeCache.get(key)!
    },
    licenseProductFor(productName: string, categoryName: string) {
      const key = `${productName.trim()}|${categoryName.trim()}`
      if (!licenseProductCache.has(key)) {
        licenseProductCache.set(key, licenseProductFor(productName, categoryName))
      }
      return licenseProductCache.get(key)!
    },
    networkingEquipmentTypeFor(name: string) {
      const key = name.trim()
      if (!networkingTypeCache.has(key)) {
        networkingTypeCache.set(key, prisma.networkingEquipmentType.upsert({
          where: { name: key },
          update: {},
          create: { name: key },
        }))
      }
      return networkingTypeCache.get(key)!
    },
  }
}

type ImportCommitContext = ReturnType<typeof createImportCommitContext>

export async function commitImport(input: {
  importType: ImportType
  rows: Array<Record<string, string>>
  mapping: Record<string, string>
  userId: string
  mode?: ImportCommitMode
}) {
  const mode = input.mode || 'CREATE_MISSING'
  const preview = await previewImport({ ...input, mode })
  const errors = preview.issues.filter((issue) => issue.severity === 'error')
  if (errors.length > 0) {
    throw new Error(`Import has ${errors.length} blocking error(s). Run preview and fix required fields.`)
  }

  const context = createImportCommitContext()
  const settledRows = await Promise.allSettled(preview.mappedRows.map(async (row, index): Promise<{ action: 'created' | 'updated' | 'skipped' | 'failed'; model: string; id?: string; row: number; message?: string }> => {
    const reportRow = preview.reportRows[index]
    if (reportRow.action === 'skip') {
      return { action: 'skipped', model: input.importType, id: reportRow.existingId || undefined, row: reportRow.row, message: reportRow.message }
    }

    if (reportRow.action === 'update' && reportRow.existingId) {
      const result = await updateImportedRecord(input.importType, reportRow.existingId, row, context)
      return { action: 'updated', ...result, row: reportRow.row }
    }

    const result = await createImportedRecord(input.importType, row, context)
    return { action: 'created', ...result, row: reportRow.row }
  }))

  const records = settledRows.map((result, index) => {
    if (result.status === 'fulfilled') {
      return result.value
    }

    const reportRow = preview.reportRows[index]
    return {
        action: 'failed',
        model: input.importType,
        row: reportRow?.row || index + 1,
        message: result.reason instanceof Error ? result.reason.message : 'Import row failed',
      } satisfies { action: 'failed'; model: string; row: number; message?: string }
  })

  const created = records.filter((record) => record.action === 'created').length
  const updated = records.filter((record) => record.action === 'updated').length
  const skipped = records.filter((record) => record.action === 'skipped').length
  const failed = records.filter((record) => record.action === 'failed').length

  const job = await prisma.importJob.create({
    data: {
      importType: input.importType,
      status: failed > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED',
      summary: JSON.stringify({
        mode,
        created,
        updated,
        skipped,
        failed,
        totalRows: input.rows.length,
        issues: preview.issues,
        records,
      }),
      mapping: JSON.stringify(input.mapping),
      createdBy: input.userId,
    },
  })

  return { created, updated, skipped, failed, jobId: job.id, records, preview }
}

async function createImportedRecord(type: ImportType, row: Record<string, string>, context: ImportCommitContext) {
  if (type === 'employees') {
    const record = await prisma.employee.create({
        data: {
          name: row.name,
          jobTitle: row.jobTitle || 'Imported',
          officeId: await context.officeIdFor(row.officeName),
          startDate: row.startDate ? new Date(row.startDate) : new Date(),
          endDate: row.endDate ? new Date(row.endDate) : null,
          requestTicket: row.requestTicket || null,
          remoteWork: row.remoteWork || null,
          entity: row.entity || null,
        },
      })
    return { model: 'Employee', id: record.id }
  }

  if (type === 'equipment') {
    const officeId = await context.officeIdFor(row.officeName)
    const equipmentTypeId = await context.equipmentTypeIdFor(row.equipmentTypeName, row.category)
    const record = await withEquipmentIdentityRetry({ officeId, equipmentTypeId }, (identity, client) => client.equipment.create({
        data: {
          equipmentTypeId,
          officeId,
          assetTag: identity.assetTag,
          publicQrToken: identity.publicQrToken,
          serialNumber: row.serialNumber || null,
          imei: row.imei || null,
          status: row.status || 'IN_STOCK',
          lifecycleStage: row.lifecycleStage || 'READY',
          supplier: row.supplier || null,
          purchaseCost: row.purchaseCost ? Number(row.purchaseCost) : null,
          currency: row.currency || null,
          warrantyEndDate: row.warrantyEndDate ? new Date(row.warrantyEndDate) : null,
        },
      }))
    return { model: 'Equipment', id: record.id }
  }

  if (type === 'licenses') {
    const product = await context.licenseProductFor(row.productName, row.categoryName)
    const record = await prisma.license.create({
        data: {
          name: product.name,
          productId: product.id,
          categoryId: product.categoryId,
          licenseType: row.licenseType || (row.licenseKey ? 'KEY' : 'SUBSCRIPTION'),
          licenseKey: row.licenseKey || null,
          purchaseDate: row.purchaseDate ? new Date(row.purchaseDate) : null,
          expirationDate: row.expirationDate ? new Date(row.expirationDate) : null,
          status: row.status || 'ACTIVE',
        },
      })
    return { model: 'License', id: record.id }
  }

  if (type === 'networking') {
    const officeId = await context.officeIdFor(row.officeName)
    const equipmentType = await context.networkingEquipmentTypeFor(row.typeName)
    const record = await withAllocatedAssetTag({
      entity: 'NETWORKING',
      typeSourceKey: equipmentType.id,
      typeLabel: equipmentType.name,
      categorySourceKey: 'default',
      categoryLabel: 'Networking',
    }, (client, assetTag) => client.networkingEquipment.create({
        data: {
          name: row.name,
          assetTag,
          typeId: equipmentType.id,
          officeId,
          ipAddress: row.ipAddress || null,
          macAddress: row.macAddress || null,
          model: row.model || null,
          serialNumber: row.serialNumber || null,
          rack: row.rack || null,
          room: row.room || null,
          port: row.port || null,
        },
      }))
    return { model: 'NetworkingEquipment', id: record.id }
  }

  if (type === 'accessories') {
    const officeId = await context.officeIdFor(row.officeName)
    const record = await withInventoryAssetTagRetry({
      entity: 'accessory',
      officeId,
      categoryName: row.category || null,
      name: row.name,
    }, (identity, client) => client.inventoryAccessory.create({
        data: {
          name: row.name,
          category: row.category || null,
          officeId,
          assetTag: identity.assetTag,
          serialNumber: row.serialNumber || null,
        },
      }))
    return { model: 'InventoryAccessory', id: record.id }
  }

  if (type === 'consumables') {
    const officeId = await context.officeIdFor(row.officeName)
    const existing = await prisma.inventoryConsumable.findUnique({
      where: { name_officeId: { name: row.name, officeId } },
    })
    const record = existing
      ? await prisma.inventoryConsumable.update({
        where: { id: existing.id },
        data: {
          quantity: row.quantity ? Number(row.quantity) : undefined,
          minimumStock: row.minimumStock ? Number(row.minimumStock) : undefined,
          unit: row.unit || undefined,
        },
      })
      : await withInventoryAssetTagRetry({
        entity: 'consumable',
        officeId,
        categoryName: row.category || null,
        name: row.name,
      }, (identity, client) => client.inventoryConsumable.create({
        data: {
          name: row.name,
          category: row.category || null,
          assetTag: identity.assetTag,
          officeId,
          quantity: row.quantity ? Number(row.quantity) : 0,
          minimumStock: row.minimumStock ? Number(row.minimumStock) : 0,
          unit: row.unit || null,
        },
      }))
    return { model: 'InventoryConsumable', id: record.id }
  }

  if (type === 'components') {
    const officeId = await context.officeIdFor(row.officeName)
    const record = await withInventoryAssetTagRetry({
      entity: 'component',
      officeId,
      categoryName: row.componentType || null,
      name: row.name,
    }, (identity, client) => client.inventoryComponent.create({
        data: {
          name: row.name,
          componentType: row.componentType,
          officeId,
          assetTag: identity.assetTag,
          serialNumber: row.serialNumber || null,
          specs: row.specs || null,
        },
      }))
    return { model: 'InventoryComponent', id: record.id }
  }

  throw new Error(`Unsupported import type: ${type}`)
}

async function updateImportedRecord(type: ImportType, id: string, row: Record<string, string>, context: ImportCommitContext) {
  if (type === 'employees') {
    const record = await prisma.employee.update({
      where: { id },
      data: {
        jobTitle: row.jobTitle || undefined,
        officeId: row.officeName ? await context.officeIdFor(row.officeName) : undefined,
        startDate: row.startDate ? new Date(row.startDate) : undefined,
        endDate: row.endDate ? new Date(row.endDate) : undefined,
        requestTicket: row.requestTicket || undefined,
        remoteWork: row.remoteWork || undefined,
        entity: row.entity || undefined,
      },
    })
    return { model: 'Employee', id: record.id }
  }

  if (type === 'equipment') {
    const equipmentTypeId = row.equipmentTypeName ? await context.equipmentTypeIdFor(row.equipmentTypeName, row.category) : undefined
    const record = await prisma.equipment.update({
      where: { id },
      data: {
        equipmentTypeId,
        officeId: row.officeName ? await context.officeIdFor(row.officeName) : undefined,
        serialNumber: row.serialNumber || undefined,
        imei: row.imei || undefined,
        status: row.status || undefined,
        lifecycleStage: row.lifecycleStage || undefined,
        supplier: row.supplier || undefined,
        purchaseCost: row.purchaseCost ? Number(row.purchaseCost) : undefined,
        currency: row.currency || undefined,
        warrantyEndDate: row.warrantyEndDate ? new Date(row.warrantyEndDate) : undefined,
      },
    })
    return { model: 'Equipment', id: record.id }
  }

  if (type === 'licenses') {
    const product = row.productName && row.categoryName ? await context.licenseProductFor(row.productName, row.categoryName) : null
    const record = await prisma.license.update({
      where: { id },
      data: {
        ...(product ? { name: product.name, productId: product.id, categoryId: product.categoryId } : {}),
        licenseType: row.licenseType || undefined,
        purchaseDate: row.purchaseDate ? new Date(row.purchaseDate) : undefined,
        expirationDate: row.expirationDate ? new Date(row.expirationDate) : undefined,
        status: row.status || undefined,
      },
    })
    return { model: 'License', id: record.id }
  }

  if (type === 'networking') {
    const equipmentType = row.typeName ? await context.networkingEquipmentTypeFor(row.typeName) : null
    const record = await prisma.networkingEquipment.update({
      where: { id },
      data: {
        name: row.name || undefined,
        typeId: equipmentType?.id,
        officeId: row.officeName ? await context.officeIdFor(row.officeName) : undefined,
        ipAddress: row.ipAddress || undefined,
        macAddress: row.macAddress || undefined,
        model: row.model || undefined,
        serialNumber: row.serialNumber || undefined,
        rack: row.rack || undefined,
        room: row.room || undefined,
        port: row.port || undefined,
      },
    })
    return { model: 'NetworkingEquipment', id: record.id }
  }

  if (type === 'accessories') {
    const record = await prisma.inventoryAccessory.update({
      where: { id },
      data: {
        name: row.name || undefined,
        category: row.category || undefined,
        officeId: row.officeName ? await context.officeIdFor(row.officeName) : undefined,
        serialNumber: row.serialNumber || undefined,
      },
    })
    return { model: 'InventoryAccessory', id: record.id }
  }

  if (type === 'consumables') {
    const record = await prisma.inventoryConsumable.update({
      where: { id },
      data: {
        category: row.category || undefined,
        quantity: row.quantity ? Number(row.quantity) : undefined,
        minimumStock: row.minimumStock ? Number(row.minimumStock) : undefined,
        unit: row.unit || undefined,
      },
    })
    return { model: 'InventoryConsumable', id: record.id }
  }

  if (type === 'components') {
    const record = await prisma.inventoryComponent.update({
      where: { id },
      data: {
        name: row.name || undefined,
        componentType: row.componentType || undefined,
        officeId: row.officeName ? await context.officeIdFor(row.officeName) : undefined,
        serialNumber: row.serialNumber || undefined,
        specs: row.specs || undefined,
      },
    })
    return { model: 'InventoryComponent', id: record.id }
  }

  throw new Error(`Unsupported import type: ${type}`)
}
