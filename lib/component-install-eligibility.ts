import { categoryRequiresImei, type EquipmentIdentityType } from '@/lib/equipment-display'

export interface ComponentInstallEquipment {
  imei?: string | null
  status?: string | null
  lifecycleStage?: string | null
  equipmentType?: (EquipmentIdentityType & { name?: string | null; isCustom?: boolean | null }) | null
}

const INSTALL_HOST_CATEGORY_PATTERN = /\b(laptops?|desktops?|workstations?|computers?|servers?|pcs?)\b/i

export function isEligibleComponentInstallEquipment(equipment: ComponentInstallEquipment) {
  const categoryName = (
    equipment.equipmentType?.equipmentCategory?.name
    || equipment.equipmentType?.category
    || ''
  ).trim()

  if (['RETIRED', 'DISPOSED'].includes(equipment.status || '')) return false
  if (['RETIRED', 'DISPOSED'].includes(equipment.lifecycleStage || '')) return false
  if (equipment.imei?.trim() || categoryRequiresImei(equipment.equipmentType)) return false
  if (/(accessor|consumable)/i.test(categoryName)) return false

  return Boolean(equipment.equipmentType?.isCustom || INSTALL_HOST_CATEGORY_PATTERN.test(categoryName))
}
