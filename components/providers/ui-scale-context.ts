'use client'

import { createContext, useContext } from 'react'
import type { UiScaleSettings } from './ui-scale-settings'

export interface UiScaleContextValue {
  settings: UiScaleSettings
  updateSettings: (settings: Partial<UiScaleSettings>) => void
  resetSettings: () => void
}

export const UiScaleContext = createContext<UiScaleContextValue | null>(null)

export function useUiScale() {
  const value = useContext(UiScaleContext)
  if (!value) {
    throw new Error('useUiScale must be used inside UiScaleProvider')
  }
  return value
}
