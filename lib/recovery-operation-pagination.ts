export type RecoveryOperationRow = {
  id: string
  fromEmployeeId: string
  recoveredById: string | null
  recoveryDate: Date
}

export function getRecoveryOperationKey(row: RecoveryOperationRow) {
  const minute = Math.floor(row.recoveryDate.getTime() / 60_000)
  return `${row.fromEmployeeId}:${row.recoveredById || 'system'}:${minute}`
}

export function selectRecoveryOperationPage(
  rows: RecoveryOperationRow[],
  page: number,
  pageSize: number,
) {
  const operations = new Map<string, string[]>()
  for (const row of rows) {
    const key = getRecoveryOperationKey(row)
    const ids = operations.get(key)
    if (ids) ids.push(row.id)
    else operations.set(key, [row.id])
  }

  const skip = (Math.max(1, page) - 1) * pageSize
  return {
    recordIds: Array.from(operations.values()).slice(skip, skip + pageSize).flat(),
    totalOperations: operations.size,
  }
}
