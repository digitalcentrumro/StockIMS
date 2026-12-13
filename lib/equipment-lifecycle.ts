export const EQUIPMENT_LIFECYCLE_STAGES = [
  'ORDERED',
  'RECEIVED',
  'IN_PREP',
  'READY',
  'ASSIGNED',
  'IN_REPAIR',
  'LOST',
  'STOLEN',
  'RETIRED',
  'DISPOSED',
] as const

export type EquipmentLifecycleStage = (typeof EQUIPMENT_LIFECYCLE_STAGES)[number]

export function isEquipmentLifecycleStage(value: unknown): value is EquipmentLifecycleStage {
  return typeof value === 'string' && EQUIPMENT_LIFECYCLE_STAGES.includes(value as EquipmentLifecycleStage)
}

export function formatLifecycleStage(value: string | null | undefined) {
  if (!value) return 'READY'
  return value.replace(/_/g, ' ')
}

