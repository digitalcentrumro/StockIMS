import { deleteFromS3 } from '@/lib/s3'

export type StoredObjectDelete = (key: string) => Promise<void>

export interface EmployeeDocumentCleanupFailure {
  key: string
  cause: unknown
}

export class EmployeeDocumentStorageCleanupError extends Error {
  readonly failures: EmployeeDocumentCleanupFailure[]

  constructor(failures: EmployeeDocumentCleanupFailure[]) {
    super(`Failed to delete ${failures.length} employee document object${failures.length === 1 ? '' : 's'}`)
    this.name = 'EmployeeDocumentStorageCleanupError'
    this.failures = failures
  }
}

export async function deleteEmployeeDocumentObjects(
  filePaths: readonly string[],
  deleteStoredObject: StoredObjectDelete = deleteFromS3,
) {
  const uniqueFilePaths = Array.from(new Set(filePaths))
  const failures: EmployeeDocumentCleanupFailure[] = []
  const validFilePaths: string[] = []

  // Attempt every unique object so a retry only has to resolve genuine failures.
  // deleteFromS3 is idempotent for missing local and S3 objects.
  for (const key of uniqueFilePaths) {
    if (key.trim().length === 0) {
      failures.push({ key, cause: new Error('Employee document storage key is empty') })
      continue
    }
    validFilePaths.push(key)
  }

  const deleteResults = await Promise.allSettled(validFilePaths.map((key) => deleteStoredObject(key)))
  for (let index = 0; index < deleteResults.length; index += 1) {
    const result = deleteResults[index]
    if (result?.status === 'rejected') {
      failures.push({ key: validFilePaths[index] || '', cause: result.reason })
    }
  }

  if (failures.length > 0) {
    throw new EmployeeDocumentStorageCleanupError(failures)
  }

  return { deletedObjectCount: uniqueFilePaths.length }
}

export async function deleteEmployeeAfterDocumentCleanup<T>({
  filePaths,
  deleteDatabaseRecords,
  deleteStoredObject = deleteFromS3,
}: {
  filePaths: readonly string[]
  deleteDatabaseRecords: () => Promise<T>
  deleteStoredObject?: StoredObjectDelete
}) {
  await deleteEmployeeDocumentObjects(filePaths, deleteStoredObject)

  // Cross-store transactions are not available. Storage is deliberately cleaned
  // first so a storage failure can never cascade-delete the employee database row.
  // Missing objects are treated as success, making a database-failure retry safe.
  return deleteDatabaseRecords()
}
