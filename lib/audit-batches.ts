export function isSecondaryEquipmentBatchDetails(details: string | null | undefined): boolean {
  if (!details) return false

  try {
    const parsed = JSON.parse(details)
    return Number(parsed.quantity) > 1 && Number(parsed.itemNumber) > 1
  } catch {
    return false
  }
}
