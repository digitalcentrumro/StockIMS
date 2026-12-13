import { randomUUID } from 'node:crypto'

import type { Prisma } from '@prisma/client'

import { prisma } from '@/lib/prisma'
import { deleteFromS3, listS3Objects, uploadToS3 } from '@/lib/s3'

const EQUIPMENT_INVOICE_LOCK_NAMESPACE = 19370001
const UPLOAD_CLEANUP_GRACE_MS = 30 * 60 * 1000
const DELETION_LEASE_MS = 5 * 60 * 1000
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000

type EquipmentInvoiceUploadCandidate = {
  key: string
  body: Buffer
  contentType: string
}

type EquipmentInvoiceStorageDeletionJob = {
  id: string
  objectKey: string
  attempts: number
}

export type EquipmentInvoiceStorageOperations = {
  remove: (key: string) => Promise<void>
  upload: (object: EquipmentInvoiceUploadCandidate) => Promise<void>
}

export type EquipmentInvoiceStorageDeletionRepository = {
  reserve: (keys: readonly string[], deleteAfter: Date, reason: string) => Promise<void>
  release: (keys: readonly string[]) => Promise<void>
  activate: (keys: readonly string[], deleteAfter: Date, reason: string) => Promise<void>
  listDue: (options: {
    now: Date
    limit: number
    keys?: readonly string[]
  }) => Promise<EquipmentInvoiceStorageDeletionJob[]>
  claim: (id: string, now: Date, leaseUntil: Date) => Promise<boolean>
  countReferences: (key: string) => Promise<number>
  complete: (id: string) => Promise<void>
  retry: (id: string, deleteAfter: Date, lastError: string) => Promise<void>
}

const defaultStorageOperations: EquipmentInvoiceStorageOperations = {
  remove: deleteFromS3,
  upload: ({ key, body, contentType }) => uploadToS3({ key, body, contentType }),
}

function uniqueStorageKeys(keys: readonly string[]): string[] {
  const unique = new Set<string>()
  for (const key of keys) {
    const normalized = key.trim()
    if (normalized) unique.add(normalized)
  }
  return Array.from(unique)
}

function isMissingStorageObject(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as {
    code?: string
    name?: string
    $metadata?: { httpStatusCode?: number }
  }
  return candidate.code === 'ENOENT'
    || candidate.name === 'NoSuchKey'
    || candidate.name === 'NotFound'
    || candidate.$metadata?.httpStatusCode === 404
}

function getRetryDelayMs(attempts: number): number {
  return Math.min(MAX_RETRY_DELAY_MS, 30_000 * (2 ** Math.min(Math.max(attempts - 1, 0), 7)))
}

const defaultDeletionRepository: EquipmentInvoiceStorageDeletionRepository = {
  async reserve(keys, deleteAfter, reason) {
    const objectKeys = uniqueStorageKeys(keys)
    if (objectKeys.length === 0) return
    await prisma.equipmentInvoiceStorageDeletion.createMany({
      data: objectKeys.map((objectKey) => ({ objectKey, deleteAfter, reason })),
      skipDuplicates: true,
    })
  },
  async release(keys) {
    const objectKeys = uniqueStorageKeys(keys)
    if (objectKeys.length === 0) return
    await prisma.equipmentInvoiceStorageDeletion.deleteMany({
      where: { objectKey: { in: objectKeys } },
    })
  },
  async activate(keys, deleteAfter, reason) {
    const objectKeys = uniqueStorageKeys(keys)
    if (objectKeys.length === 0) return
    await prisma.$transaction(async (tx) => {
      await tx.equipmentInvoiceStorageDeletion.createMany({
        data: objectKeys.map((objectKey) => ({ objectKey, deleteAfter, reason })),
        skipDuplicates: true,
      })
      await tx.equipmentInvoiceStorageDeletion.updateMany({
        where: { objectKey: { in: objectKeys } },
        data: { deleteAfter, reason },
      })
    })
  },
  async listDue({ now, limit, keys }) {
    const objectKeys = keys ? uniqueStorageKeys(keys) : undefined
    if (objectKeys && objectKeys.length === 0) return []
    return prisma.equipmentInvoiceStorageDeletion.findMany({
      where: {
        deleteAfter: { lte: now },
        ...(objectKeys ? { objectKey: { in: objectKeys } } : {}),
      },
      select: { id: true, objectKey: true, attempts: true },
      orderBy: [{ deleteAfter: 'asc' }, { createdAt: 'asc' }],
      take: Math.max(1, Math.min(limit, 100)),
    })
  },
  async claim(id, now, leaseUntil) {
    const result = await prisma.equipmentInvoiceStorageDeletion.updateMany({
      where: { id, deleteAfter: { lte: now } },
      data: {
        deleteAfter: leaseUntil,
        lastAttemptAt: now,
        attempts: { increment: 1 },
      },
    })
    return result.count === 1
  },
  countReferences(key) {
    return prisma.equipmentInvoice.count({ where: { filePath: key } })
  },
  async complete(id) {
    await prisma.equipmentInvoiceStorageDeletion.deleteMany({ where: { id } })
  },
  async retry(id, deleteAfter, lastError) {
    await prisma.equipmentInvoiceStorageDeletion.updateMany({
      where: { id },
      data: { deleteAfter, lastError },
    })
  },
}

export class EquipmentInvoiceStorageOperationError extends Error {
  readonly originalError: unknown

  constructor(originalError: unknown, operation: 'upload' | 'delete' = 'delete') {
    super(operation === 'upload'
      ? 'Attached equipment document storage is temporarily unavailable. Retry the upload.'
      : 'Attached equipment document storage is temporarily unavailable. Retry the deletion.')
    this.name = 'EquipmentInvoiceStorageOperationError'
    this.originalError = originalError
  }
}

export function createEquipmentInvoiceObjectKey(
  equipmentId: string,
  fileName: string,
  operationId: string = randomUUID(),
): string {
  return `equipment-invoices/${equipmentId}/${operationId}-${fileName}`
}

export async function listEquipmentInvoiceObjectKeys(equipmentId: string): Promise<string[]> {
  try {
    const objects = await listS3Objects(`equipment-invoices/${equipmentId}/`)
    return objects.map((object) => object.key)
  } catch (error) {
    throw new EquipmentInvoiceStorageOperationError(error)
  }
}

/**
 * Serializes invoice metadata changes for one equipment record across app
 * processes. Object-store calls must never be made while this lock is held.
 */
export async function lockEquipmentInvoiceStorage(
  tx: Prisma.TransactionClient,
  equipmentId: string,
): Promise<void> {
  await tx.$queryRaw`
    SELECT pg_advisory_xact_lock(
      ${EQUIPMENT_INVOICE_LOCK_NAMESPACE},
      hashtext(${equipmentId})
    )
  `
}

/**
 * Persist cleanup intent before uploading. The collision-resistant object keys
 * are staged in storage before the short metadata transaction. Committing an
 * invoice row and releasing its cleanup intent happen atomically.
 */
export async function stageEquipmentInvoiceUploads(
  candidates: readonly EquipmentInvoiceUploadCandidate[],
  options: {
    now?: Date
    operations?: EquipmentInvoiceStorageOperations
    repository?: EquipmentInvoiceStorageDeletionRepository
  } = {},
): Promise<void> {
  const now = options.now ?? new Date()
  const operations = options.operations ?? defaultStorageOperations
  const repository = options.repository ?? defaultDeletionRepository
  const keys = uniqueStorageKeys(candidates.map((candidate) => candidate.key))

  await repository.reserve(
    keys,
    new Date(now.getTime() + UPLOAD_CLEANUP_GRACE_MS),
    'UNCOMMITTED_UPLOAD',
  )

  const uploadResults = await Promise.allSettled(
    candidates.map((candidate) => operations.upload(candidate)),
  )
  const failedUpload = uploadResults.find((result) => result.status === 'rejected')
  if (!failedUpload || failedUpload.status !== 'rejected') return

  await cleanupAttemptedEquipmentInvoiceUploadKeys(keys, {
    now,
    operations,
    repository,
  })
  throw new EquipmentInvoiceStorageOperationError(failedUpload.reason, 'upload')
}

/**
 * Attempts every key even when an earlier provider call fails. Successfully
 * removed/missing objects release their cleanup jobs; failed removals remain in
 * the durable queue and become immediately eligible for reconciliation.
 */
export async function cleanupAttemptedEquipmentInvoiceUploadKeys(
  keys: readonly string[],
  options: {
    now?: Date
    operations?: EquipmentInvoiceStorageOperations
    repository?: EquipmentInvoiceStorageDeletionRepository
  } = {},
): Promise<{ cleaned: number; pending: number }> {
  const now = options.now ?? new Date()
  const operations = options.operations ?? defaultStorageOperations
  const repository = options.repository ?? defaultDeletionRepository
  const objectKeys = uniqueStorageKeys(keys)
  const results = await Promise.allSettled(objectKeys.map(async (key) => {
    try {
      await operations.remove(key)
      return { key, cleaned: true }
    } catch (error) {
      if (isMissingStorageObject(error)) return { key, cleaned: true }
      return { key, cleaned: false }
    }
  }))

  const cleanedKeys: string[] = []
  const pendingKeys: string[] = []
  for (const result of results) {
    if (result.status === 'fulfilled' && result.value.cleaned) cleanedKeys.push(result.value.key)
    else if (result.status === 'fulfilled') pendingKeys.push(result.value.key)
  }

  await Promise.all([
    repository.release(cleanedKeys),
    repository.activate(pendingKeys, now, 'UNCOMMITTED_UPLOAD'),
  ])
  return { cleaned: cleanedKeys.length, pending: pendingKeys.length }
}

/** Queue post-commit object removal in the same short transaction as DB delete. */
export async function queueEquipmentInvoiceStorageDeletions(
  tx: Prisma.TransactionClient,
  keys: readonly string[],
  reason: 'INVOICE_DELETED' | 'EQUIPMENT_DELETED',
  deleteAfter = new Date(),
): Promise<void> {
  const objectKeys = uniqueStorageKeys(keys)
  if (objectKeys.length === 0) return
  await tx.equipmentInvoiceStorageDeletion.createMany({
    data: objectKeys.map((objectKey) => ({ objectKey, reason, deleteAfter })),
    skipDuplicates: true,
  })
  await tx.equipmentInvoiceStorageDeletion.updateMany({
    where: { objectKey: { in: objectKeys } },
    data: { reason, deleteAfter },
  })
}

/**
 * Atomically protects committed upload objects and leaves failed/uncommitted
 * candidates eligible for durable cleanup.
 */
export async function releaseCommittedEquipmentInvoiceUploads(
  tx: Prisma.TransactionClient,
  keys: readonly string[],
): Promise<void> {
  const objectKeys = uniqueStorageKeys(keys)
  if (objectKeys.length === 0) return
  await tx.equipmentInvoiceStorageDeletion.deleteMany({
    where: { objectKey: { in: objectKeys } },
  })
}

/**
 * Claims due jobs without holding a DB transaction during object-store calls.
 * Live invoice references always win: stale jobs are dropped without touching
 * their object. Provider failures are rescheduled with bounded backoff.
 */
export async function reconcileEquipmentInvoiceStorageDeletions(
  options: {
    keys?: readonly string[]
    limit?: number
    now?: Date
    operations?: EquipmentInvoiceStorageOperations
    repository?: EquipmentInvoiceStorageDeletionRepository
  } = {},
): Promise<{ deleted: number; protected: number; retried: number }> {
  const now = options.now ?? new Date()
  const operations = options.operations ?? defaultStorageOperations
  const repository = options.repository ?? defaultDeletionRepository
  const jobs = await repository.listDue({
    now,
    limit: options.limit ?? 25,
    keys: options.keys,
  })

  const results = await Promise.all(jobs.map(async (job) => {
    const claimed = await repository.claim(
      job.id,
      now,
      new Date(now.getTime() + DELETION_LEASE_MS),
    )
    if (!claimed) return { deleted: 0, protected: 0, retried: 0 }

    if (await repository.countReferences(job.objectKey) > 0) {
      await repository.complete(job.id)
      return { deleted: 0, protected: 1, retried: 0 }
    }

    try {
      await operations.remove(job.objectKey)
      await repository.complete(job.id)
      return { deleted: 1, protected: 0, retried: 0 }
    } catch (error) {
      if (isMissingStorageObject(error)) {
        await repository.complete(job.id)
        return { deleted: 1, protected: 0, retried: 0 }
      }
      const attempts = job.attempts + 1
      await repository.retry(
        job.id,
        new Date(now.getTime() + getRetryDelayMs(attempts)),
        'Object storage deletion failed; retry scheduled.',
      )
      return { deleted: 0, protected: 0, retried: 1 }
    }
  }))

  return results.reduce(
    (total, result) => ({
      deleted: total.deleted + result.deleted,
      protected: total.protected + result.protected,
      retried: total.retried + result.retried,
    }),
    { deleted: 0, protected: 0, retried: 0 },
  )
}
