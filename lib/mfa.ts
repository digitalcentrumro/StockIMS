import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'crypto'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const TOTP_PERIOD_SECONDS = 30
const TOTP_DIGITS = 6

function encryptionKey() {
  const material = process.env.STOCKIMS_ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET
  if (!material) {
    throw new Error('STOCKIMS_ENCRYPTION_KEY or NEXTAUTH_SECRET is required for MFA')
  }
  return createHash('sha256').update(material).digest()
}

export function generateMfaSecret(): string {
  return encodeBase32(randomBytes(20))
}

export function buildTotpUri(secret: string, username: string, issuer = 'StockIMS'): string {
  const label = `${issuer}:${username}`
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  })
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`
}

export function encryptMfaSecret(secret: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [iv, tag, encrypted].map((value) => value.toString('base64url')).join('.')
}

export function decryptMfaSecret(payload: string): string {
  const [ivValue, tagValue, encryptedValue] = payload.split('.')
  if (!ivValue || !tagValue || !encryptedValue) {
    throw new Error('Invalid MFA secret payload')
  }
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivValue, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'))
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64url')),
    decipher.final(),
  ])
  return decrypted.toString('utf8')
}

export function verifyTotp(secret: string, suppliedCode: string, now = Date.now()): boolean {
  const code = suppliedCode.replace(/\s+/g, '')
  if (!/^\d{6}$/.test(code)) return false

  const counter = Math.floor(now / 1000 / TOTP_PERIOD_SECONDS)
  for (let offset = -1; offset <= 1; offset += 1) {
    const expected = totpAtCounter(secret, counter + offset)
    const actualBuffer = Buffer.from(code)
    const expectedBuffer = Buffer.from(expected)
    if (actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer)) {
      return true
    }
  }
  return false
}

function totpAtCounter(secret: string, counter: number): string {
  const counterBuffer = Buffer.alloc(8)
  counterBuffer.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', decodeBase32(secret)).update(counterBuffer).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary = (
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  )
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0')
}

function encodeBase32(input: Buffer): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of input) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }
  return output
}

function decodeBase32(input: string): Buffer {
  let bits = 0
  let value = 0
  const output: number[] = []
  for (const character of input.toUpperCase().replace(/=+$/g, '')) {
    const index = BASE32_ALPHABET.indexOf(character)
    if (index < 0) throw new Error('Invalid base32 MFA secret')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(output)
}
