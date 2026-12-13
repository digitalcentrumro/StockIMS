export function normalizeConsumableUnit(unit: string | null | undefined) {
  return unit?.trim().toLocaleLowerCase() || 'unit'
}

export function formatConsumableUnit(unit: string | null | undefined, quantity: number) {
  const normalized = normalizeConsumableUnit(unit)
  if (Math.abs(quantity) === 1) return normalized
  if (normalized === 'box') return 'boxes'
  if (normalized.endsWith('s')) return normalized
  return `${normalized}s`
}

export function formatConsumableQuantity(quantity: number, unit: string | null | undefined) {
  return `${quantity} ${formatConsumableUnit(unit, quantity)}`
}
