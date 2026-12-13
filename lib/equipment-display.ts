export interface EquipmentIdentityCategory {
  name?: string | null
  requiresSerialNumber?: boolean | null
  requiresImei?: boolean | null
}

export interface EquipmentIdentityType {
  category?: string | null
  equipmentCategory?: EquipmentIdentityCategory | null
}

export interface EquipmentIdentityRecord {
  serialNumber?: string | null
  imei?: string | null
  equipmentType?: EquipmentIdentityType | null
}

export interface EquipmentAssignmentRecord {
  employee?: {
    endDate?: string | Date | null
  } | null
}

export interface EquipmentStatusRecord {
  status?: string | null
  assignments?: EquipmentAssignmentRecord[] | null
  officeAssignment?: unknown
}

function categoryName(input?: EquipmentIdentityType | null) {
  return (input?.equipmentCategory?.name || input?.category || '').toLowerCase()
}

export function categoryRequiresSerialNumber(input?: EquipmentIdentityType | null) {
  if (typeof input?.equipmentCategory?.requiresSerialNumber === 'boolean') {
    return input.equipmentCategory.requiresSerialNumber
  }

  const name = categoryName(input)
  return Boolean(name && !/(accessor|consumable)/i.test(name))
}

export function categoryRequiresImei(input?: EquipmentIdentityType | null) {
  if (typeof input?.equipmentCategory?.requiresImei === 'boolean') {
    return input.equipmentCategory.requiresImei
  }

  return /(phone|mobile|tablet)/i.test(categoryName(input))
}

export function shouldDisplaySerialNumber(equipment: EquipmentIdentityRecord) {
  return Boolean(equipment.serialNumber) || categoryRequiresSerialNumber(equipment.equipmentType)
}

export function shouldDisplayImei(equipment: EquipmentIdentityRecord) {
  return Boolean(equipment.imei) || categoryRequiresImei(equipment.equipmentType)
}

export function hasOffboardedAssignee(equipment: EquipmentStatusRecord) {
  return Boolean(
    equipment.assignments?.some((assignment) => assignment.employee?.endDate)
  )
}

export function getEffectiveEquipmentStatus(equipment: EquipmentStatusRecord) {
  if (equipment.status === 'IN_REPAIR') return 'IN_REPAIR'
  if (equipment.officeAssignment) return 'OFFICE_EQUIPMENT'
  if (equipment.status === 'ASSIGNED' && hasOffboardedAssignee(equipment)) {
    return 'NEEDS_RETRIEVAL'
  }
  return equipment.status || 'UNKNOWN'
}

export function formatEquipmentStatusLabel(status: string | null | undefined) {
  if (status === 'TRANSFERRED' || status === 'NEEDS_RETRIEVAL') return 'Needs Retrieval'
  const labels: Record<string, string> = {
    IN_STOCK: 'In Stock',
    ASSIGNED: 'Assigned',
    IN_REPAIR: 'In Repair',
    RECOVERED: 'Recovered',
    RETIRED: 'Retired',
    OFFICE_EQUIPMENT: 'Office Equipment',
  }
  return status ? labels[status] || status.replace(/_/g, ' ') : '-'
}
