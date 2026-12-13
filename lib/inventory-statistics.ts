import { getEffectiveEquipmentStatus, type EquipmentStatusRecord } from '@/lib/equipment-display'

export type InventoryStatusRow = {
  status?: string | null
}

export type EquipmentStatisticsRow = EquipmentStatusRecord & {
  equipmentTypeId: string
  officeId: string
}

export type EquipmentInventorySummary = {
  total: number
  inStock: number
  assigned: number
  needsRetrieval: number
  inRepair: number
  recovered: number
  retired: number
  officeEquipment: number
}

export type EquipmentStatusCount = {
  status: string
  count: number
}

export function countStatuses(rows: InventoryStatusRow[]): EquipmentStatusCount[] {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const status = row.status || 'UNKNOWN'
    counts.set(status, (counts.get(status) || 0) + 1)
  }

  return Array.from(counts.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([status, count]) => ({ status, count }))
}

export function summarizeEquipmentRows(rows: EquipmentStatisticsRow[]) {
  const summary: EquipmentInventorySummary = {
    total: rows.length,
    inStock: 0,
    assigned: 0,
    needsRetrieval: 0,
    inRepair: 0,
    recovered: 0,
    retired: 0,
    officeEquipment: 0,
  }
  const effectiveRows: Array<EquipmentStatisticsRow & { effectiveStatus: string }> = []

  for (const row of rows) {
    if (row.status === 'IN_STOCK') summary.inStock += 1
    if (row.status === 'ASSIGNED') summary.assigned += 1
    if (row.status === 'IN_REPAIR') summary.inRepair += 1
    if (row.status === 'RECOVERED') summary.recovered += 1
    if (row.status === 'RETIRED') summary.retired += 1
    if (row.officeAssignment) summary.officeEquipment += 1

    const effectiveStatus = getEffectiveEquipmentStatus(row)
    if (effectiveStatus === 'NEEDS_RETRIEVAL') summary.needsRetrieval += 1
    effectiveRows.push({ ...row, effectiveStatus })
  }

  return {
    summary,
    rawByStatus: countStatuses(rows),
    effectiveByStatus: countStatuses(effectiveRows.map((row) => ({ status: row.effectiveStatus }))),
    effectiveRows,
  }
}

export function summarizeConsumableRows(rows: Array<{ quantity: number; isLowStock: boolean }>) {
  return {
    total: rows.length,
    stocked: rows.filter((row) => row.quantity > 0).length,
    lowStock: rows.filter((row) => row.isLowStock).length,
  }
}
