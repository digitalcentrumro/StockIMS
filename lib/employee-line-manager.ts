export interface EmployeeLineManagerContext {
  id: string
  lineManager: string | null
  officeId: string
  entity: string | null
  startDate: Date | string
}

export interface EmployeeLineManagerCandidate {
  id: string
  name: string
  officeId: string
  entity: string | null
  startDate: Date | string
  endDate: Date | string | null
}

function normalizedName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}

function dateValue(value: Date | string | null): number {
  if (!value) return Number.POSITIVE_INFINITY
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? Number.POSITIVE_INFINITY : date.getTime()
}

function isActiveAt(candidate: EmployeeLineManagerCandidate, referenceDate: number): boolean {
  const startedAt = dateValue(candidate.startDate)
  const endedAt = candidate.endDate ? dateValue(candidate.endDate) : Number.POSITIVE_INFINITY
  return startedAt <= referenceDate && endedAt >= referenceDate
}

function dateDistance(value: Date | string, referenceDate: number): number {
  const timestamp = dateValue(value)
  return Number.isFinite(timestamp) && Number.isFinite(referenceDate)
    ? Math.abs(timestamp - referenceDate)
    : Number.MAX_SAFE_INTEGER
}

/**
 * Resolve legacy text-only line managers to a real employee profile.
 * Exact names always win. Older imports and QA data may omit the employee-code
 * suffix, so those candidates are ranked by employment dates and shared context.
 */
export function chooseEmployeeLineManager(
  employee: EmployeeLineManagerContext,
  candidates: EmployeeLineManagerCandidate[],
): Pick<EmployeeLineManagerCandidate, 'id' | 'name'> | null {
  if (!employee.lineManager?.trim()) return null

  const managerName = normalizedName(employee.lineManager)
  const referenceDate = dateValue(employee.startDate)
  const matchingCandidates = candidates.filter((candidate) => {
    if (candidate.id === employee.id) return false
    const candidateName = normalizedName(candidate.name)
    return candidateName === managerName || candidateName.startsWith(`${managerName} `)
  })

  matchingCandidates.sort((left, right) => {
    const leftName = normalizedName(left.name)
    const rightName = normalizedName(right.name)
    const comparisons = [
      Number(rightName === managerName) - Number(leftName === managerName),
      Number(isActiveAt(right, referenceDate)) - Number(isActiveAt(left, referenceDate)),
      Number(right.entity === employee.entity) - Number(left.entity === employee.entity),
      Number(right.officeId === employee.officeId) - Number(left.officeId === employee.officeId),
      dateDistance(left.startDate, referenceDate) - dateDistance(right.startDate, referenceDate),
      left.name.localeCompare(right.name),
      left.id.localeCompare(right.id),
    ]
    return comparisons.find((comparison) => comparison !== 0) ?? 0
  })

  const selected = matchingCandidates[0]
  return selected ? { id: selected.id, name: selected.name } : null
}
