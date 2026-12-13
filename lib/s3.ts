import {
  S3Client,
  HeadBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3'
import { Readable } from 'stream'
import * as fs from 'fs/promises'
import * as path from 'path'
import { getStorageConfig, isStorageConfigured } from './config/storage'
import { getSafeLocalAvatarPath, getTrustedExternalAvatarUrl, isExternalAvatarValue } from './avatar-url'

type S3Config = {
  bucket: string
  region: string
}

const getS3Config = (): S3Config => {
  const config = getStorageConfig()
  return { bucket: config.bucket, region: config.region }
}

const getS3Client = (): S3Client => {
  const config = getStorageConfig()
  const { region, endpoint, accessKeyId, secretAccessKey, sessionToken, forcePathStyle } = config

  if (accessKeyId && secretAccessKey) {
    return new S3Client({
      region,
      endpoint,
      forcePathStyle,
      credentials: {
        accessKeyId,
        secretAccessKey,
        sessionToken,
      },
    })
  }

  return new S3Client({ region, endpoint, forcePathStyle })
}

const streamToBuffer = async (stream: Readable): Promise<Buffer> => {
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

export const uploadToS3 = async (options: {
  key: string
  body: Buffer
  contentType: string
}): Promise<void> => {
  if (usesLocalStorage()) {
    const filePath = getLocalStoragePath(options.key)
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, options.body, { mode: 0o600 })
    return
  }

  const { bucket } = getS3Config()
  const client = getS3Client()

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: options.key,
      Body: options.body,
      ContentType: options.contentType,
    })
  )
}

export const deleteFromS3 = async (key: string): Promise<void> => {
  if (usesLocalStorage()) {
    try {
      await fs.unlink(getLocalStoragePath(key))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    return
  }

  const { bucket } = getS3Config()
  const client = getS3Client()

  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  )
}

export const listS3Objects = async (prefix: string): Promise<Array<{
  key: string
  size: number
  lastModified: Date | null
}>> => {
  if (usesLocalStorage()) {
    const root = getLocalStorageRoot()
    const start = getLocalStoragePath(prefix)
    const objects: Array<{ key: string; size: number; lastModified: Date | null }> = []

    const walk = async (directory: string): Promise<void> => {
      let entries
      try {
        entries = await fs.readdir(directory, { withFileTypes: true })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
        throw error
      }

      await Promise.all(entries.map(async (entry) => {
        const entryPath = path.join(directory, entry.name)
        if (entry.isDirectory()) {
          await walk(entryPath)
          return
        }
        if (!entry.isFile()) return
        const stats = await fs.stat(entryPath)
        objects.push({
          key: path.relative(root, entryPath).split(path.sep).join('/'),
          size: stats.size,
          lastModified: stats.mtime,
        })
      }))
    }

    await walk(start)
    return objects
  }

  const { bucket } = getS3Config()
  const client = getS3Client()
  const objects: Array<{ key: string; size: number; lastModified: Date | null }> = []

  let continuationToken: string | undefined
  do {
    const listResponse = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      })
    )

    listResponse.Contents?.forEach((item) => {
      if (item.Key) {
        objects.push({
          key: item.Key,
          size: item.Size || 0,
          lastModified: item.LastModified || null,
        })
      }
    })

    continuationToken = listResponse.NextContinuationToken
  } while (continuationToken)

  return objects
}

const getLocalStorageRoot = (): string => {
  const config = getStorageConfig()
  return path.resolve(config.localPath || path.join(process.cwd(), 'storage'))
}

const getLocalStoragePath = (key: string): string => {
  const root = getLocalStorageRoot()
  const normalized = key.replace(/\\/g, '/').replace(/^\/+/, '')
  const filePath = path.resolve(root, normalized)
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    throw new Error('Invalid storage key')
  }
  return filePath
}

const usesLocalStorage = (): boolean => getStorageConfig().driver === 'local'

export const getS3ObjectStream = async (key: string) => {
  if (usesLocalStorage()) {
    const body = await fs.readFile(getLocalStoragePath(key))
    return {
      Body: Readable.from(body),
      ContentLength: body.length,
      ContentType: undefined,
    }
  }

  const { bucket } = getS3Config()
  const client = getS3Client()

  const response = await client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  )

  return response
}

export const getS3ObjectBuffer = async (key: string): Promise<Buffer> => {
  const response = await getS3ObjectStream(key)
  if (!response.Body) {
    throw new Error('S3 object body is empty.')
  }
  return streamToBuffer(response.Body as Readable)
}

export const downloadFromS3 = async (key: string): Promise<{
  body: Buffer
  contentType: string | null
  contentLength: number
}> => {
  const response = await getS3ObjectStream(key)
  if (!response.Body) {
    throw new Error('S3 object body is empty.')
  }
  const body = await streamToBuffer(response.Body as Readable)
  return {
    body,
    contentType: response.ContentType || null,
    contentLength: response.ContentLength ?? body.length,
  }
}

export const isS3Configured = (): boolean => {
  return isStorageConfigured()
}

export const checkS3Connection = async (): Promise<void> => {
  if (usesLocalStorage()) {
    const root = getLocalStorageRoot()
    await fs.mkdir(root, { recursive: true })
    await fs.access(root, fs.constants.R_OK | fs.constants.W_OK)
    return
  }

  const { bucket } = getS3Config()
  const client = getS3Client()
  await client.send(new HeadBucketCommand({ Bucket: bucket }))
}

const resolveAvatarUrl = async (avatar: string | null): Promise<string | null> => {
  return resolveAvatarDisplayUrl(avatar)
}

export const resolveAvatarDisplayUrl = (
  avatar: string | null,
  options?: {
    userId?: string | null
    updatedAt?: Date | string | null
  }
): string | null => {
  if (!avatar) {
    return null
  }
  if (isExternalAvatarValue(avatar)) {
    return getTrustedExternalAvatarUrl(avatar)
  }
  if (avatar.startsWith('/') || avatar.startsWith('public/')) {
    return getSafeLocalAvatarPath(avatar)
  }
  const basePath = options?.userId ? `/api/users/${options.userId}/avatar` : '/api/users/me/avatar'
  const version = options?.updatedAt ? new Date(options.updatedAt).getTime() : null
  return version && Number.isFinite(version) ? `${basePath}?v=${version}` : basePath
}
