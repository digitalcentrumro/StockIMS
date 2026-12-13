export interface InventoryConsumableAuditSummary {
  name: string
  category: string
  officeName: string
  quantity?: unknown
  nextQuantity?: unknown
  unit?: string | null
}

export function formatInventoryConsumableAuditDetails(
  action: string,
  summary: InventoryConsumableAuditSummary,
): string {
  const unit = summary.unit || 'units'
  const quantity = summary.quantity ?? 0
  const numericQuantity = Number(quantity)
  const consumedQuantity = Number.isFinite(numericQuantity) ? Math.abs(numericQuantity) : 0

  switch (action) {
    case 'CREATE':
      return `Added ${summary.name} to Consumables Inventory in category ${summary.category} at ${summary.officeName}`
    case 'UPDATE':
      return `Updated ${summary.name} in Consumables Inventory in category ${summary.category} at ${summary.officeName}`
    case 'DELETE':
      return `Deleted ${summary.name} from Consumables Inventory in category ${summary.category} at ${summary.officeName}`
    case 'ADD':
      return `Added ${quantity} ${unit} of ${summary.name} to ${summary.officeName} stock`
    case 'CONSUME':
      return `Consumed ${consumedQuantity} ${unit} of ${summary.name} from ${summary.officeName} stock`
    case 'ADJUST':
      return `Adjusted ${summary.name} stock to ${summary.nextQuantity ?? quantity} ${unit} at ${summary.officeName}`
    default:
      return `${action.replaceAll('_', ' ')} ${summary.name} in Consumables Inventory at ${summary.officeName}`
  }
}

const ISO_DATE_TIME_PATTERN = /\b(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z\b/g
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

export function formatAuditDate(value: unknown): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) return null
  return `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`
}

export function humanizeIsoDatesInAuditText(text: string): string {
  return text.replace(ISO_DATE_TIME_PATTERN, (match, year: string, month: string, day: string) => {
    const monthName = MONTH_NAMES[Number(month) - 1]
    if (!monthName) return match
    return `${monthName} ${Number(day)}, ${year}`
  })
}
