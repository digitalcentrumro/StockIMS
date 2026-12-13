import { getCostSettings } from '@/lib/cost-settings-server'
import { getLicenseInventorySettings } from '@/lib/license-inventory-settings-server'
import { prisma } from '@/lib/prisma'

export const INVENTORY_COST_CATEGORIES = [
  'Equipment',
  'Accessories',
  'Consumables',
  'Components',
  'Licenses',
] as const

export type InventoryCostCategory = (typeof INVENTORY_COST_CATEGORIES)[number]

export type InventoryCostEvent = {
  createdAt: Date
  value: number
}

export type OfficeCostSummary = {
  officeId: string
  label: string
  value: number
  breakdown: Record<InventoryCostCategory, number>
}

export type InventoryCostStatistics = {
  enabled: boolean
  currency: string
  totalValue: number
  stockValues: Array<{ label: InventoryCostCategory; value: number }>
  officeCosts: OfficeCostSummary[]
  historicalCostEvents: InventoryCostEvent[]
  unallocatedLicenseValue: number
}

type InventoryCostStatisticsOptions = {
  officeIds?: string[]
  licenseCategoryIds?: string[]
}

const money = (value: unknown) => Number(value || 0)

function emptyBreakdown(): Record<InventoryCostCategory, number> {
  return {
    Equipment: 0,
    Accessories: 0,
    Consumables: 0,
    Components: 0,
    Licenses: 0,
  }
}

export async function getInventoryCostStatistics(
  options: InventoryCostStatisticsOptions = {},
): Promise<InventoryCostStatistics> {
  const [costSettings, licenseInventorySettings] = await Promise.all([
    getCostSettings(),
    getLicenseInventorySettings(),
  ])

  const emptyResult: InventoryCostStatistics = {
    enabled: costSettings.enabled,
    currency: costSettings.currency,
    totalValue: 0,
    stockValues: INVENTORY_COST_CATEGORIES.map((label) => ({ label, value: 0 })),
    officeCosts: [],
    historicalCostEvents: [],
    unallocatedLicenseValue: 0,
  }

  if (!costSettings.enabled) return emptyResult

  const officeFilter = options.officeIds === undefined
    ? undefined
    : { in: options.officeIds }
  const licenseCategoryFilter = options.licenseCategoryIds === undefined
    ? undefined
    : { in: options.licenseCategoryIds }

  const [offices, equipment, accessories, consumables, components, storedLicenses] = await Promise.all([
    prisma.office.findMany({
      where: officeFilter ? { id: officeFilter } : undefined,
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
    prisma.equipment.findMany({
      where: { purchaseCost: { not: null }, ...(officeFilter ? { officeId: officeFilter } : {}) },
      select: { purchaseCost: true, status: true, createdAt: true, officeId: true },
    }),
    prisma.inventoryAccessory.findMany({
      where: { unitCost: { not: null }, ...(officeFilter ? { officeId: officeFilter } : {}) },
      select: { unitCost: true, status: true, createdAt: true, officeId: true },
    }),
    prisma.inventoryConsumable.findMany({
      where: { quantity: { gt: 0 }, unitCost: { not: null }, ...(officeFilter ? { officeId: officeFilter } : {}) },
      select: { unitCost: true, quantity: true, createdAt: true, officeId: true },
    }),
    prisma.inventoryComponent.findMany({
      where: { unitCost: { not: null }, ...(officeFilter ? { officeId: officeFilter } : {}) },
      select: { unitCost: true, status: true, createdAt: true, officeId: true },
    }),
    licenseInventorySettings.mode === 'DIGITAL'
      ? prisma.license.findMany({
          where: {
            unitCost: { not: null },
            ...(licenseCategoryFilter ? { categoryId: licenseCategoryFilter } : {}),
            ...(officeFilter ? { assignedEmployees: { some: { employee: { officeId: officeFilter } } } } : {}),
          },
          select: {
            unitCost: true,
            status: true,
            createdAt: true,
            assignedEmployees: {
              ...(officeFilter ? { where: { employee: { officeId: officeFilter } } } : {}),
              select: { employee: { select: { officeId: true } } },
            },
          },
        })
      : Promise.resolve([]),
  ])

  const activeEquipment = equipment.filter((item) => ['IN_STOCK', 'ASSIGNED'].includes(item.status))
  const activeAccessories = accessories.filter((item) => ['IN_STOCK', 'ASSIGNED'].includes(item.status))
  const activeComponents = components.filter((item) => ['IN_STOCK', 'INSTALLED'].includes(item.status))
  const activeLicenses = storedLicenses.filter((item) => ['ACTIVE', 'RENEWAL_NEEDED'].includes(item.status))

  const stockValues: InventoryCostStatistics['stockValues'] = [
    { label: 'Equipment', value: activeEquipment.reduce((sum, item) => sum + money(item.purchaseCost), 0) },
    { label: 'Accessories', value: activeAccessories.reduce((sum, item) => sum + money(item.unitCost), 0) },
    { label: 'Consumables', value: consumables.reduce((sum, item) => sum + money(item.unitCost) * item.quantity, 0) },
    { label: 'Components', value: activeComponents.reduce((sum, item) => sum + money(item.unitCost), 0) },
    { label: 'Licenses', value: activeLicenses.reduce((sum, item) => sum + money(item.unitCost), 0) },
  ]

  const officeCostsById = new Map(offices.map((office) => [office.id, {
    officeId: office.id,
    label: office.name,
    value: 0,
    breakdown: emptyBreakdown(),
  }]))

  const addOfficeCost = (officeId: string, category: InventoryCostCategory, value: number) => {
    const summary = officeCostsById.get(officeId)
    if (!summary || value <= 0) return
    summary.breakdown[category] += value
    summary.value += value
  }

  activeEquipment.forEach((item) => addOfficeCost(item.officeId, 'Equipment', money(item.purchaseCost)))
  activeAccessories.forEach((item) => addOfficeCost(item.officeId, 'Accessories', money(item.unitCost)))
  consumables.forEach((item) => addOfficeCost(item.officeId, 'Consumables', money(item.unitCost) * item.quantity))
  activeComponents.forEach((item) => addOfficeCost(item.officeId, 'Components', money(item.unitCost)))

  let unallocatedLicenseValue = 0
  activeLicenses.forEach((license) => {
    const officeIds = Array.from(new Set(license.assignedEmployees.map((assignment) => assignment.employee.officeId)))
    const value = money(license.unitCost)
    if (officeIds.length === 0) {
      unallocatedLicenseValue += value
      return
    }
    const allocatedValue = value / officeIds.length
    officeIds.forEach((officeId) => addOfficeCost(officeId, 'Licenses', allocatedValue))
  })

  const historicalCostEvents: InventoryCostEvent[] = [
    ...equipment.map((item) => ({ createdAt: item.createdAt, value: money(item.purchaseCost) })),
    ...accessories.map((item) => ({ createdAt: item.createdAt, value: money(item.unitCost) })),
    ...consumables.map((item) => ({ createdAt: item.createdAt, value: money(item.unitCost) * item.quantity })),
    ...components.map((item) => ({ createdAt: item.createdAt, value: money(item.unitCost) })),
    ...storedLicenses.map((item) => ({ createdAt: item.createdAt, value: money(item.unitCost) })),
  ]

  return {
    enabled: true,
    currency: costSettings.currency,
    totalValue: stockValues.reduce((sum, item) => sum + item.value, 0),
    stockValues,
    officeCosts: Array.from(officeCostsById.values()).sort((left, right) => right.value - left.value || left.label.localeCompare(right.label)),
    historicalCostEvents,
    unallocatedLicenseValue,
  }
}
