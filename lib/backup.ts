import * as fs from 'fs'
import * as path from 'path'
import * as crypto from 'crypto'
import { spawn } from 'child_process'
import { pipeline } from 'stream/promises'
import type { Readable } from 'stream'
import { normalizeBackupConfig, type BackupConfig } from './backup-config'
import { getDemoSampleBackup } from './demo-backup'
import { isDemoMode } from './demo-mode'
import { deleteFromS3, getS3ObjectBuffer, listS3Objects, uploadToS3 } from './s3'

const configuredBackupRoot = (): string | null => {
  const value = process.env.STOCKIMS_BACKUP_LOCAL_PATH?.trim()
  return value ? path.resolve(value) : null
}

export function resolveBackupDirectory(folderLocation: string): string {
  const persistentRoot = configuredBackupRoot()
  const trimmed = folderLocation.trim().replace(/[\\/]+$/, '') || 'backups'

  if (!persistentRoot) {
    return path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(process.cwd(), trimmed)
  }

  const candidate = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : trimmed === 'backups'
      ? persistentRoot
      : path.resolve(persistentRoot, trimmed)

  if (candidate !== persistentRoot && !candidate.startsWith(`${persistentRoot}${path.sep}`)) {
    throw new Error('Backup folder must stay inside STOCKIMS_BACKUP_LOCAL_PATH')
  }

  return candidate
}

let BACKUP_DIR = configuredBackupRoot() ?? path.join(process.cwd(), 'backups')
const ENCRYPTION_ALGORITHM = 'aes-256-gcm'
const BACKUP_S3_PREFIX = 'stockims/backups/'
let backupOperationTail: Promise<void> = Promise.resolve()

export type BackupListItem = {
  filename: string
  path: string
  size: number
  createdAt: Date
  storage: 'local' | 's3'
  key?: string
}

export class InvalidBackupError extends Error {
  constructor(message = 'Backup file is invalid or cannot be decrypted') {
    super(message)
    this.name = 'InvalidBackupError'
  }
}

export async function getBackupConfig(): Promise<BackupConfig | null> {
  try {
    const { prisma } = await import('./prisma')
    const integration = await prisma.integration.findUnique({
      where: { name: 'backups' },
    })

    if (!integration) {
      return null
    }

    try {
      return normalizeBackupConfig(JSON.parse(integration.config), integration.enabled)
    } catch {
      return normalizeBackupConfig(null, integration.enabled)
    }
  } catch (error) {
    console.error('Failed to get backup config:', error)
    return null
  }
}

export function setBackupDirectory(folderLocation: string): void {
  BACKUP_DIR = resolveBackupDirectory(folderLocation)
}

export function getBackupDirectory(): string {
  return BACKUP_DIR
}

export async function getRetentionDays(): Promise<number> {
  const config = await getBackupConfig()
  return config?.retentionDays ?? 30
}

function getEncryptionKey(): Buffer | null {
  const key = process.env.BACKUP_ENCRYPTION_KEY
  if (!key) {
    if (process.env.ALLOW_UNENCRYPTED_BACKUPS === 'true') return null
    throw new Error('BACKUP_ENCRYPTION_KEY is required. Set ALLOW_UNENCRYPTED_BACKUPS=true only for an explicitly accepted plaintext backup policy.')
  }

  if (key.length !== 64 || !/^[0-9a-fA-F]+$/.test(key)) {
    throw new Error('BACKUP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters')
  }

  return Buffer.from(key, 'hex')
}

function decryptBackup(encryptedData: Buffer): Buffer {
  const key = getEncryptionKey()
  if (!key) {
    throw new Error('Encrypted backup requires BACKUP_ENCRYPTION_KEY')
  }

  if (encryptedData.length <= 32) {
    throw new InvalidBackupError()
  }

  try {
    const iv = encryptedData.subarray(0, 16)
    const authTag = encryptedData.subarray(16, 32)
    const encrypted = encryptedData.subarray(32)
    const decipher = crypto.createDecipheriv(ENCRYPTION_ALGORITHM, key, iv)
    decipher.setAuthTag(authTag)

    return Buffer.concat([decipher.update(encrypted), decipher.final()])
  } catch {
    throw new InvalidBackupError()
  }
}

export function ensureBackupDir(): void {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true })
  }
}

function getDatabaseUrl(): string {
  const dbUrl = process.env.DATABASE_URL
  if (!dbUrl) {
    throw new Error('DATABASE_URL environment variable is not set')
  }

  if (!dbUrl.startsWith('postgresql:') && !dbUrl.startsWith('postgres:')) {
    throw new Error('StockIMS supports PostgreSQL only. DATABASE_URL must start with postgresql:// or postgres://')
  }

  return dbUrl
}

function getPostgresToolConnection(rawDbUrl: string): { dbUrl: string; schema?: string; password?: string } {
  const parsed = new URL(rawDbUrl)
  const schema = parsed.searchParams.get('schema') ?? undefined
  // Pass the password through PGPASSWORD instead of the command line, where it
  // would be visible to anyone who can list processes in the container.
  const password = parsed.password ? decodeURIComponent(parsed.password) : undefined
  parsed.password = ''

  const unsupportedParams = [
    'schema',
    'connection_limit',
    'pool_timeout',
    'pgbouncer',
    'statement_cache_size',
  ]

  unsupportedParams.forEach((param) => parsed.searchParams.delete(param))

  return {
    dbUrl: parsed.toString(),
    schema,
    password,
  }
}

// PostgreSQL client tools only need the system basics and libpq (PG*) settings.
// Application secrets (NEXTAUTH_SECRET, BACKUP_ENCRYPTION_KEY, ...) are not inherited.
function getPostgresToolEnv(password?: string): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = {}
  for (const key of ['PATH', 'Path', 'HOME', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT', 'SystemRoot']) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('PG') && key !== 'PGPASSWORD' && value !== undefined) env[key] = value
  }
  if (password) env.PGPASSWORD = password
  return env as NodeJS.ProcessEnv
}

interface RunCommandOptions {
  env: NodeJS.ProcessEnv
  /** Data written to the command's standard input. */
  input?: Buffer
  /** Consumes the command's standard output; the command fails if this rejects. */
  consumeStdout?: (stdout: Readable) => Promise<void>
}

function runCommand(command: string, args: string[], options: RunCommandOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: options.env,
      stdio: [options.input ? 'pipe' : 'ignore', options.consumeStdout ? 'pipe' : 'ignore', 'pipe'],
    })

    let stderr = ''
    let settled = false
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      child.kill()
      reject(error)
    }

    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString()
    })

    child.on('error', (error) => {
      fail(new Error(`Failed to start ${command}: ${error.message}`))
    })

    const stdoutDone = options.consumeStdout && child.stdout
      ? options.consumeStdout(child.stdout)
      : Promise.resolve()
    stdoutDone.catch((error: unknown) => fail(error instanceof Error ? error : new Error(String(error))))

    if (options.input && child.stdin) {
      // An early exit (EPIPE) is reported through the exit code below.
      child.stdin.on('error', () => undefined)
      child.stdin.end(options.input)
    }

    child.on('close', (code) => {
      stdoutDone.then(() => {
        if (settled) return
        settled = true
        if (code === 0) {
          resolve()
          return
        }
        reject(new Error(`${command} exited with code ${code}. ${stderr.trim()}`.trim()))
      }, () => undefined)
    })
  })
}

/**
 * Streams `source` into `backupPath`. With an encryption key the file uses the
 * existing layout `iv (16) | authTag (16) | AES-256-GCM ciphertext`, written
 * without ever storing the plaintext dump on disk.
 */
async function writeBackupStream(source: Readable, backupPath: string, encryptionKey: Buffer | null): Promise<void> {
  const output = fs.createWriteStream(backupPath, { flags: 'wx', mode: 0o600 })

  if (!encryptionKey) {
    await pipeline(source, output)
    return
  }

  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, encryptionKey, iv)
  output.write(Buffer.concat([iv, Buffer.alloc(16)]))
  await pipeline(source, cipher, output)

  const handle = await fs.promises.open(backupPath, 'r+')
  try {
    await handle.write(cipher.getAuthTag(), 0, 16, 16)
  } finally {
    await handle.close()
  }
}

function backupTimestamp(): string {
  return new Date().toISOString().replace('T', '_').replace('Z', '').replace(/[:.]/g, '-')
}

export function createBackupFilename(encrypted: boolean): string {
  return `backup_${backupTimestamp()}_${crypto.randomUUID()}.dump${encrypted ? '.enc' : ''}`
}

async function withBackupOperationLock<T>(operation: () => Promise<T>): Promise<T> {
  const previous = backupOperationTail
  let release!: () => void
  backupOperationTail = new Promise<void>((resolve) => {
    release = resolve
  })

  await previous
  try {
    return await operation()
  } finally {
    release()
  }
}

function getBackupS3Key(filename: string): string {
  return `${BACKUP_S3_PREFIX}${filename}`
}

export function validateBackupEncryptionEnvironment() {
  if (process.env.ALLOW_UNENCRYPTED_BACKUPS === 'true') return
  const key = process.env.BACKUP_ENCRYPTION_KEY
  if (!key || !/^[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error('Encrypted backups require BACKUP_ENCRYPTION_KEY with exactly 64 hexadecimal characters')
  }
}

async function createBackupUnlocked(): Promise<string> {
  const config = await getBackupConfig()
  if (config?.folderLocation) {
    setBackupDirectory(config.folderLocation)
  }

  ensureBackupDir()

  const encryptionKey = getEncryptionKey()
  const backupFileName = createBackupFilename(Boolean(encryptionKey))
  const backupPath = path.join(BACKUP_DIR, backupFileName)
  const { dbUrl: pgToolUrl, schema, password } = getPostgresToolConnection(getDatabaseUrl())
  const schemaArgs = schema ? ['--schema', schema] : []
  let backupComplete = false

  try {
    // pg_dump writes the custom-format archive to stdout, which is encrypted
    // on the fly, so no plaintext dump is ever written to disk.
    await runCommand('pg_dump', [
      '--format=custom',
      '--no-owner',
      '--no-privileges',
      ...schemaArgs,
      '--dbname',
      pgToolUrl,
    ], {
      env: getPostgresToolEnv(password),
      consumeStdout: (stdout) => writeBackupStream(stdout, backupPath, encryptionKey),
    })
    backupComplete = true
    console.log(`${encryptionKey ? 'Encrypted PostgreSQL' : 'PostgreSQL'} backup created: ${backupPath}`)

    if (config?.destinationType === 's3') {
      const backupData = fs.readFileSync(backupPath)
      const backupKey = getBackupS3Key(backupFileName)
      await uploadToS3({
        key: backupKey,
        body: backupData,
        contentType: 'application/octet-stream',
      })
      console.log(`PostgreSQL backup saved to S3-compatible storage: ${backupKey}`)
      return `s3://${backupKey}`
    }

    return backupPath
  } finally {
    if ((!backupComplete || config?.destinationType === 's3') && fs.existsSync(backupPath)) fs.unlinkSync(backupPath)
  }
}

export async function createBackup(): Promise<string> {
  const [backupLocation, { publishRealtimeChange }] = await Promise.all([
    withBackupOperationLock(createBackupUnlocked),
    import('./server/realtime-events'),
  ])
  await publishRealtimeChange({ action: 'CREATE', entity: 'Backup' })
  return backupLocation
}

export async function cleanupOldBackups(): Promise<void> {
  const [config, retentionDays] = await Promise.all([
    getBackupConfig(),
    getRetentionDays(),
  ])
  const now = Date.now()
  const retentionMs = retentionDays * 24 * 60 * 60 * 1000

  if (config?.destinationType === 's3') {
    const objects = await listS3Objects(BACKUP_S3_PREFIX)
    let deletedCount = 0

    await Promise.all(
      objects.map(async (object) => {
        if (!object.key.split('/').pop()?.startsWith('backup_') || !object.lastModified) {
          return
        }

        if (now - object.lastModified.getTime() > retentionMs) {
          await deleteFromS3(object.key)
          deletedCount++
        }
      })
    )

    if (deletedCount > 0) {
      console.log(`Cleaned up ${deletedCount} old S3 backup(s)`)
    }
    return
  }

  ensureBackupDir()

  const files = fs.readdirSync(BACKUP_DIR)
  let deletedCount = 0

  files.forEach((file) => {
    if (!file.startsWith('backup_') || (!file.endsWith('.dump') && !file.endsWith('.dump.enc'))) {
      return
    }

    const filePath = path.join(BACKUP_DIR, file)
    const stats = fs.statSync(filePath)

    if (now - stats.mtimeMs > retentionMs) {
      fs.unlinkSync(filePath)
      console.log(`Deleted old backup: ${file}`)
      deletedCount++
    }
  })

  if (deletedCount > 0) {
    console.log(`Cleaned up ${deletedCount} old backup(s)`)
  }
}

function listLocalBackups(): BackupListItem[] {
  ensureBackupDir()

  const backups = fs.readdirSync(BACKUP_DIR)
    .reduce<BackupListItem[]>((result, file) => {
      if (!file.startsWith('backup_') || (!file.endsWith('.dump') && !file.endsWith('.dump.enc'))) {
        return result
      }

      const filePath = path.join(BACKUP_DIR, file)
      const stats = fs.statSync(filePath)
      result.push({
        filename: file,
        path: filePath,
        size: stats.size,
        createdAt: stats.birthtime,
        storage: 'local',
      })
      return result
    }, [])

  return backups.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
}

export async function listBackups(): Promise<BackupListItem[]> {
  if (isDemoMode()) {
    return [getDemoSampleBackup()]
  }

  const config = await getBackupConfig()

  if (config?.destinationType === 's3') {
    const objects = await listS3Objects(BACKUP_S3_PREFIX)
    return objects
      .reduce<BackupListItem[]>((result, object) => {
        const filename = object.key.split('/').pop()
        if (!filename || !filename.startsWith('backup_') || (!filename.endsWith('.dump') && !filename.endsWith('.dump.enc'))) {
          return result
        }

        result.push({
          filename,
          path: `s3://${object.key}`,
          size: object.size,
          createdAt: object.lastModified || new Date(0),
          storage: 's3',
          key: object.key,
        })
        return result
      }, [])
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  }

  return listLocalBackups()
}

function validateBackupFilename(filename: string): string {
  const normalized = filename.trim()
  if (
    !normalized
    || path.basename(normalized) !== normalized
    || !/^backup_[A-Za-z0-9_.-]+\.dump(?:\.enc)?$/.test(normalized)
  ) {
    throw new Error('Invalid backup filename')
  }
  return normalized
}

async function deleteBackupUnlocked(filename: string): Promise<'local' | 's3'> {
  if (isDemoMode()) throw new Error('Backup deletion is disabled in the public demo')
  const safeFilename = validateBackupFilename(filename)
  const config = await getBackupConfig()

  if (config?.destinationType === 's3') {
    const key = getBackupS3Key(safeFilename)
    const objects = await listS3Objects(BACKUP_S3_PREFIX)
    if (!objects.some((object) => object.key === key)) throw new Error('Backup not found')
    await deleteFromS3(key)
    return 's3'
  }

  ensureBackupDir()
  const filePath = path.join(BACKUP_DIR, safeFilename)
  if (!fs.existsSync(filePath)) throw new Error('Backup not found')
  fs.unlinkSync(filePath)
  return 'local'
}

export async function deleteBackup(filename: string): Promise<'local' | 's3'> {
  const [storage, { publishRealtimeChange }] = await Promise.all([
    withBackupOperationLock(() => deleteBackupUnlocked(filename)),
    import('./server/realtime-events'),
  ])
  await publishRealtimeChange({ action: 'DELETE', entity: 'Backup', entityId: filename })
  return storage
}

async function restoreBackupUnlocked(backupFilename: string): Promise<void> {
  ensureBackupDir()

  if (path.basename(backupFilename) !== backupFilename) {
    throw new Error('Invalid backup filename')
  }

  const config = await getBackupConfig()
  let backupData: Buffer

  if (config?.destinationType === 's3') {
    const backup = (await listBackups()).find((item) => item.filename === backupFilename)
    if (!backup?.key) {
      throw new Error(`Backup file not found: ${backupFilename}`)
    }
    backupData = await getS3ObjectBuffer(backup.key)
  } else {
    const backupPath = path.join(BACKUP_DIR, backupFilename)
    if (!fs.existsSync(backupPath)) {
      throw new Error(`Backup file not found: ${backupFilename}`)
    }
    backupData = fs.readFileSync(backupPath)
  }

  const { dbUrl: pgToolUrl, schema, password } = getPostgresToolConnection(getDatabaseUrl())
  const schemaArgs = schema ? ['--schema', schema] : []
  // Decrypt and authenticate in memory before anything reaches the database;
  // the plaintext archive is streamed to pg_restore and never written to disk.
  const restoreData = backupFilename.endsWith('.dump.enc') ? decryptBackup(backupData) : backupData

  // react-doctor-disable-next-line react-doctor/async-parallel -- Restore must disconnect Prisma before pg_restore mutates the database.
  const { prisma } = await import('./prisma')
  await prisma.$disconnect()

  await runCommand('pg_restore', [
    '--clean',
    '--if-exists',
    '--no-owner',
    '--no-privileges',
    ...schemaArgs,
    '--dbname',
    pgToolUrl,
  ], {
    env: getPostgresToolEnv(password),
    input: restoreData,
  })

  console.log(`PostgreSQL database restored from: ${backupFilename}`)
  console.log('Please restart StockIMS for changes to take effect.')
}

export async function restoreBackup(backupFilename: string): Promise<void> {
  return withBackupOperationLock(() => restoreBackupUnlocked(backupFilename))
}

export async function createSafetyBackupAndRestore(backupFilename: string): Promise<string> {
  return withBackupOperationLock(async () => {
    const safetyBackupPath = await createBackupUnlocked()
    await restoreBackupUnlocked(backupFilename)
    return safetyBackupPath
  })
}

export async function getBackupStats(): Promise<{ totalBackups: number; totalSize: number; oldestBackup: Date | null; newestBackup: Date | null }> {
  const backups = await listBackups()

  if (backups.length === 0) {
    return {
      totalBackups: 0,
      totalSize: 0,
      oldestBackup: null,
      newestBackup: null,
    }
  }

  return {
    totalBackups: backups.length,
    totalSize: backups.reduce((sum, backup) => sum + backup.size, 0),
    oldestBackup: backups[backups.length - 1].createdAt,
    newestBackup: backups[0].createdAt,
  }
}
