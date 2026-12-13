import type { Prisma } from '@prisma/client'
import type { ComponentRole } from '@/lib/component-roles'

type ComponentForSpecs = { name: string; specs: string | null; role: string | null }

function componentDescription(component: ComponentForSpecs) {
  return component.specs?.trim() ? `${component.name} (${component.specs.trim()})` : component.name
}

export async function syncEquipmentComponentSpecs(tx: Prisma.TransactionClient, equipmentId: string) {
  const equipment = await tx.equipment.findUnique({
    where: { id: equipmentId },
    include: { equipmentType: { select: { isCustom: true } } },
  })
  if (!equipment) return

  const installed = await tx.inventoryComponent.findMany({
    where: { installedEquipmentId: equipmentId, status: 'INSTALLED' },
    select: { name: true, specs: true, role: true },
    orderBy: [{ installedAt: 'asc' }, { createdAt: 'asc' }],
  })
  const descriptions = (role: ComponentRole) => installed.flatMap((item) => (
    item.role === role ? [componentDescription(item)] : []
  ))
  const cpu = descriptions('CPU')[0] || null
  const ram = descriptions('RAM').join(', ') || null
  const storage = descriptions('STORAGE').join(', ') || null
  const gpu = descriptions('GPU')[0] || null

  await tx.equipment.update({
    where: { id: equipmentId },
    data: equipment.equipmentType.isCustom
      ? { customCpu: cpu, customRam: ram, customStorage: storage, customGpu: gpu }
      : { cpu, ram, storage, gpu },
  })
}
