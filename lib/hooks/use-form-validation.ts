'use client'

import { useState, useCallback, useEffect } from 'react'
import {
  formatTicketInput,
  validateTicketFormat,
  validateDateRange,
  validateRequired,
  type TicketType,
  type ValidationError,
} from '@/lib/utils/validation'

export interface FormValidationState {
  errors: Record<string, string>
  touched: Record<string, boolean>
}

export function useFormValidation() {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState<Record<string, boolean>>({})

  /**
   * Mark field as touched
   */
  const touchField = useCallback((field: string) => {
    setTouched((prev) => ({ ...prev, [field]: true }))
  }, [])

  /**
   * Set error for a field
   */
  const setError = useCallback((field: string, message: string | null) => {
    setErrors((prev) => {
      if (message === null) {
        const { [field]: _, ...rest } = prev
        return rest
      }
      return { ...prev, [field]: message }
    })
  }, [])

  /**
   * Clear all errors
   */
  const clearErrors = useCallback(() => {
    setErrors({})
    setTouched({})
  }, [])

  /**
   * Clear error for a specific field
   */
  const clearError = useCallback((field: string) => {
    setError(field, null)
  }, [setError])

  /**
   * Format ticket input and validate
   */
  const validateTicket = useCallback(
    (value: string, type: TicketType, fieldName: string = 'ticket'): string => {
      const formatted = formatTicketInput(value, type)
      const error = validateTicketFormat(formatted, type)
      
      if (error) {
        setError(fieldName, error.message)
      } else {
        clearError(fieldName)
      }
      
      return formatted
    },
    [setError, clearError]
  )

  /**
   * Validate date range
   */
  const validateDates = useCallback(
    (startDate: string | null, endDate: string | null, endDateField: string = 'endDate') => {
      const error = validateDateRange(startDate, endDate)
      
      if (error) {
        setError(endDateField, error.message)
      } else {
        clearError(endDateField)
      }
      
      return error === null
    },
    [setError, clearError]
  )

  /**
   * Validate required field
   */
  const validateRequiredField = useCallback(
    (value: string | null | undefined, fieldName: string, displayName?: string) => {
      const error = validateRequired(value, displayName || fieldName)
      
      if (error) {
        setError(fieldName, error.message)
      } else {
        clearError(fieldName)
      }
      
      return error === null
    },
    [setError, clearError]
  )

  /**
   * Check if form has errors
   */
  const hasErrors = useCallback(() => {
    return Object.keys(errors).length > 0
  }, [errors])

  /**
   * Get error for a field
   */
  const getError = useCallback(
    (field: string): string | undefined => {
      return errors[field]
    },
    [errors]
  )

  /**
   * Check if field has been touched
   */
  const isTouched = useCallback(
    (field: string): boolean => {
      return touched[field] || false
    },
    [touched]
  )

  /**
   * Check if field should show error (touched and has error)
   */
  const shouldShowError = useCallback(
    (field: string): boolean => {
      return isTouched(field) && !!errors[field]
    },
    [isTouched, errors]
  )

  return {
    errors,
    touched,
    touchField,
    setError,
    clearError,
    clearErrors,
    validateTicket,
    validateDates,
    validateRequiredField,
    hasErrors,
    getError,
    isTouched,
    shouldShowError,
  }
}

















