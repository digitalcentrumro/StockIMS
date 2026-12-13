const CSRF_TOKEN_LENGTH = 32

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false

  let result = 0
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return result === 0
}

/**
 * Generate a CSRF token using Web Crypto so it works in both Node and Edge runtimes.
 */
function generateCsrfToken(): string {
  const bytes = new Uint8Array(CSRF_TOKEN_LENGTH)
  globalThis.crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

async function signToken(token: string): Promise<string> {
  const csrfSecret = process.env.CSRF_SECRET || process.env.NEXTAUTH_SECRET
  if (!csrfSecret) {
    throw new Error('CSRF_SECRET or NEXTAUTH_SECRET must be configured')
  }

  const encoder = new TextEncoder()
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(csrfSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )

  const signature = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(token))
  return `${token}.${bytesToHex(new Uint8Array(signature))}`
}

/**
 * Create a signed CSRF token.
 */
export async function createCsrfToken(): Promise<{ token: string; signedToken: string }> {
  const token = generateCsrfToken()
  const signedToken = await signToken(token)
  return { token, signedToken }
}

/**
 * Verify a signed CSRF token.
 */
export async function verifyCsrfToken(signedToken: string): Promise<boolean> {
  try {
    const [token, signature] = signedToken.split('.')
    if (!token || !signature) {
      return false
    }

    const expectedSignedToken = await signToken(token)
    const expectedSignature = expectedSignedToken.split('.')[1]
    return constantTimeEqual(signature, expectedSignature)
  } catch {
    return false
  }
}
