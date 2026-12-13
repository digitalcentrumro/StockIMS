import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  ASSET_TAG_LIMITS,
  AssetTagEntity,
  formatStandardAssetTag,
  getAssetTagSequenceForIdentity,
  parseStandardAssetTag,
  replaceAssetTagSequence,
} from '@/lib/asset-tag-format'
import { getAssetTagSettings } from '@/lib/asset-tag-settings'

const MAX_ALLOCATION_ATTEMPTS = 10

export interface AssetTagAllocationInput {
  entity: AssetTagEntity
  typeSourceKey: string
  typeLabel?: string | null
  categorySourceKey: string
  categoryLabel?: string | null
  assetTag?: string | null
}

export function assetTagSourceKeyForName(value: string | null | undefined, fallback: string) {
  const normalized = value?.trim().toLocaleLowerCase().replace(/\s+/g, ' ')
  return `name:${normalized || fallback}`
}

function isUniqueConstraintError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

async function allocateCounter(client: any, scope: string) {
  const counter = await client.assetTagCounter.upsert({
    where: { scope },
    create: { scope, nextValue: 2 },
    update: { nextValue: { increment: 1 } },
    select: { nextValue: true },
  })
  return counter.nextValue - 1
}

async function getOrCreateCode(
  client: any,
  input: {
    entity: AssetTagEntity
    dimension: 'TYPE' | 'CATEGORY'
    sourceKey: string
    label?: string | null
    maximum: number
  },
) {
  const existing = await client.assetTagCode.findUnique({
    where: {
      entity_dimension_sourceKey: {
        entity: input.entity,
        dimension: input.dimension,
        sourceKey: input.sourceKey,
      },
    },
    select: { code: true },
  })
  if (existing) return existing.code

  const code = await allocateCounter(client, `code:${input.entity}:${input.dimension}`)
  if (code > input.maximum) {
    throw new Error(`${input.entity.toLocaleLowerCase()} ${input.dimension.toLocaleLowerCase()} codes are exhausted.`)
  }
  await client.assetTagCode.createMany({
    data: [{
      entity: input.entity,
      dimension: input.dimension,
      sourceKey: input.sourceKey,
      code,
      label: input.label?.trim() || null,
    }],
    skipDuplicates: true,
  })
  const created = await client.assetTagCode.findUnique({
    where: {
      entity_dimension_sourceKey: {
        entity: input.entity,
        dimension: input.dimension,
        sourceKey: input.sourceKey,
      },
    },
    select: { code: true },
  })
  if (!created) throw new Error(`Failed to allocate an ${input.dimension.toLocaleLowerCase()} code.`)
  return created.code
}

async function reserveNextTag(client: any, input: AssetTagAllocationInput) {
  const [settings, typeCode, categoryCode] = await Promise.all([
    getAssetTagSettings(client),
    getOrCreateCode(client, {
      entity: input.entity,
      dimension: 'TYPE',
      sourceKey: input.typeSourceKey,
      label: input.typeLabel,
      maximum: ASSET_TAG_LIMITS.type,
    }),
    getOrCreateCode(client, {
      entity: input.entity,
      dimension: 'CATEGORY',
      sourceKey: input.categorySourceKey,
      label: input.categoryLabel,
      maximum: ASSET_TAG_LIMITS.category,
    }),
  ])

  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const sequence = await allocateCounter(client, `sequence:${input.entity}:${typeCode}:${categoryCode}`)
    const tag = formatStandardAssetTag({
      prefix: settings.prefixes[input.entity],
      typeCode,
      categoryCode,
      sequence,
    })
    const normalizedTag = tag.toUpperCase()
    const existing = await client.assetTagRegistry.findUnique({
      where: { normalizedTag },
      select: { id: true },
    })
    if (existing) continue
    const reservation = await client.assetTagRegistry.create({
      data: {
        tag,
        normalizedTag,
        entity: input.entity,
        typeCode,
        categoryCode,
        sequence,
        status: 'RESERVED',
      },
      select: { id: true, tag: true, normalizedTag: true },
    })
    return reservation
  }

  throw new Error('Failed to allocate a unique asset tag.')
}

async function findClaimableReservation(client: any, input: AssetTagAllocationInput) {
  const tag = input.assetTag?.trim().toUpperCase()
  if (!tag) return reserveNextTag(client, input)
  const [settings, typeCode, categoryCode, reservation] = await Promise.all([
    getAssetTagSettings(client),
    getOrCreateCode(client, {
      entity: input.entity,
      dimension: 'TYPE',
      sourceKey: input.typeSourceKey,
      label: input.typeLabel,
      maximum: ASSET_TAG_LIMITS.type,
    }),
    getOrCreateCode(client, {
      entity: input.entity,
      dimension: 'CATEGORY',
      sourceKey: input.categorySourceKey,
      label: input.categoryLabel,
      maximum: ASSET_TAG_LIMITS.category,
    }),
    client.assetTagRegistry.findUnique({
      where: { normalizedTag: tag },
      select: { id: true, tag: true, normalizedTag: true, entity: true, entityId: true, typeCode: true, categoryCode: true, status: true },
    }),
  ])
  if (!reservation) {
    const sequence = getAssetTagSequenceForIdentity(tag, {
      prefix: settings.prefixes[input.entity],
      typeCode,
      categoryCode,
    })
    const created = await client.assetTagRegistry.create({
      data: {
        tag,
        normalizedTag: tag,
        entity: input.entity,
        typeCode,
        categoryCode,
        sequence,
        status: 'RESERVED',
      },
      select: { id: true, tag: true, normalizedTag: true },
    })
    return created
  }
  if (
    reservation.entity !== input.entity
    || reservation.entityId
    || reservation.status !== 'RESERVED'
    || reservation.typeCode !== typeCode
    || reservation.categoryCode !== categoryCode
  ) {
    throw new Error('Asset tags are generated automatically. Refresh the suggested tag and try again.')
  }
  return reservation
}

async function reserveTagBatch(
  client: Prisma.TransactionClient,
  input: AssetTagAllocationInput,
  remaining: number,
  tags: string[] = [],
): Promise<string[]> {
  if (remaining === 0) return tags
  const reservation = await reserveNextTag(client, { ...input, assetTag: null })
  return reserveTagBatch(client, input, remaining - 1, [...tags, reservation.tag])
}

export async function reserveAssetTags(input: AssetTagAllocationInput, quantity = 1) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
    throw new Error('Asset-tag reservation quantity must be between 1 and 1000.')
  }
  for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt += 1) {
    try {
      // Keep allocation sequential so every preview receives a distinct counter value.
      return await prisma.$transaction((tx) => reserveTagBatch(tx, input, quantity))
    } catch (error) {
      if (!isUniqueConstraintError(error) || attempt === MAX_ALLOCATION_ATTEMPTS - 1) throw error
    }
  }
  throw new Error('Failed to reserve asset tags.')
}

export async function withAllocatedAssetTag<T extends { id: string }>(
  input: AssetTagAllocationInput,
  createRecord: (client: Prisma.TransactionClient, assetTag: string) => Promise<T>,
) {
  for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const reservation = await findClaimableReservation(tx, input)
        const record = await createRecord(tx, reservation.tag)
        await tx.assetTagRegistry.update({
          where: { id: reservation.id },
          data: { entityId: record.id, status: 'ACTIVE' },
        })
        return record
      })
    } catch (error) {
      if (!isUniqueConstraintError(error) || input.assetTag?.trim() || attempt === MAX_ALLOCATION_ATTEMPTS - 1) {
        throw error
      }
    }
  }
  throw new Error('Failed to create inventory with a unique asset tag.')
}

export async function withAllocatedAssetTagInTransaction<T extends { id: string }>(
  client: Prisma.TransactionClient,
  input: AssetTagAllocationInput,
  createRecord: (client: Prisma.TransactionClient, assetTag: string) => Promise<T>,
) {
  const reservation = await findClaimableReservation(client, input)
  const record = await createRecord(client, reservation.tag)
  await client.assetTagRegistry.update({
    where: { id: reservation.id },
    data: { entityId: record.id, status: 'ACTIVE' },
  })
  return record
}

export async function updateAssetTagSequence<T>(input: {
  entity: AssetTagEntity
  entityId: string
  currentTag: string
  sequence: number
  updateRecord: (client: any, assetTag: string) => Promise<T>
}) {
  const nextTag = replaceAssetTagSequence(input.currentTag, input.sequence)
  if (nextTag === input.currentTag.trim().toUpperCase()) {
    return input.updateRecord(prisma, nextTag)
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const normalizedTag = nextTag.toUpperCase()
      const parsed = parseStandardAssetTag(nextTag)
      if (!parsed) throw new Error('Asset tags must use the four-part format.')
      const existing = await tx.assetTagRegistry.findUnique({ where: { normalizedTag }, select: { id: true } })
      if (existing) throw new Error('This asset-tag sequence is already in use or was previously reserved.')
      await tx.assetTagRegistry.create({
        data: {
          tag: nextTag,
          normalizedTag,
          entity: input.entity,
          entityId: input.entityId,
          typeCode: parsed.typeCode,
          categoryCode: parsed.categoryCode,
          sequence: parsed.sequence,
          status: 'ACTIVE',
        },
      })
      const record = await input.updateRecord(tx, nextTag)
      await tx.assetTagRegistry.updateMany({
        where: { entity: input.entity, entityId: input.entityId, normalizedTag: { not: normalizedTag } },
        data: { status: 'RETIRED' },
      })
      return record
    })
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new Error('This asset-tag sequence is already in use or was previously reserved.')
    }
    throw error
  }
}

export async function retireAssetTag(entity: AssetTagEntity, entityId: string, client: any = prisma) {
  await client.assetTagRegistry.updateMany({
    where: { entity, entityId },
    data: { status: 'RETIRED' },
  })
}
