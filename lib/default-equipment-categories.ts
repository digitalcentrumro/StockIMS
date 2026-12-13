export type DefaultEquipmentCategory = {
  name: string
  assignmentType: 'EMPLOYEE' | 'OFFICE'
  requiresSerialNumber: boolean
  requiresImei: boolean
  iconType: 'POOL'
  iconKey: string
}

export const DEFAULT_EQUIPMENT_CATEGORIES: DefaultEquipmentCategory[] = [
  { name: 'Laptops', assignmentType: 'EMPLOYEE', requiresSerialNumber: true, requiresImei: false, iconType: 'POOL', iconKey: 'laptop' },
  { name: 'Monitors', assignmentType: 'EMPLOYEE', requiresSerialNumber: true, requiresImei: false, iconType: 'POOL', iconKey: 'monitor' },
  { name: 'Phones', assignmentType: 'EMPLOYEE', requiresSerialNumber: true, requiresImei: true, iconType: 'POOL', iconKey: 'phone' },
  { name: 'Tablets', assignmentType: 'EMPLOYEE', requiresSerialNumber: true, requiresImei: true, iconType: 'POOL', iconKey: 'tablet' },
  { name: 'Workstations', assignmentType: 'EMPLOYEE', requiresSerialNumber: false, requiresImei: false, iconType: 'POOL', iconKey: 'desktop' },
  { name: 'Audio / Video', assignmentType: 'OFFICE', requiresSerialNumber: true, requiresImei: false, iconType: 'POOL', iconKey: 'speaker' },
  { name: 'Printers & Scanners', assignmentType: 'OFFICE', requiresSerialNumber: true, requiresImei: false, iconType: 'POOL', iconKey: 'printer' },
]
