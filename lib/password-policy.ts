/**
 * Password policy validation and utilities
 */

export interface PasswordValidationResult {
  valid: boolean
  errors: string[]
}

function getSecureRandomIndex(maxExclusive: number): number {
  const random = new Uint32Array(1)
  const maxValidValue = Math.floor(0xffffffff / maxExclusive) * maxExclusive

  do {
    globalThis.crypto.getRandomValues(random)
  } while (random[0] >= maxValidValue)

  return random[0] % maxExclusive
}

function getSecureRandomCharacter(characters: string): string {
  return characters[getSecureRandomIndex(characters.length)]
}

/**
 * Validate password against security policy
 * Requirements:
 * - Minimum 12 characters
 * - At least one uppercase letter
 * - At least one lowercase letter
 * - At least one number
 * - At least one special character
 */
export function validatePassword(password: string): PasswordValidationResult {
  const errors: string[] = []

  if (password.length < 12) {
    errors.push('Password must be at least 12 characters long')
  }

  if (!/[A-Z]/.test(password)) {
    errors.push('Password must contain at least one uppercase letter')
  }

  if (!/[a-z]/.test(password)) {
    errors.push('Password must contain at least one lowercase letter')
  }

  if (!/[0-9]/.test(password)) {
    errors.push('Password must contain at least one number')
  }

  if (!/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/.test(password)) {
    errors.push('Password must contain at least one special character (!@#$%^&*()_+-=[]{}|;:,.<>?)')
  }

  // Check for common weak passwords
  const commonPasswords = [
    'password',
    'password123',
    '12345678',
    'qwerty',
    'admin',
    'letmein',
    'welcome',
    'monkey',
    '1234567890',
    'password1',
  ]

  const lowerPassword = password.toLowerCase()
  if (commonPasswords.some((common) => lowerPassword.includes(common))) {
    errors.push('Password is too common or easily guessable')
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}

/**
 * Generate a secure random password (for admin use)
 */
function generateSecurePassword(length: number = 16): string {
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const lowercase = 'abcdefghijklmnopqrstuvwxyz'
  const numbers = '0123456789'
  const special = '!@#$%^&*()_+-=[]{}|;:,.<>?'
  const all = uppercase + lowercase + numbers + special

  const password = [
    getSecureRandomCharacter(uppercase),
    getSecureRandomCharacter(lowercase),
    getSecureRandomCharacter(numbers),
    getSecureRandomCharacter(special),
  ]

  for (let i = password.length; i < length; i++) {
    password.push(getSecureRandomCharacter(all))
  }

  for (let i = password.length - 1; i > 0; i--) {
    const j = getSecureRandomIndex(i + 1)
    ;[password[i], password[j]] = [password[j], password[i]]
  }

  return password.join('')
}
