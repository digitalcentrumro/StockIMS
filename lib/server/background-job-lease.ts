import 'server-only'

import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

const holderId = [
  process.env.RAILWAY_REPLICA_ID,
  process.env.HOSTNAME,
  process.pid,
  randomUUID(),
].filter(Boolean).join(':')

/**
 * Acquire or renew a database-backed lease without holding a transaction open.
 * This keeps scheduled work single-instance even when web replicas have no
 * sticky sessions and start their instrumentation hooks simultaneously.
 */
export async function tryAcquireBackgroundJobLease(jobKey: string, leaseDurationMs: number) {
  const leaseUntil = new Date(Date.now() + Math.max(1_000, leaseDurationMs))
  const rows = await prisma.$queryRaw<Array<{ jobKey: string }>>(Prisma.sql`
    INSERT INTO "background_job_leases" ("jobKey", "holderId", "leaseUntil", "updatedAt")
    VALUES (${jobKey}, ${holderId}, ${leaseUntil}, NOW())
    ON CONFLICT ("jobKey") DO UPDATE
    SET "holderId" = EXCLUDED."holderId",
        "leaseUntil" = EXCLUDED."leaseUntil",
        "updatedAt" = NOW()
    WHERE "background_job_leases"."leaseUntil" <= NOW()
       OR "background_job_leases"."holderId" = ${holderId}
    RETURNING "jobKey"
  `)

  return rows.length > 0
}
