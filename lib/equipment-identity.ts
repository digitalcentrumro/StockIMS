import { randomBytes } from 'crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { assetTagSourceKeyForName, reserveAssetTags, withAllocatedAssetTag, withAllocatedAssetTagInTransaction } from '@/lib/asset-tags'

export function createPublicQrToken() {
  return randomBytes(16).toString('base64url')
}

async function equipmentAllocationInput(input: {
  equipmentTypeId: string
  assetTag?: string | null
}, client: any = prisma) {
  const equipmentType = await client.equipmentType.findUnique({
    where: { id: input.equipmentTypeId },
    select: {
      id: true,
      name: true,
      categoryId: true,
      category: true,
      equipmentCategory: { select: { name: true } },
    },
  })
  if (!equipmentType) throw new Error('Equipment type not found.')
  const categoryName = equipmentType.equipmentCategory?.name || equipmentType.category || 'Uncategorized'
  return {
    entity: 'EQUIPMENT' as const,
    typeSourceKey: equipmentType.id,
    typeLabel: equipmentType.name,
    categorySourceKey: equipmentType.categoryId || assetTagSourceKeyForName(categoryName, 'equipment:uncategorized'),
    categoryLabel: categoryName,
    assetTag: input.assetTag,
  }
}

export async function reserveEquipmentAssetTags(input: {
  officeId: string
  equipmentTypeId: string
}, quantity: number) {
  return reserveAssetTags(await equipmentAllocationInput(input), quantity)
}

export async function withEquipmentIdentityRetry<T extends { id: string }>(
  input: {
    officeId: string
    equipmentTypeId: string
    assetTag?: string | null
    publicQrToken?: string | null
  },
  createRecord: (identity: { assetTag: string; publicQrToken: string }, client: Prisma.TransactionClient) => Promise<T>,
) {
  const allocation = await equipmentAllocationInput(input)
  return withAllocatedAssetTag(allocation, (client, assetTag) => createRecord({
    assetTag,
    publicQrToken: input.publicQrToken?.trim() || createPublicQrToken(),
  }, client))
}

export async function withEquipmentIdentityInTransaction<T extends { id: string }>(
  client: Prisma.TransactionClient,
  input: {
    officeId: string
    equipmentTypeId: string
    assetTag?: string | null
    publicQrToken?: string | null
  },
  createRecord: (identity: { assetTag: string; publicQrToken: string }, client: Prisma.TransactionClient) => Promise<T>,
) {
  const allocation = await equipmentAllocationInput(input, client)
  return withAllocatedAssetTagInTransaction(client, allocation, (transaction, assetTag) => createRecord({
    assetTag,
    publicQrToken: input.publicQrToken?.trim() || createPublicQrToken(),
  }, transaction))
}
