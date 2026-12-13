import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

const PREFIX = 'enc:v1:'
const MIN_SECRET_LENGTH = 32

function getKey() {
  const secret = process.env.STOCKIMS_INTEGRATION_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret) {
    throw new Error('STOCKIMS_INTEGRATION_SECRET or NEXTAUTH_SECRET must be configured before encrypted integration credentials can be used.')
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`Integration encryption secret must be at least ${MIN_SECRET_LENGTH} characters long.`)
  }
  return createHash('sha256').update(secret).digest()
}

export function encryptSecret(value: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${Buffer.concat([iv, tag, encrypted]).toString('base64url')}`
}

export function decryptSecret(value: string | null | undefined) {
  if (!value) return ''
  if (!value.startsWith(PREFIX)) return value

  const payload = Buffer.from(value.slice(PREFIX.length), 'base64url')
  const iv = payload.subarray(0, 12)
  const tag = payload.subarray(12, 28)
  const encrypted = payload.subarray(28)
  const decipher = createDecipheriv('aes-256-gcm', getKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}

export function maskSecret(value: string | null | undefined) {
  if (!value) return ''
  return '********'
}

export function isMaskedSecret(value: unknown) {
  return typeof value === 'string' && /^\*{4,}/.test(value)
}

export function decryptConfigSecrets<T extends Record<string, any>>(config: T, secretKeys: string[]) {
  const next: Record<string, any> = { ...config }
  for (const key of secretKeys) {
    if (typeof next[key] === 'string') {
      next[key] = decryptSecret(next[key])
    }
  }
  return next as T
}

export function maskConfigSecrets<T extends Record<string, any>>(config: T, secretKeys: string[]) {
  const next: Record<string, any> = { ...config }
  for (const key of secretKeys) {
    if (typeof next[key] === 'string' && next[key]) {
      next[key] = maskSecret(next[key])
    }
  }
  return next as T
}

export function prepareSecureConfigForSave(
  nextConfig: Record<string, any>,
  existingConfig: Record<string, any>,
  secretKeys: string[],
) {
  const prepared: Record<string, any> = { ...existingConfig, ...nextConfig }

  for (const key of secretKeys) {
    const nextValue = nextConfig[key]

    if (nextValue === undefined || isMaskedSecret(nextValue)) {
      prepared[key] = existingConfig[key] || ''
      continue
    }

    if (typeof nextValue === 'string' && nextValue.trim()) {
      prepared[key] = encryptSecret(nextValue.trim())
      continue
    }

    prepared[key] = ''
  }

  return prepared
}
