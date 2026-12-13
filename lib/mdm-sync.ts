import { prisma } from '@/lib/prisma'
import { withEquipmentIdentityRetry } from '@/lib/equipment-identity'

export const MDM_SYNC_PROVIDERS = ['mdm_entra', 'mdm_intune', 'mdm_jamf'] as const
export type MdmSyncProvider = (typeof MDM_SYNC_PROVIDERS)[number]
export type MdmSyncMode = 'PREVIEW' | 'CREATE_MISSING' | 'UPDATE_SELECTED'

export interface MdmPreviewRow {
  row: number
  action: 'create' | 'update' | 'skip' | 'error'
  entity: 'Employee' | 'Equipment'
  identifier: string
  existingId: string | null
  mapped: Record<string, string>
  message: string
}

export interface MdmSyncSummary {
  provider: MdmSyncProvider
  mode: MdmSyncMode
  totalRows: number
  create: number
  update: number
  skip: number
  error: number
  records: MdmPreviewRow[]
  message: string
}

export function isMdmSyncProvider(provider: string): provider is MdmSyncProvider {
  return MDM_SYNC_PROVIDERS.includes(provider as MdmSyncProvider)
}

export function parseMdmSampleRows(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
  if (typeof value !== 'string' || !value.trim()) return []
  const parsed = JSON.parse(value)
  if (Array.isArray(parsed)) return parsed.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
  if (Array.isArray(parsed.value)) return parsed.value.filter((row: unknown): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
  if (Array.isArray(parsed.records)) return parsed.records.filter((row: unknown): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
  return []
}

function mapExternalRow(row: Record<string, unknown>, mapping: Record<string, unknown>) {
  const mapped: Record<string, string> = {}
  for (const [sourceField, targetField] of Object.entries(mapping)) {
    if (typeof targetField !== 'string') continue
    const value = row[sourceField]
    if (value !== undefined && value !== null) mapped[targetField] = String(value).trim()
  }

  for (const [key, value] of Object.entries(row)) {
    if (mapped[key] || value === undefined || value === null) continue
    mapped[key] = String(value).trim()
  }

  return mapped
}

function identifierFor(provider: MdmSyncProvider, mapped: Record<string, string>) {
  if (provider === 'mdm_entra') return mapped.username || mapped.email || mapped.userPrincipalName || mapped.name || ''
  return mapped.assetTag || mapped.serialNumber || mapped.imei || mapped.deviceName || mapped.name || ''
}

async function officeIdForOrCreate(name: string) {
  const normalized = name.trim() || 'Imported'
  const office = await prisma.office.upsert({
    where: { name: normalized },
    update: {},
    create: { name: normalized },
  })
  return office.id
}

function mdmEquipmentTypeIdFor(typeName: string) {
  return `mdm-${typeName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`
}

function createMdmCommitContext() {
  const officeCache = new Map<string, Promise<string>>()
  const equipmentTypeCache = new Map<string, ReturnType<typeof prisma.equipmentType.upsert>>()

  return {
    officeIdForOrCreate(name: string) {
      const key = (name.trim() || 'Imported')
      if (!officeCache.has(key)) {
        officeCache.set(key, officeIdForOrCreate(key))
      }
      return officeCache.get(key)!
    },
    equipmentTypeFor(record: MdmPreviewRow) {
      const typeName = record.mapped.equipmentTypeName || record.mapped.model || record.mapped.deviceName || 'Imported MDM Device'
      const category = record.mapped.category || 'MDM Imported'
      const cacheKey = `${typeName}|${category}`
      if (!equipmentTypeCache.has(cacheKey)) {
        const id = mdmEquipmentTypeIdFor(typeName)
        equipmentTypeCache.set(cacheKey, prisma.equipmentType.upsert({
          where: { id },
          update: { name: typeName, category },
          create: {
            id,
            name: typeName,
            category,
            isCustom: false,
          },
        }))
      }
      return equipmentTypeCache.get(cacheKey)!
    },
  }
}

type MdmCommitContext = ReturnType<typeof createMdmCommitContext>

async function findExistingEmployee(mapped: Record<string, string>) {
  const name = mapped.name || mapped.displayName || mapped.username
  const officeName = mapped.office || mapped.officeName || mapped.officeLocation
  if (!name || !officeName) return null
  const office = await prisma.office.findUnique({ where: { name: officeName }, select: { id: true } })
  if (!office) return null
  return prisma.employee.findFirst({ where: { name, officeId: office.id }, select: { id: true, name: true } })
}

async function findExistingEquipment(mapped: Record<string, string>) {
  const or: Array<Record<string, string>> = []
  if (mapped.assetTag) or.push({ assetTag: mapped.assetTag })
  if (mapped.serialNumber) or.push({ serialNumber: mapped.serialNumber })
  if (mapped.imei) or.push({ imei: mapped.imei })
  if (or.length === 0) return null
  return prisma.equipment.findFirst({ where: { OR: or }, select: { id: true, assetTag: true, serialNumber: true, imei: true } })
}

export async function previewMdmSync(input: {
  provider: MdmSyncProvider
  mode: MdmSyncMode
  mapping: Record<string, unknown>
  rows: Array<Record<string, unknown>>
}) {
  const records = await Promise.all(input.rows.map(async (row, index): Promise<MdmPreviewRow> => {
    const mapped = mapExternalRow(row, input.mapping)
    const identifier = identifierFor(input.provider, mapped)
    const entity = input.provider === 'mdm_entra' ? 'Employee' : 'Equipment'

    if (!identifier) {
      return {
        row: index + 1,
        action: 'error',
        entity,
        identifier: '',
        existingId: null,
        mapped,
        message: 'Missing identifier after mapping.',
      }
    }

    const existing = entity === 'Employee'
      ? await findExistingEmployee(mapped)
      : await findExistingEquipment(mapped)

    return {
      row: index + 1,
      action: existing ? (input.mode === 'UPDATE_SELECTED' ? 'update' : 'skip') : 'create',
      entity,
      identifier,
      existingId: existing?.id || null,
      mapped,
      message: existing
        ? input.mode === 'UPDATE_SELECTED'
          ? `Will update existing ${entity.toLowerCase()}.`
          : `Matched existing ${entity.toLowerCase()}; will skip.`
        : `Will create missing ${entity.toLowerCase()}.`,
    }
  }))

  const counts = records.reduce(
    (totals, row) => {
      totals[row.action] += 1
      return totals
    },
    { create: 0, update: 0, skip: 0, error: 0 },
  )

  return {
    provider: input.provider,
    mode: input.mode,
    totalRows: input.rows.length,
    ...counts,
    records,
    message: input.rows.length
      ? `Preview completed: ${counts.create} create, ${counts.update} update, ${counts.skip} skip, ${counts.error} error.`
      : 'No sample/export rows were provided. Paste a JSON export to preview offline mapping.',
  } satisfies MdmSyncSummary
}

export async function commitMdmSync(input: {
  provider: MdmSyncProvider
  mode: Exclude<MdmSyncMode, 'PREVIEW'>
  mapping: Record<string, unknown>
  rows: Array<Record<string, unknown>>
}) {
  const preview = await previewMdmSync(input)
  const context = createMdmCommitContext()
  const settledRecords = await Promise.allSettled(preview.records.map((record) => commitMdmRecord(record, context)))
  const created = settledRecords.filter((result) => result.status === 'fulfilled' && result.value === 'created').length
  const updated = settledRecords.filter((result) => result.status === 'fulfilled' && result.value === 'updated').length
  const skipped = settledRecords.filter((result) => result.status === 'fulfilled' && result.value === 'skipped').length
  const failed = settledRecords.filter((result) => result.status === 'rejected').length

  return {
    ...preview,
    create: created,
    update: updated,
    skip: skipped,
    error: preview.error + failed,
    message: `Commit completed: ${created} created, ${updated} updated, ${skipped} skipped, ${preview.error + failed} errors.`,
  } satisfies MdmSyncSummary
}

async function commitMdmRecord(record: MdmPreviewRow, context: MdmCommitContext) {
  if (record.action === 'error') return 'error' as const
  if (record.action === 'skip') return 'skipped' as const

  if (record.entity === 'Employee') {
    const name = record.mapped.name || record.mapped.displayName || record.mapped.username
    const officeName = record.mapped.office || record.mapped.officeName || record.mapped.officeLocation || 'Imported'
    const officeId = await context.officeIdForOrCreate(officeName)
    if (record.action === 'update' && record.existingId) {
      await prisma.employee.update({
        where: { id: record.existingId },
        data: {
          name,
          jobTitle: record.mapped.jobTitle || record.mapped.title || undefined,
          officeId,
          remoteWork: record.mapped.remoteWork || undefined,
          entity: record.mapped.entity || undefined,
        },
      })
      return 'updated' as const
    }

    await prisma.employee.create({
      data: {
        name,
        jobTitle: record.mapped.jobTitle || record.mapped.title || 'Imported',
        officeId,
        startDate: record.mapped.startDate ? new Date(record.mapped.startDate) : new Date(),
        remoteWork: record.mapped.remoteWork || null,
        entity: record.mapped.entity || null,
      },
    })
    return 'created' as const
  }

  const officeName = record.mapped.office || record.mapped.officeName || record.mapped.officeLocation || 'Imported'
  const [officeId, equipmentType] = await Promise.all([
    context.officeIdForOrCreate(officeName),
    context.equipmentTypeFor(record),
  ])

  if (record.action === 'update' && record.existingId) {
    await prisma.equipment.update({
      where: { id: record.existingId },
      data: {
        equipmentTypeId: equipmentType.id,
        officeId,
        serialNumber: record.mapped.serialNumber || undefined,
        imei: record.mapped.imei || undefined,
        status: record.mapped.status || undefined,
      },
    })
    return 'updated' as const
  }

  await withEquipmentIdentityRetry({
    officeId,
    equipmentTypeId: equipmentType.id,
  }, (identity, client) => client.equipment.create({
    data: {
      equipmentTypeId: equipmentType.id,
      officeId,
      assetTag: identity.assetTag,
      publicQrToken: identity.publicQrToken,
      serialNumber: record.mapped.serialNumber || null,
      imei: record.mapped.imei || null,
      status: record.mapped.status || 'IN_STOCK',
      lifecycleStage: record.mapped.lifecycleStage || 'RECEIVED',
    },
  }))
  return 'created' as const
}
