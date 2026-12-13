/**
 * Form validation utilities
 */

export interface ValidationError {
  field: string
  message: string
}

export type TicketType = 'onboarding' | 'offboarding' | 'purchase'

function getFormatPrefix(format: string): string {
  const markerIndex = format.search(/X+/i)
  const prefix = markerIndex >= 0 ? format.slice(0, markerIndex) : format
  return prefix.replace(/[^A-Za-z0-9-]/g, '').toUpperCase()
}

function getFormatValueLength(format: string): number | null {
  return format.match(/X+/i)?.[0].length ?? null
}

function constrainTicketValue(value: string, format: string): string {
  const allowedLength = getFormatValueLength(format)
  return allowedLength ? value.slice(0, allowedLength) : value
}

export function formatTicketInputWithFormat(value: string, format: string): string {
  if (!value) return ''

  const cleaned = value.replace(/[^A-Za-z0-9-]/g, '').toUpperCase()
  const prefix = getFormatPrefix(format)
  if (!prefix) return cleaned

  const prefixWithoutDash = prefix.replace(/-+$/g, '')
  const separator = '-'

  if (cleaned.startsWith(prefixWithoutDash)) {
    const suffix = constrainTicketValue(cleaned
      .slice(prefixWithoutDash.length)
      .replace(/^-+/, '')
      .replace(/-{2,}/g, '-'), format)
    return suffix ? `${prefixWithoutDash}${separator}${suffix}` : `${prefixWithoutDash}${separator}`
  }

  if (/^\d+$/.test(cleaned)) {
    return `${prefix}${constrainTicketValue(cleaned, format)}`
  }

  return cleaned
}

/**
 * Auto-format ticket input based on type
 * REQ- for onboarding/offboarding, PUR- for purchase tickets
 */
export function formatTicketInput(value: string, type: TicketType): string {
  return formatTicketInputWithFormat(value, type === 'purchase' ? 'PUR-XXXX' : 'REQ-XXXX')
}

/**
 * Validate ticket format
 */
export function validateTicketFormat(value: string, type: TicketType): ValidationError | null {
  if (!value || value.trim() === '') {
    return null // Empty is valid (optional field)
  }
  
  const formatted = formatTicketInput(value, type)
  
  if (type === 'purchase') {
    if (!/^PUR-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(formatted)) {
      return {
        field: 'ticket',
        message: 'Invalid format. Expected: PUR-XXXX',
      }
    }
  } else {
    if (!/^REQ-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(formatted)) {
      return {
        field: 'ticket',
        message: 'Invalid format. Expected: REQ-XXXX',
      }
    }
  }
  
  return null
}

/**
 * Validate date range - ensure end date is not before start date
 */
export function validateDateRange(startDate: string | null, endDate: string | null): ValidationError | null {
  if (!startDate || !endDate) {
    return null // Both dates required for validation
  }
  
  const start = new Date(startDate)
  const end = new Date(endDate)
  
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return {
      field: 'endDate',
      message: 'Invalid date format',
    }
  }
  
  if (end < start) {
    return {
      field: 'endDate',
      message: 'End date cannot be before start date',
    }
  }
  
  return null
}

/**
 * Validate required field
 */
export function validateRequired(value: string | null | undefined, fieldName: string): ValidationError | null {
  if (!value || value.trim() === '') {
    return {
      field: fieldName,
      message: `${fieldName} is required`,
    }
  }
  return null
}

/**
 * Validate email format (if needed in future)
 */
function validateEmail(email: string): ValidationError | null {
  if (!email || email.trim() === '') {
    return null // Empty is valid if optional
  }
  
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailRegex.test(email)) {
    return {
      field: 'email',
      message: 'Invalid email format',
    }
  }
  
  return null
}















