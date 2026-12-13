'use client'

import { useSession } from 'next-auth/react'
import { useMemo } from 'react'

const STORAGE_KEYS = {
  LAST_USED_OFFICE: 'StockIMS_last_used_office',
  RECENT_EQUIPMENT_TYPES: 'StockIMS_recent_equipment_types',
} as const

const setLastUsedOffice = (officeId: string) => {
  if (typeof window !== 'undefined' && officeId) {
    localStorage.setItem(STORAGE_KEYS.LAST_USED_OFFICE, officeId)
  }
}

const getTodayDate = (): string => {
  const today = new Date()
  const year = today.getFullYear()
  const month = String(today.getMonth() + 1).padStart(2, '0')
  const day = String(today.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const getRecentEquipmentTypes = (): string[] => {
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.RECENT_EQUIPMENT_TYPES)
      if (stored) {
        return JSON.parse(stored)
      }
    } catch (e) {
      console.error('Failed to parse recent equipment types:', e)
    }
  }
  return []
}

const trackEquipmentType = (equipmentTypeId: string) => {
  if (typeof window !== 'undefined' && equipmentTypeId) {
    const recent = getRecentEquipmentTypes()
    const filtered = recent.filter(id => id !== equipmentTypeId)
    const updated = [equipmentTypeId, ...filtered].slice(0, 10)
    localStorage.setItem(STORAGE_KEYS.RECENT_EQUIPMENT_TYPES, JSON.stringify(updated))
  }
}

const sortEquipmentTypesByRecent = <T extends { id: string }>(types: T[]): T[] => {
  const recent = getRecentEquipmentTypes()
  const recentSet = new Set(recent)

  const recentTypes = types.filter(t => recentSet.has(t.id))
  const otherTypes = types.filter(t => !recentSet.has(t.id))

  recentTypes.sort((a, b) => {
    const indexA = recent.indexOf(a.id)
    const indexB = recent.indexOf(b.id)
    return indexA - indexB
  })

  return [...recentTypes, ...otherTypes]
}

export function useSmartDefaults() {
  const { data: session } = useSession()

  // Get user's assigned offices from session
  const userOffices = useMemo(() => {
    return (session?.user as any)?.offices || []
  }, [session])

  // Get default office: user's first assigned office, or last used office, or empty
  const getDefaultOffice = (): string => {
    // First try: user's first assigned office
    if (userOffices.length > 0) {
      return userOffices[0]
    }

    // Second try: last used office from localStorage
    if (typeof window !== 'undefined') {
      const lastUsed = localStorage.getItem(STORAGE_KEYS.LAST_USED_OFFICE)
      if (lastUsed) {
        return lastUsed
      }
    }

    return ''
  }

  return {
    getDefaultOffice,
    setLastUsedOffice,
    getTodayDate,
    trackEquipmentType,
    getRecentEquipmentTypes,
    sortEquipmentTypesByRecent,
    userOffices,
  }
}
















