import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef } from 'react'

/**
 * Hook to manage URL parameters with debouncing support for search inputs
 */
export function useUrlParams() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const debounceTimeoutRef = useRef<NodeJS.Timeout>()

  /**
   * Update URL parameters
   * @param updates - Object with parameter keys and values (null to remove)
   * @param debounceMs - Optional debounce delay in milliseconds (for search inputs)
   */
  const updateUrl = useCallback(
    (
      updates: Record<string, string | null | undefined>,
      debounceMsOrOptions?: number | { debounceMs?: number; mode?: 'router' | 'history' }
    ) => {
      const options = typeof debounceMsOrOptions === 'number'
        ? { debounceMs: debounceMsOrOptions, mode: 'router' as const }
        : { debounceMs: debounceMsOrOptions?.debounceMs, mode: debounceMsOrOptions?.mode ?? 'router' }

      const update = () => {
        const currentSearch = typeof window !== 'undefined'
          ? window.location.search
          : searchParams.toString()
        const params = new URLSearchParams(currentSearch)
        
        Object.entries(updates).forEach(([key, value]) => {
          if (value === null || value === undefined || value === '') {
            params.delete(key)
          } else {
            params.set(key, value)
          }
        })

        const query = params.toString()
        const newUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname
        const currentUrl = `${window.location.pathname}${window.location.search}`

        if (newUrl === currentUrl) {
          return
        }

        if (options.mode === 'history') {
          window.history.replaceState(null, '', newUrl)
        } else {
          router.push(newUrl, { scroll: false })
        }
      }

      if (options.debounceMs && options.debounceMs > 0) {
        if (debounceTimeoutRef.current) {
          clearTimeout(debounceTimeoutRef.current)
        }
        debounceTimeoutRef.current = setTimeout(update, options.debounceMs)
      } else {
        update()
      }
    },
    [searchParams, router]
  )

  /**
   * Get a parameter value from URL
   */
  const getParam = useCallback(
    (key: string, defaultValue: string = '') => {
      return searchParams.get(key) || defaultValue
    },
    [searchParams]
  )

  /**
   * Get multiple parameters as an object
   */
  const getParams = useCallback(
    (keys: string[]) => {
      const params: Record<string, string> = {}
      keys.forEach((key) => {
        const value = searchParams.get(key)
        if (value) params[key] = value
      })
      return params
    },
    [searchParams]
  )

  /**
   * Parse comma-separated array parameter
   */
  const getArrayParam = useCallback(
    (key: string): string[] => {
      const value = searchParams.get(key)
      if (!value) return []
      return value.split(',').filter(Boolean)
    },
    [searchParams]
  )

  /**
   * Set array parameter as comma-separated values
   */
  const setArrayParam = useCallback(
    (key: string, values: string[], debounceMs?: number) => {
      if (values.length === 0) {
        updateUrl({ [key]: null }, debounceMs)
      } else {
        updateUrl({ [key]: values.join(',') }, debounceMs)
      }
    },
    [updateUrl]
  )

  // Cleanup debounce timeout on unmount
  // react-doctor-disable-next-line react-doctor/exhaustive-deps -- debounceTimeoutRef is stable; cleanup only needs to run on unmount.
  useEffect(() => {
    return () => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current)
      }
    }
  }, []) // eslint-disable-line react-doctor/exhaustive-deps

  return {
    updateUrl,
    getParam,
    getParams,
    getArrayParam,
    setArrayParam,
    searchParams,
  }
}

/**
 * Helper to sync component state to URL
 * Removes default values from URL to keep it clean
 */
function syncStateToUrl<T extends Record<string, any>>(
  state: T,
  urlParams: ReturnType<typeof useUrlParams>,
  defaults: Partial<T>,
  debounceMs?: number
) {
  const updates: Record<string, string | null> = {}

  Object.entries(state).forEach(([key, value]) => {
    const defaultValue = defaults[key]
    
    // Skip if value is default or empty
    if (value === defaultValue || value === '' || value === null || value === undefined) {
      // Only remove if it exists in URL
      if (urlParams.searchParams.get(key)) {
        updates[key] = null
      }
    } else {
      // Convert arrays to comma-separated strings
      if (Array.isArray(value)) {
        updates[key] = value.length > 0 ? value.join(',') : null
      } else {
        updates[key] = String(value)
      }
    }
  })

  if (Object.keys(updates).length > 0) {
    urlParams.updateUrl(updates, debounceMs)
  }
}
