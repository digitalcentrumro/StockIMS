import { assetTagSourceKeyForName, reserveAssetTags, withAllocatedAssetTag, withAllocatedAssetTagInTransaction } from '@/lib/asset-tags'
import { Prisma } from '@prisma/client'

export type InventoryAssetTagEntity = 'accessory' | 'consumable' | 'component'

type InventoryAllocationInput = {
  entity: InventoryAssetTagEntity
  officeId: string
  categoryId?: string | null
  categoryName?: string | null
  name?: string | null
  assetTag?: string | null
  reserved?: Set<string>
}

const ENTITY_MAP = {
  accessory: 'ACCESSORY',
  consumable: 'CONSUMABLE',
  component: 'COMPONENT',
} as const

function allocationInput(input: InventoryAllocationInput) {
  const entity = ENTITY_MAP[input.entity]
  const categoryFallback = `${input.entity}:uncategorized`
  return {
    entity,
    typeSourceKey: assetTagSourceKeyForName(input.name, `${input.entity}:item`),
    typeLabel: input.name,
    categorySourceKey: input.categoryId || assetTagSourceKeyForName(input.categoryName, categoryFallback),
    categoryLabel: input.categoryName || 'Uncategorized',
    assetTag: input.assetTag,
  }
}

export async function generateInventoryAssetTag(input: {
  entity: InventoryAssetTagEntity
  officeId: string
  categoryId?: string | null
  categoryName?: string | null
  name?: string | null
  reserved?: Set<string>
}) {
  const [assetTag] = await reserveAssetTags(allocationInput(input))
  return assetTag
}

export async function withInventoryAssetTagRetry<T extends { id: string }>(
  input: InventoryAllocationInput,
  createRecord: (identity: { assetTag: string }, client: Prisma.TransactionClient) => Promise<T>,
) {
  return withAllocatedAssetTag(allocationInput(input), (client, assetTag) => createRecord({ assetTag }, client))
}

export async function withInventoryAssetTagInTransaction<T extends { id: string }>(
  client: Prisma.TransactionClient,
  input: InventoryAllocationInput,
  createRecord: (identity: { assetTag: string }, client: Prisma.TransactionClient) => Promise<T>,
) {
  return withAllocatedAssetTagInTransaction(
    client,
    allocationInput(input),
    (transaction, assetTag) => createRecord({ assetTag }, transaction),
  )
}
