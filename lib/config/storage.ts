import {
  CreateBucketCommand,
  HeadBucketCommand,
  S3Client,
} from '@aws-sdk/client-s3'

export interface StorageConfig {
  driver: 'local' | 's3'
  localPath?: string
  bucket: string
  region: string
  endpoint?: string
  accessKeyId?: string
  secretAccessKey?: string
  sessionToken?: string
  forcePathStyle: boolean
  autoCreateBucket: boolean
}

function firstEnv(...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key]

    if (value && value.trim().length > 0) {
      return value.trim()
    }
  }

  return undefined
}

function parseBoolean(
  value: string | undefined,
  fallback: boolean
): boolean {
  if (!value) return fallback

  const normalized = value.trim().toLowerCase()

  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true
  }

  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false
  }

  throw new Error(
    `Invalid boolean value "${value}". Expected true/false, 1/0, yes/no, or on/off.`
  )
}

function parseStorageDriver(
  value: string | undefined
): 'local' | 's3' {
  const normalized = value?.trim().toLowerCase() || 'local'

  if (normalized === 'local' || normalized === 's3') {
    return normalized
  }

  throw new Error(
    `Invalid STOCKIMS_STORAGE_DRIVER value "${value}". Expected "local" or "s3".`
  )
}

export function getStorageConfig(): StorageConfig {
  const driver = parseStorageDriver(
    firstEnv('STOCKIMS_STORAGE_DRIVER')
  )

  const localPath = firstEnv(
    'STOCKIMS_STORAGE_LOCAL_PATH'
  )

  const bucket = firstEnv(
    'STOCKIMS_STORAGE_BUCKET',
    'RAILWAY_BUCKET_NAME',
    'BUCKET',
    'AWS_S3_BUCKET',
    'S3_BUCKET',
    'MINIO_BUCKET'
  )

  const region =
    firstEnv(
      'STOCKIMS_STORAGE_REGION',
      'REGION',
      'AWS_REGION',
      'S3_REGION',
      'MINIO_REGION'
    ) || 'us-east-1'

  const endpoint = firstEnv(
    'STOCKIMS_STORAGE_ENDPOINT',
    'RAILWAY_BUCKET_ENDPOINT',
    'AWS_S3_ENDPOINT',
    'AWS_ENDPOINT_URL_S3',
    'S3_ENDPOINT',
    'MINIO_ENDPOINT'
  )

  const accessKeyId = firstEnv(
    'STOCKIMS_STORAGE_ACCESS_KEY',
    'AWS_ACCESS_KEY_ID',
    'S3_ACCESS_KEY_ID',
    'S3_ACCESS_KEY',
    'MINIO_ROOT_USER',
    'MINIO_ACCESS_KEY'
  )

  const secretAccessKey = firstEnv(
    'STOCKIMS_STORAGE_SECRET_KEY',
    'AWS_SECRET_ACCESS_KEY',
    'S3_SECRET_ACCESS_KEY',
    'S3_SECRET_KEY',
    'MINIO_ROOT_PASSWORD',
    'MINIO_SECRET_KEY'
  )

  const sessionToken = firstEnv(
    'STOCKIMS_STORAGE_SESSION_TOKEN',
    'AWS_SESSION_TOKEN',
    'S3_SESSION_TOKEN'
  )

  if (driver === 's3' && !bucket) {
    throw new Error(
      'S3-compatible storage is not configured. ' +
        'Set STOCKIMS_STORAGE_BUCKET or a supported bucket alias.'
    )
  }

  const forcePathStyle = parseBoolean(
    firstEnv(
      'STOCKIMS_STORAGE_FORCE_PATH_STYLE',
      'S3_FORCE_PATH_STYLE',
      'MINIO_FORCE_PATH_STYLE'
    ),
    Boolean(endpoint)
  )

  const autoCreateBucket = parseBoolean(
    firstEnv('STOCKIMS_STORAGE_AUTO_CREATE_BUCKET'),
    false
  )

  return {
    driver,
    localPath,
    bucket: bucket || 'local',
    region,
    endpoint,
    accessKeyId,
    secretAccessKey,
    sessionToken,
    forcePathStyle,
    autoCreateBucket,
  }
}

export function isStorageConfigured(): boolean {
  try {
    getStorageConfig()
    return true
  } catch {
    return false
  }
}

export function createStorageClient(
  config: StorageConfig = getStorageConfig()
): S3Client | null {
  if (config.driver === 'local') {
    return null
  }

  const credentials =
    config.accessKeyId && config.secretAccessKey
      ? {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
          sessionToken: config.sessionToken,
        }
      : undefined

  return new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials,
  })
}

function isMissingBucketError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }

  const candidate = error as {
    name?: string
    $metadata?: {
      httpStatusCode?: number
    }
  }

  return (
    candidate.name === 'NotFound' ||
    candidate.name === 'NoSuchBucket' ||
    candidate.$metadata?.httpStatusCode === 404
  )
}

function isRetryableStorageError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }

  const candidate = error as {
    name?: string
    code?: string
    $retryable?: unknown
    $metadata?: {
      httpStatusCode?: number
    }
  }

  const retryableCodes = new Set([
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'ENOTFOUND',
    'InternalError',
    'ServiceUnavailable',
    'SlowDown',
  ])

  const statusCode = candidate.$metadata?.httpStatusCode

  return (
    Boolean(candidate.$retryable) ||
    retryableCodes.has(candidate.name || '') ||
    retryableCodes.has(candidate.code || '') ||
    statusCode === 429 ||
    (statusCode !== undefined && statusCode >= 500)
  )
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })
}

async function createBucket(
  client: S3Client,
  config: StorageConfig
): Promise<void> {
  const isAwsS3 =
    !config.endpoint ||
    config.endpoint.includes('amazonaws.com')

  await client.send(
    new CreateBucketCommand({
      Bucket: config.bucket,
      ...(isAwsS3 && config.region !== 'us-east-1'
        ? {
            CreateBucketConfiguration: {
              LocationConstraint: config.region as never,
            },
          }
        : {}),
    })
  )
}

export async function initializeStorage(): Promise<void> {
  const config = getStorageConfig()

  if (config.driver === 'local') {
    console.info('Using local storage.')
    return
  }

  const client = createStorageClient(config)

  if (!client) {
    throw new Error('Unable to create S3 storage client.')
  }

  const maximumAttempts = 30
  const retryDelayMs = 2_000

  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    try {
      await client.send(
        new HeadBucketCommand({
          Bucket: config.bucket,
        })
      )

      console.info(
        `Object storage bucket "${config.bucket}" is ready.`
      )

      return
    } catch (error) {
      if (isMissingBucketError(error)) {
        if (!config.autoCreateBucket) {
          throw new Error(
            `Object storage bucket "${config.bucket}" does not exist. ` +
              'Create it manually or set ' +
              'STOCKIMS_STORAGE_AUTO_CREATE_BUCKET=true.',
            { cause: error }
          )
        }

        console.info(
          `Creating object storage bucket "${config.bucket}"...`
        )

        await createBucket(client, config)

        console.info(
          `Object storage bucket "${config.bucket}" was created.`
        )

        return
      }

      if (
        !isRetryableStorageError(error) ||
        attempt === maximumAttempts
      ) {
        throw new Error(
          `Object storage initialization failed for bucket ` +
            `"${config.bucket}". Check the endpoint, credentials, ` +
            'region, and permissions.',
          { cause: error }
        )
      }

      console.warn(
        `Object storage is not ready. Retrying ` +
          `(${attempt}/${maximumAttempts})...`
      )

      await sleep(retryDelayMs)
    }
  }
}