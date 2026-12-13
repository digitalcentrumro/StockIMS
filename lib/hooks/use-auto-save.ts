'use client'

import { useEffect, useRef } from 'react'

const STORAGE_PREFIX = 'StockIMS_draft_'

export function useAutoSave<T extends Record<string, any>>(
  formKey: string,
  formData: T,
  enabled: boolean = true
) {
  const timeoutRef = useRef<NodeJS.Timeout | null>(null)
  const isSubmittingRef = useRef(false)

  // Save draft when form data changes
  useEffect(() => {
    if (!enabled || isSubmittingRef.current) return

    // Debounce saves
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }

    timeoutRef.current = setTimeout(() => {
      try {
        const storageKey = `${STORAGE_PREFIX}${formKey}`
        localStorage.setItem(storageKey, JSON.stringify(formData))
      } catch (error) {
        console.error('Failed to save draft:', error)
      }
    }, 500) // Save after 500ms of no changes

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [formData, formKey, enabled])

  // Restore draft
  const restoreDraft = (): T | null => {
    try {
      const storageKey = `${STORAGE_PREFIX}${formKey}`
      const saved = localStorage.getItem(storageKey)
      if (saved) {
        return JSON.parse(saved) as T
      }
    } catch (error) {
      console.error('Failed to restore draft:', error)
    }
    return null
  }

  // Clear draft
  const clearDraft = () => {
    try {
      const storageKey = `${STORAGE_PREFIX}${formKey}`
      localStorage.removeItem(storageKey)
    } catch (error) {
      console.error('Failed to clear draft:', error)
    }
  }

  // Mark as submitting (prevents auto-save during submit)
  const markSubmitting = () => {
    isSubmittingRef.current = true
  }

  // Mark as submitted (clears draft)
  const markSubmitted = () => {
    isSubmittingRef.current = false
    clearDraft()
  }

  return {
    restoreDraft,
    clearDraft,
    markSubmitting,
    markSubmitted,
  }
}


















