'use client'

import { useQuery } from '@tanstack/react-query'

interface EquipmentSuggestion {
  equipmentType: string
  specs?: string
  count?: number
  category?: string
  usedBy?: number
}

interface LicenseSuggestion {
  licenseName: string
}

interface SmartSuggestions {
  equipment: EquipmentSuggestion[]
  licenses: LicenseSuggestion[]
}

const EMPTY_SUGGESTIONS: SmartSuggestions = { equipment: [], licenses: [] }

export function useSmartSuggestions(jobTitle: string | undefined): { suggestions: SmartSuggestions; loading: boolean } {
  const normalizedJobTitle = jobTitle?.trim() ?? ''
  const { data: suggestions = EMPTY_SUGGESTIONS, isLoading } = useQuery<SmartSuggestions>({
    queryKey: ['smart-suggestions', normalizedJobTitle],
    enabled: Boolean(normalizedJobTitle),
    queryFn: async () => {
      try {
        const res = await fetch(`/api/suggestions/equipment?jobTitle=${encodeURIComponent(normalizedJobTitle)}`)
        if (!res.ok) {
          throw new Error('Failed to fetch suggestions')
        }

        const data = await res.json()
        return {
          equipment: data.equipment || [],
          licenses: data.licenses || [],
        }
      } catch (error) {
        console.error('Failed to fetch smart suggestions:', error)
        return EMPTY_SUGGESTIONS
      }
    },
  })

  return { suggestions: normalizedJobTitle ? suggestions : EMPTY_SUGGESTIONS, loading: isLoading }
}
