export function historyMinuteKey(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toISOString().slice(0, 16)
}

/**
 * Parse an HTML date input as a local calendar date. `new Date('yyyy-MM-dd')`
 * is UTC-based, which shifts the boundary for users outside UTC. Keeping the
 * calendar date local makes quick-range filters include the whole selected day.
 */
export function historyDateBoundary(value: string, endOfDay = false) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return new Date(Number.NaN)

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (endOfDay) date.setHours(23, 59, 59, 999)
  else date.setHours(0, 0, 0, 0)
  return date
}

/** Convert a browser calendar date into a UTC instant using its timezone offset. */
export function dateInputToUtc(value: string, timezoneOffsetMinutes = 0, endOfDay = false) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return new Date(Number.NaN)

  const date = new Date(Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  ) + timezoneOffsetMinutes * 60_000)
  return date
}
