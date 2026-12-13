'use client'

import { useQuery } from '@tanstack/react-query'
import { DEFAULT_COST_SETTINGS, type CostSettings } from '@/lib/cost-settings'

export function useCostSettings() {
  const query = useQuery<CostSettings>({
    queryKey: ['cost-settings'],
    queryFn: async () => {
      const response = await fetch('/api/settings/costs')
      if (!response.ok) return { ...DEFAULT_COST_SETTINGS }
      return response.json()
    },
    staleTime: 60_000,
  })
  return query.data || { ...DEFAULT_COST_SETTINGS }
}
