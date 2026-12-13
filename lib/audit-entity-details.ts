import { formatEquipmentIdentity } from './audit-equipment-details'

export function formatLicenseProductAuditDetails(
  action: string,
  productName: string,
  options: { archived?: boolean } = {},
): string {
  if (action === 'DELETE') return `Deleted license product "${productName}"`
  if (action === 'UPDATE' && options.archived) {
    return `Archived license product "${productName}"; historical records were retained`
  }
  if (action === 'UPDATE') return `Updated license product "${productName}"`
  if (action === 'CREATE') return `Created license product "${productName}"`
  return `${action} license product "${productName}"`
}

export function formatOfficeEquipmentTransferAuditDetails(options: {
  equipmentName: string
  serialNumber?: unknown
  fromOfficeName?: string | null
  toOfficeName?: string | null
}): string {
  const equipment = formatEquipmentIdentity(options.equipmentName, options.serialNumber)
  return `Transferred ${equipment} from ${options.fromOfficeName || 'Unknown Office'} to ${options.toOfficeName || 'Unknown Office'}`
}
