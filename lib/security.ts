/**
 * Security utilities for the application
 */

/**
 * Sanitize error messages to prevent information disclosure
 */
export function sanitizeError(error: unknown, isProduction: boolean = process.env.NODE_ENV === 'production'): string {
  if (isProduction) {
    // In production, return generic error messages
    if (error instanceof Error) {
      // Only expose specific error types that are safe
      if (error.name === 'ZodError') {
        return 'Validation error: Please check your input'
      }
      // Generic error for everything else
      return 'An error occurred. Please try again later.'
    }
    return 'An error occurred. Please try again later.'
  }
  
  // In development, show full error details
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

/**
 * Validate file content using magic bytes (file signatures)
 */
export async function validateFileContent(file: File, allowedTypes: string[]): Promise<boolean> {
  // Magic bytes for common file types
  const magicBytes: Record<string, number[][]> = {
    'application/pdf': [[0x25, 0x50, 0x44, 0x46]], // %PDF
    'image/jpeg': [[0xFF, 0xD8, 0xFF]],
    'image/png': [[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]], // PNG signature
    'image/webp': [[0x52, 0x49, 0x46, 0x46]], // RIFF container; MIME check covers WebP intent
    'application/zip': [
      [0x50, 0x4B, 0x03, 0x04], // ZIP file signature
      [0x50, 0x4B, 0x05, 0x06], // Empty ZIP
      [0x50, 0x4B, 0x07, 0x08], // Spanned ZIP
    ],
    'application/x-zip-compressed': [
      [0x50, 0x4B, 0x03, 0x04],
      [0x50, 0x4B, 0x05, 0x06],
      [0x50, 0x4B, 0x07, 0x08],
    ],
    'application/x-rar-compressed': [
      [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x00], // RAR v1.5+
      [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x01, 0x00], // RAR v5.0+
    ],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
      // ZIP signature (XLSX is a ZIP file)
      [0x50, 0x4B, 0x03, 0x04],
      [0x50, 0x4B, 0x05, 0x06],
      [0x50, 0x4B, 0x07, 0x08],
    ],
    'application/vnd.ms-excel': [
      // Old Excel format signatures
      [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1],
    ],
  }

  try {
    const arrayBuffer = await file.slice(0, 8).arrayBuffer()
    const bytes = new Uint8Array(arrayBuffer)

    // Check if file type is in allowed types
    const fileType = file.type
    if (!allowedTypes.includes(fileType)) {
      return false
    }

    // Get magic bytes for this file type
    const expectedBytes = magicBytes[fileType]
    if (!expectedBytes) {
      // If we don't have magic bytes for this type, fall back to MIME type check
      return true
    }

    // Check if file starts with any of the expected magic byte sequences
    return expectedBytes.some((signature) => {
      const fileSignature = bytes.subarray(0, signature.length)
      // react-doctor-disable-next-line react-doctor/insecure-crypto-risk -- Magic byte prefixes are public file signatures, not secrets or auth material.
      if (signature.length !== fileSignature.length) {
        return false
      }

      for (let index = 0; index < signature.length; index += 1) {
        if (signature[index] !== fileSignature[index]) {
          return false
        }
      }

      return true
    })
  } catch (error) {
    console.error('Error validating file content:', error)
    return false
  }
}

/**
 * Sanitize filename to prevent path traversal and other attacks
 */
export function sanitizeFilename(filename: string): string {
  // Remove path components
  let sanitized = filename.replace(/^.*[\\/]/, '')
  
  // Remove dangerous characters
  sanitized = sanitized.replace(/[^a-zA-Z0-9._-]/g, '_')
  
  // Limit length
  sanitized = sanitized.substring(0, 255)
  
  // Ensure it doesn't start with a dot (hidden files)
  sanitized = sanitized.replace(/^\.+/, '')
  
  return sanitized || 'file'
}

/**
 * Extract safe file extension
 */
export function getSafeFileExtension(filename: string): string {
  const sanitized = sanitizeFilename(filename)
  const parts = sanitized.split('.')
  if (parts.length < 2) {
    return ''
  }
  const extension = parts[parts.length - 1].toLowerCase()
  // Whitelist of allowed extensions
  const allowedExtensions = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'xlsx', 'xls']
  return allowedExtensions.includes(extension) ? extension : ''
}

/**
 * Rate limiting store (in-memory, use Redis in production)
 */
const rateLimitStore = new Map<string, { count: number; resetTime: number }>()

/**
 * Simple rate limiter (use Redis or proper rate limiting library in production)
 */
export function checkRateLimit(
  identifier: string,
  maxRequests: number = 10,
  windowMs: number = 60000 // 1 minute
): { allowed: boolean; remaining: number; resetTime: number } {
  const now = Date.now()
  const record = rateLimitStore.get(identifier)

  if (!record || now > record.resetTime) {
    // Create new record
    const resetTime = now + windowMs
    rateLimitStore.set(identifier, { count: 1, resetTime })
    
    // Clean up old records periodically
    if (rateLimitStore.size > 5000) {
      for (const [key, value] of rateLimitStore.entries()) {
        if (now > value.resetTime) {
          rateLimitStore.delete(key)
        }
      }
      while (rateLimitStore.size > 5000) {
        const oldestKey = rateLimitStore.keys().next().value
        if (!oldestKey) break
        rateLimitStore.delete(oldestKey)
      }
    }
    
    return { allowed: true, remaining: maxRequests - 1, resetTime }
  }

  if (record.count >= maxRequests) {
    return { allowed: false, remaining: 0, resetTime: record.resetTime }
  }

  record.count++
  rateLimitStore.set(identifier, record)
  return { allowed: true, remaining: maxRequests - record.count, resetTime: record.resetTime }
}

/**
 * Get client IP address from request
 */
export function getClientIp(request: Request): string {
  if (process.env.STOCKIMS_TRUST_PROXY_HEADERS !== 'true') {
    return 'direct-client'
  }

  // Try various headers that proxies might set
  const headers = request.headers
  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) {
    return forwarded.split(',')[0].trim()
  }
  
  const realIp = headers.get('x-real-ip')
  if (realIp) {
    return realIp
  }
  
  return 'unknown'
}
