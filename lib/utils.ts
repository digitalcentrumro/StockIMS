import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Fetch CSRF token from the API
 * This should be called before making POST/PUT/DELETE requests
 */
async function fetchCsrfToken(): Promise<string | null> {
  try {
    const res = await fetch('/api/csrf-token', {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
      },
    })
    if (res.ok) {
      const data = await res.json()
      return data.token || null
    }
    return null
  } catch (error) {
    console.error('Failed to fetch CSRF token:', error)
    return null
  }
}

/**
 * Fetch wrapper that automatically includes CSRF token for state-changing requests
 * Use this instead of native fetch for POST/PUT/DELETE/PATCH requests
 */
export async function fetchWithCsrf(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const method = options.method?.toUpperCase()
  const needsCsrf = method && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)
  
  // For state-changing requests, fetch and include CSRF token
  if (needsCsrf) {
    const csrfToken = await fetchCsrfToken()
    if (!csrfToken) {
      throw new Error('Failed to get security token. Please try again.')
    }
    
    // Merge headers, ensuring CSRF token is included
    const headers = new Headers(options.headers)
    headers.set('X-CSRF-Token', csrfToken)
    
    return fetch(url, {
      ...options,
      headers,
    })
  }
  
  // For GET requests, use regular fetch
  return fetch(url, options)
}
