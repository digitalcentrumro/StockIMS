import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { Prisma, PrismaClient } from '@prisma/client'
import { headers } from 'next/headers'
import { isDemoMode } from './demo-mode'
import {
  buildTableOverlayStatements,
  quotePostgresIdentifier,
  type DemoOverlayColumnMetadata,
  type DemoOverlayPrimaryKeyMetadata,
} from './demo-overlay-sql'

function getConnectionLimit() {
  const value = Number.parseInt(process.env.STOCKIMS_DATABASE_CONNECTION_LIMIT || '3', 10)
  if (!Number.isFinite(value) || value < 1) return 3
  return Math.min(value, 20)
}

function getRuntimeDatabaseUrl(schema?: string) {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) return undefined

  try {
    const url = new URL(databaseUrl)
    const isPostgres = url.protocol === 'postgresql:' || url.protocol === 'postgres:'
    if (!isPostgres) return databaseUrl
    if (!url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', String(schema ? 2 : getConnectionLimit()))
    }
    if (!url.searchParams.has('pool_timeout')) {
      url.searchParams.set('pool_timeout', process.env.STOCKIMS_DATABASE_POOL_TIMEOUT || '30')
    }
    if (schema) url.searchParams.set('schema', schema)
    return url.toString()
  } catch {
    return databaseUrl
  }
}

function createPrismaClient(schema?: string) {
  const runtimeDatabaseUrl = getRuntimeDatabaseUrl(schema)
  return new PrismaClient({
    ...(runtimeDatabaseUrl ? { datasources: { db: { url: runtimeDatabaseUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  })
}

type SessionClient = ReturnType<typeof createSessionClient>
type DemoContext = { schemaName: string }
const WRITE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn', 'delete', 'deleteMany', 'update', 'updateMany', 'upsert'])

const globalForPrisma = globalThis as unknown as {
  prismaRoot?: PrismaClient
  demoSessionContext?: AsyncLocalStorage<DemoContext>
  demoSessionClients?: Map<string, SessionClient>
  demoSessionInitializers?: Map<string, Promise<void>>
  demoSafeRootClient?: PrismaClient
  demoCleanupAt?: number
}

const rootPrisma = globalForPrisma.prismaRoot ?? createPrismaClient()
const sessionContext = globalForPrisma.demoSessionContext ?? new AsyncLocalStorage<DemoContext>()
const sessionClients = globalForPrisma.demoSessionClients ?? new Map<string, SessionClient>()
const sessionInitializers = globalForPrisma.demoSessionInitializers ?? new Map<string, Promise<void>>()

function demoOverlayEnabled() {
  return isDemoMode() && process.env.STOCKIMS_DEMO_SESSION_OVERLAY === 'true'
}

function createDemoSafeRootClient() {
  return rootPrisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          if (demoOverlayEnabled() && WRITE_OPERATIONS.has(operation)) {
            throw new Error('[DEMO] Refusing to mutate the shared demo baseline outside a session overlay')
          }
          return query(args)
        },
      },
    },
  }) as unknown as PrismaClient
}

const safeRootPrisma = globalForPrisma.demoSafeRootClient ?? createDemoSafeRootClient()

// Next.js can evaluate this module in more than one server bundle in production.
// Keep the Prisma clients and, critically, the AsyncLocalStorage instance on
// globalThis so authentication and route code always use the same demo context.
globalForPrisma.prismaRoot = rootPrisma
globalForPrisma.demoSessionContext = sessionContext
globalForPrisma.demoSessionClients = sessionClients
globalForPrisma.demoSessionInitializers = sessionInitializers
globalForPrisma.demoSafeRootClient = safeRootPrisma

function getSessionSchemaNames(sessionId: string) {
  const suffix = createHash('sha256').update(sessionId).digest('hex').slice(0, 24)
  return { schemaName: `demo_s_${suffix}`, overlaySchema: `demo_o_${suffix}` }
}

function getRequestDemoSchemaName() {
  if (!demoOverlayEnabled()) return undefined
  try {
    // Next 15 exposes an exotic Promise that retains synchronous Header access
    // for compatibility. Middleware overwrites this internal header from the
    // signed JWT, so a browser cannot choose another visitor's overlay.
    const requestHeaders = headers() as unknown as Headers
    const sessionId = requestHeaders.get('x-stockims-demo-session')
    return sessionId ? getSessionSchemaNames(sessionId).schemaName : undefined
  } catch {
    // Prisma also runs in migrations, scripts, and background tasks where no
    // Next request store exists. Those callers must use the protected baseline.
    return undefined
  }
}

function getDemoSessionTtlMinutes() {
  const parsed = Number.parseInt(process.env.STOCKIMS_DEMO_SESSION_TTL_MINUTES || '60', 10)
  return Number.isFinite(parsed) ? Math.min(1440, Math.max(15, parsed)) : 60
}

function delegateName(model: string) {
  return `${model[0]?.toLowerCase() || ''}${model.slice(1)}`
}

function createSessionClient(schemaName: string) {
  const rawClient = createPrismaClient(schemaName)
  const client = rawClient.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!WRITE_OPERATIONS.has(operation)) return query(args)
          const delegate = (rawClient as any)[delegateName(model)]

          // PostgreSQL does not support ON CONFLICT directly against views.
          // Re-express the two Prisma operations that use it so the session
          // view's INSTEAD OF triggers can capture the write safely.
          if (operation === 'upsert') {
            const input = args as any
            const existing = await delegate.findUnique({ where: input.where })
            return existing
              ? delegate.update({ where: input.where, data: input.update })
              : delegate.create({ data: input.create })
          }
          if (operation === 'createMany' && (args as any).skipDuplicates) {
            const input = args as any
            const rows = Array.isArray(input.data) ? input.data : [input.data]
            let count = 0
            for (const row of rows) {
              try {
                // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Demo overlay createMany writes are deliberately serialized to bound database load and preserve deterministic input order.
                await delegate.create({ data: row })
                count += 1
              } catch (error) {
                if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error
              }
            }
            return { count }
          }
          return query(args)
        },
      },
    },
  })
  return { client, rawClient }
}

async function loadOverlayMetadata() {
  const [primaryKeys, columns] = await Promise.all([
    rootPrisma.$queryRaw<DemoOverlayPrimaryKeyMetadata[]>`
    SELECT
      cls.relname AS table_name,
      attr.attname AS column_name,
      pg_catalog.format_type(attr.atttypid, attr.atttypmod) AS column_type
    FROM pg_catalog.pg_class cls
    JOIN pg_catalog.pg_namespace ns ON ns.oid = cls.relnamespace
    JOIN pg_catalog.pg_index idx ON idx.indrelid = cls.oid AND idx.indisprimary
    JOIN pg_catalog.pg_attribute attr ON attr.attrelid = cls.oid AND attr.attnum = ANY(idx.indkey)
    WHERE ns.nspname = 'public'
      AND cls.relkind = 'r'
      AND cls.relname NOT IN ('_prisma_migrations', 'demo_session_leases')
    ORDER BY cls.relname
  `,
    rootPrisma.$queryRaw<DemoOverlayColumnMetadata[]>`
    SELECT table_name, column_name, column_default, is_generated, ordinal_position
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name NOT IN ('_prisma_migrations', 'demo_session_leases')
    ORDER BY table_name, ordinal_position
  `,
  ])
  const columnsByTable = new Map<string, DemoOverlayColumnMetadata[]>()
  for (const column of columns) {
    const list = columnsByTable.get(column.table_name) || []
    list.push(column)
    columnsByTable.set(column.table_name, list)
  }
  return { primaryKeys, columnsByTable }
}

type OverlayMetadataQueryClient = Pick<PrismaClient, '$queryRaw'>

async function loadOverlayObjects(client: OverlayMetadataQueryClient, schemaName: string, overlaySchema: string) {
  const [views, overlayTables, triggers, routines] = await Promise.all([
    client.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name
      FROM information_schema.views
      WHERE table_schema = ${schemaName}
    `,
    client.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = ${overlaySchema}
        AND table_type = 'BASE TABLE'
    `,
    client.$queryRaw<Array<{ trigger_name: string }>>`
      SELECT trigger_name
      FROM information_schema.triggers
      WHERE trigger_schema = ${schemaName}
    `,
    client.$queryRaw<Array<{ routine_name: string }>>`
      SELECT routine_name
      FROM information_schema.routines
      WHERE routine_schema = ${schemaName}
        AND routine_type = 'FUNCTION'
    `,
  ])

  return {
    views: new Set(views.map((entry) => entry.table_name)),
    overlayTables: new Set(overlayTables.map((entry) => entry.table_name)),
    triggers: new Set(triggers.map((entry) => entry.trigger_name)),
    routines: new Set(routines.map((entry) => entry.routine_name)),
  }
}

function overlayTableIsComplete(
  primaryKey: DemoOverlayPrimaryKeyMetadata,
  objects: Awaited<ReturnType<typeof loadOverlayObjects>>,
) {
  const triggerName = `write_${primaryKey.table_name}`
  return objects.views.has(primaryKey.table_name)
    && objects.overlayTables.has(primaryKey.table_name)
    && objects.overlayTables.has(`${primaryKey.table_name}__deleted`)
    && objects.triggers.has(triggerName)
    && objects.routines.has(triggerName)
}

function overlayTableHasPartialObjects(
  primaryKey: DemoOverlayPrimaryKeyMetadata,
  objects: Awaited<ReturnType<typeof loadOverlayObjects>>,
) {
  const triggerName = `write_${primaryKey.table_name}`
  return objects.views.has(primaryKey.table_name)
    || objects.overlayTables.has(primaryKey.table_name)
    || objects.overlayTables.has(`${primaryKey.table_name}__deleted`)
    || objects.triggers.has(triggerName)
    || objects.routines.has(triggerName)
}

async function initializeDemoSession(schemaName: string, overlaySchema: string) {
  const { primaryKeys, columnsByTable } = await loadOverlayMetadata()
  await rootPrisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${schemaName}))`
    const schemaState = await tx.$queryRaw<Array<{ schema_exists: boolean; overlay_exists: boolean }>>`
      SELECT
        EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = ${schemaName}) AS schema_exists,
        EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = ${overlaySchema}) AS overlay_exists
    `
    const schemaExists = schemaState[0]?.schema_exists === true
    const overlaySchemaExists = schemaState[0]?.overlay_exists === true
    const objects = schemaExists
      ? await loadOverlayObjects(tx, schemaName, overlaySchema)
      : undefined
    const missingPrimaryKeys = primaryKeys.filter((primaryKey) => !objects || !overlayTableIsComplete(primaryKey, objects))
    if (schemaExists && missingPrimaryKeys.length === 0) return

    // A schema with no views is the failure mode seen after an interrupted or
    // partially deployed overlay initialization. Rebuild that empty schema
    // atomically. If only newly added tables are missing, add those tables in
    // place so an active visitor's existing changes are preserved.
    const canPatchInPlace = schemaExists
      && overlaySchemaExists
      && missingPrimaryKeys.length > 0
      && missingPrimaryKeys.every((primaryKey) => !overlayTableHasPartialObjects(primaryKey, objects!))
    const tablesToBuild = canPatchInPlace ? missingPrimaryKeys : primaryKeys

    if (!canPatchInPlace) {
      // react-doctor-disable-next-line react-doctor/raw-sql-injection-risk -- PostgreSQL identifiers cannot be bound; quotePostgresIdentifier strictly double-quotes and escapes the server-generated overlay schema name.
      await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quotePostgresIdentifier(overlaySchema)} CASCADE`)
      // react-doctor-disable-next-line react-doctor/raw-sql-injection-risk -- PostgreSQL identifiers cannot be bound; quotePostgresIdentifier strictly double-quotes and escapes the server-generated session schema name.
      await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quotePostgresIdentifier(schemaName)} CASCADE`)
      // react-doctor-disable-next-line react-doctor/raw-sql-injection-risk -- PostgreSQL identifiers cannot be bound; quotePostgresIdentifier strictly double-quotes and escapes the server-generated overlay schema name.
      await tx.$executeRawUnsafe(`CREATE SCHEMA ${quotePostgresIdentifier(overlaySchema)}`)
      // react-doctor-disable-next-line react-doctor/raw-sql-injection-risk -- PostgreSQL identifiers cannot be bound; quotePostgresIdentifier strictly double-quotes and escapes the server-generated session schema name.
      await tx.$executeRawUnsafe(`CREATE SCHEMA ${quotePostgresIdentifier(schemaName)}`)
    }

    for (const primaryKey of tablesToBuild) {
      const columns = columnsByTable.get(primaryKey.table_name)
      if (!columns?.length) continue
      const statements = buildTableOverlayStatements(schemaName, overlaySchema, primaryKey, columns)
      for (const statement of statements) {
        // These DDL commands depend on one another and must remain ordered.
        // react-doctor-disable-next-line react-doctor/async-await-in-loop
        await tx.$executeRawUnsafe(statement)
      }
    }
  }, { timeout: 120_000, maxWait: 30_000 })
}

async function touchDemoSessionLease(schemaName: string, overlaySchema: string) {
  const expiresAt = new Date(Date.now() + getDemoSessionTtlMinutes() * 60_000)
  await rootPrisma.$executeRaw`
    INSERT INTO "demo_session_leases" ("schemaName", "overlaySchema", "expiresAt", "createdAt", "updatedAt")
    VALUES (${schemaName}, ${overlaySchema}, ${expiresAt}, NOW(), NOW())
    ON CONFLICT ("schemaName") DO UPDATE SET "expiresAt" = EXCLUDED."expiresAt", "updatedAt" = NOW()
  `
}

async function cleanupExpiredDemoSessions() {
  const now = Date.now()
  if ((globalForPrisma.demoCleanupAt || 0) > now - 5 * 60_000) return
  globalForPrisma.demoCleanupAt = now
  const expired = await rootPrisma.$queryRaw<Array<{ schemaName: string; overlaySchema: string }>>`
    SELECT "schemaName", "overlaySchema" FROM "demo_session_leases" WHERE "expiresAt" < NOW() LIMIT 20
  `
  for (const lease of expired) {
    const cached = sessionClients.get(lease.schemaName)
    if (cached) {
      await cached.rawClient.$disconnect().catch(() => undefined)
      sessionClients.delete(lease.schemaName)
    }
    await rootPrisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quotePostgresIdentifier(lease.schemaName)} CASCADE`)
      await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quotePostgresIdentifier(lease.overlaySchema)} CASCADE`)
      await tx.$executeRaw`DELETE FROM "demo_session_leases" WHERE "schemaName" = ${lease.schemaName}`
    })
  }
}

export async function activateDemoPrismaSession(sessionId: string | null | undefined) {
  if (!demoOverlayEnabled() || !sessionId) return
  const { schemaName, overlaySchema } = getSessionSchemaNames(sessionId)
  // Enter the request context before the first await. AsyncLocalStorage state
  // entered after an async boundary remains local to this callee and the
  // awaiting route can otherwise continue on the public baseline client.
  sessionContext.enterWith({ schemaName })
  let initializer = sessionInitializers.get(schemaName)
  if (!initializer) {
    initializer = initializeDemoSession(schemaName, overlaySchema)
    sessionInitializers.set(schemaName, initializer)
  }
  try {
    await initializer
  } catch (error) {
    sessionInitializers.delete(schemaName)
    throw error
  }
  if (!sessionClients.has(schemaName)) sessionClients.set(schemaName, createSessionClient(schemaName))
  await touchDemoSessionLease(schemaName, overlaySchema)
  void cleanupExpiredDemoSessions().catch((error) => console.error('[DEMO] Failed to clean expired session overlays:', error))
}

export async function discardDemoPrismaSession(sessionId: string | null | undefined) {
  if (!demoOverlayEnabled() || !sessionId) return
  const { schemaName, overlaySchema } = getSessionSchemaNames(sessionId)
  const cached = sessionClients.get(schemaName)
  if (cached) await cached.rawClient.$disconnect().catch(() => undefined)
  sessionClients.delete(schemaName)
  sessionInitializers.delete(schemaName)
  await rootPrisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quotePostgresIdentifier(schemaName)} CASCADE`)
    await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quotePostgresIdentifier(overlaySchema)} CASCADE`)
    await tx.$executeRaw`DELETE FROM "demo_session_leases" WHERE "schemaName" = ${schemaName}`
  })
}

const prismaProxy = new Proxy(rootPrisma, {
  get(target, property) {
    const schemaName = sessionContext.getStore()?.schemaName || getRequestDemoSchemaName()
    const selected = schemaName
      ? sessionClients.get(schemaName)?.client || safeRootPrisma
      : demoOverlayEnabled() ? safeRootPrisma : target
    const value = Reflect.get(selected as object, property, selected)
    return typeof value === 'function' ? value.bind(selected) : value
  },
})

export const prisma = prismaProxy as PrismaClient
