import { NextResponse } from 'next/server'
import { sanitizeError } from './security'

export function getHttpStatusForError(error: unknown, fallbackStatus = 500): number {
  const message = error instanceof Error ? error.message : String(error)
  if (message === 'Unauthorized') return 401
  if (message.startsWith('Forbidden')) return 403
  return fallbackStatus
}

export function createRouteErrorResponse(
  error: unknown,
  fallbackMessage: string,
  fallbackStatus = 500,
): NextResponse {
  const status = getHttpStatusForError(error, fallbackStatus)
  const errorMessage = error instanceof Error ? error.message : String(error)
  const message = status === 401
    ? 'Your session has expired or you are not signed in. Sign in and try again.'
    : status === 403
      ? errorMessage.replace(/^Forbidden:\s*/i, '')
      : fallbackMessage
  if (status >= 500) console.error(fallbackMessage, error)
  return NextResponse.json({ error: message }, { status })
}

/**
 * Standardized error response handler
 */
export function createErrorResponse(
  error: unknown,
  statusCode: number = 500,
  customMessage?: string
): NextResponse {
  const isProduction = process.env.NODE_ENV === 'production'
  const resolvedStatusCode = getHttpStatusForError(error, statusCode)
  const errorMessage = error instanceof Error ? error.message : String(error)
  const message = customMessage || (
    resolvedStatusCode === 401
      ? 'Your session has expired or you are not signed in. Sign in and try again.'
      : resolvedStatusCode === 403
        ? errorMessage.replace(/^Forbidden:\s*/i, '')
        : resolvedStatusCode < 500 && typeof error === 'string'
          ? error
      : sanitizeError(error, isProduction)
  )

  // Log full error details server-side (never expose to client)
  if (!isProduction) {
    console.error('API Error:', error)
  } else {
    // In production, log to proper logging service
    console.error('API Error:', {
      message: error instanceof Error ? error.message : String(error),
      name: error instanceof Error ? error.name : 'Unknown',
      // Don't log stack traces in production unless necessary
    })
  }

  return NextResponse.json(
    { error: message },
    { status: resolvedStatusCode }
  )
}

/**
 * Validation error response
 */
export function createValidationErrorResponse(errors: any[]): NextResponse {
  return NextResponse.json(
    { error: 'Validation failed', errors },
    { status: 400 }
  )
}

/**
 * Unauthorized error response
 */
function createUnauthorizedResponse(message: string = 'Unauthorized'): NextResponse {
  return NextResponse.json(
    { error: message },
    { status: 401 }
  )
}

/**
 * Forbidden error response
 */
function createForbiddenResponse(message: string = 'Forbidden'): NextResponse {
  return NextResponse.json(
    { error: message },
    { status: 403 }
  )
}

/**
 * Not found error response
 */
export function createNotFoundResponse(message: string = 'Resource not found'): NextResponse {
  return NextResponse.json(
    { error: message },
    { status: 404 }
  )
}
