import { NextResponse } from 'next/server'
import { listBackups } from '@/lib/backup'
import { prisma } from '@/lib/prisma'
import { checkS3Connection, isS3Configured, listS3Objects } from '@/lib/s3'
import { getSetupRuntimeStatus } from '@/lib/setup-status'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

type HealthCheckStatus = 'ok' | 'degraded' | 'error'

export const dynamic = 'force-dynamic'
const EXPENSIVE_HEALTH_METRIC_TTL_MS = 2 * 60 * 1000
let storageUsageCache: { value: number | null; expiresAt: number } | null = null
let storageUsageRequest: Promise<number | null> | null = null
let backupCache: { value: string | null; expiresAt: number } | null = null
let backupRequest: Promise<string | null> | null = null

async function checkDatabase(): Promise<{ status: HealthCheckStatus; message?: string }> {
  try {
    await prisma.role.findFirst({ select: { id: true } })
    return { status: 'ok' }
  } catch {
    return { status: 'error', message: 'Database check failed' }
  }
}

async function checkStorage(): Promise<{ status: HealthCheckStatus; message?: string }> {
  if (!isS3Configured()) {
    return { status: 'degraded', message: 'S3-compatible storage is not configured' }
  }

  try {
    await checkS3Connection()
    return { status: 'ok' }
  } catch {
    return { status: 'error', message: 'Storage check failed' }
  }
}

async function checkSetup(): Promise<{
  status: HealthCheckStatus
  state: string
  setupComplete: boolean
  message?: string
  issues?: string[]
}> {
  try {
    const setup = await getSetupRuntimeStatus()
    return {
      status: setup.setupComplete ? 'ok' : 'degraded',
      state: setup.state,
      setupComplete: setup.setupComplete,
      message: setup.setupComplete ? 'Application setup is complete' : 'Application setup is incomplete',
      issues: setup.configurationIssues,
    }
  } catch {
    return {
      status: 'degraded',
      state: 'unknown',
      setupComplete: false,
      message: 'Setup state unavailable',
    }
  }
}

async function calculateStorageUsageBytes(): Promise<number | null> {
  if (isS3Configured()) {
    try {
      const objects = await listS3Objects('')
      return objects.reduce((sum, object) => sum + object.size, 0)
    } catch {
      // Fall back to database-recorded upload sizes when bucket listing is unavailable.
    }
  }

  try {
    const [employeeDocuments, equipmentInvoices] = await Promise.all([
      prisma.employeeDocument.aggregate({ _sum: { fileSize: true } }),
      prisma.equipmentInvoice.aggregate({ _sum: { fileSize: true } }),
    ])

    return (employeeDocuments._sum.fileSize || 0) + (equipmentInvoices._sum.fileSize || 0)
  } catch {
    return null
  }
}

async function getStorageUsageBytes(): Promise<number | null> {
  const now = Date.now()
  if (storageUsageCache && storageUsageCache.expiresAt > now) return storageUsageCache.value
  if (storageUsageRequest) return storageUsageRequest

  storageUsageRequest = calculateStorageUsageBytes().then((value) => {
    storageUsageCache = { value, expiresAt: Date.now() + EXPENSIVE_HEALTH_METRIC_TTL_MS }
    return value
  }).finally(() => {
    storageUsageRequest = null
  })
  return storageUsageRequest
}

async function calculateLastSuccessfulBackupAt(databaseHealthy: boolean): Promise<string | null> {
  if (!databaseHealthy) {
    return process.env.STOCKIMS_LAST_BACKUP_AT || null
  }

  try {
    const backups = await listBackups()
    return backups[0]?.createdAt.toISOString() || process.env.STOCKIMS_LAST_BACKUP_AT || null
  } catch {
    return process.env.STOCKIMS_LAST_BACKUP_AT || null
  }
}

async function getLastSuccessfulBackupAt(databaseHealthy: boolean): Promise<string | null> {
  if (!databaseHealthy) return process.env.STOCKIMS_LAST_BACKUP_AT || null
  const now = Date.now()
  if (backupCache && backupCache.expiresAt > now) return backupCache.value
  if (backupRequest) return backupRequest

  backupRequest = calculateLastSuccessfulBackupAt(true).then((value) => {
    backupCache = { value, expiresAt: Date.now() + EXPENSIVE_HEALTH_METRIC_TTL_MS }
    return value
  }).finally(() => {
    backupRequest = null
  })
  return backupRequest
}

export async function GET() {
  const [database, session] = await Promise.all([
    checkDatabase(),
    getServerSession(authOptions).catch(() => null),
  ])
  const setupPromise = database.status === 'ok'
    ? checkSetup()
    : Promise.resolve({
        status: 'degraded' as const,
        state: 'unknown',
        setupComplete: false,
        message: 'Setup state skipped because database check failed',
      })
  const [setup, storageUsageBytes, lastSuccessfulBackupAt, storage] = await Promise.all([
    setupPromise,
    getStorageUsageBytes(),
    getLastSuccessfulBackupAt(database.status === 'ok'),
    checkStorage(),
  ])

  const checks = { database, storage, setup }
  const hasError = Object.values(checks).some((check) => check.status === 'error')
  const hasDegraded = Object.values(checks).some((check) => check.status === 'degraded')
  const status: HealthCheckStatus = hasError ? 'error' : hasDegraded ? 'degraded' : 'ok'

  const publicResponse = {
    status,
    app: 'StockIMS',
    version: process.env.STOCKIMS_VERSION || '1.0.0',
    uptimeSeconds: Math.floor(process.uptime()),
    checks: {
      database: { status: database.status },
      storage: { status: storage.status },
      setup: { status: setup.status, setupComplete: setup.setupComplete },
    },
    timestamp: new Date().toISOString(),
  }

  return NextResponse.json(
    session?.user
      ? {
          ...publicResponse,
      deployment: {
        deploymentMode: 'self_hosted',
      },
      backup: {
        policy: 'self_hosted',
        lastSuccessfulBackupAt,
        nextScheduledBackupAt: process.env.STOCKIMS_NEXT_BACKUP_AT || null,
      },
      storage: {
        usageBytes: storageUsageBytes,
        limitBytes: null,
      },
      checks,
        }
      : publicResponse,
    { status: hasError ? 503 : 200 }
  )
}
