/**
 * Simple in-memory cache for API responses and query results
 * For production, consider using Redis for distributed caching
 */

interface CacheEntry<T> {
  data: T
  expiresAt: number
}

class SimpleCache {
  private cache: Map<string, CacheEntry<any>> = new Map()
  private readonly defaultTTL: number = 5 * 60 * 1000 // 5 minutes default

  /**
   * Get cached data
   */
  get<T>(key: string): T | null {
    const entry = this.cache.get(key)
    
    if (!entry) {
      return null
    }
    
    // Check if expired
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key)
      return null
    }
    
    return entry.data as T
  }

  /**
   * Set cached data
   */
  set<T>(key: string, data: T, ttlMs?: number): void {
    const ttl = ttlMs || this.defaultTTL
    const expiresAt = Date.now() + ttl
    
    this.cache.set(key, {
      data,
      expiresAt,
    })
  }

  /**
   * Delete cached data
   */
  delete(key: string): void {
    this.cache.delete(key)
  }

  /**
   * Clear all cache
   */
  clear(): void {
    this.cache.clear()
  }

  /**
   * Clear expired entries
   */
  cleanup(): void {
    const now = Date.now()
    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) {
        this.cache.delete(key)
      }
    }
  }

  /**
   * Get cache size
   */
  size(): number {
    return this.cache.size
  }
}

// Singleton instance
const cache = new SimpleCache()

// Cleanup expired entries every 10 minutes
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    cache.cleanup()
  }, 10 * 60 * 1000)
}

/**
 * Cache key generators
 */
export const cacheKeys = {
  offices: () => 'offices:all',
  equipmentTypes: () => 'equipment-types:all',
  roles: () => 'roles:all',
  licenseCategories: () => 'license-categories:all',
  networkingTypes: () => 'networking-types:all',
  dashboardStats: (userId?: string) => `dashboard:stats:${userId || 'all'}`,
  userPermissions: (userId: string) => `user:permissions:${userId}`,
}

/**
 * Cache wrapper for async functions
 */
export async function cached<T>(
  key: string,
  fn: () => Promise<T>,
  ttlMs?: number
): Promise<T> {
  // Try to get from cache
  const cached = cache.get<T>(key)
  if (cached !== null) {
    return cached
  }
  
  // Execute function and cache result
  const result = await fn()
  cache.set(key, result, ttlMs)
  
  return result
}

/**
 * Invalidate cache by key pattern
 */
export function invalidateCache(pattern: string): void {
  // Simple pattern matching - for exact matches only
  // For more complex patterns, consider using a library
  cache.delete(pattern)
}

/**
 * Invalidate all cache
 */
function clearCache(): void {
  cache.clear()
}

