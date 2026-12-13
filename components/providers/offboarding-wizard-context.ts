'use client'

import { createContext, useContext } from 'react'

export interface OffboardingWizardContextType {
  openOffboardingWizard: (employeeId?: string) => void
  offboardingWizardOpen: boolean
  setOffboardingWizardOpen: (open: boolean) => void
  onOffboardingSuccess?: () => void
  setOnOffboardingSuccess?: (callback: (() => void) | undefined) => void
}

export const OffboardingWizardContext = createContext<OffboardingWizardContextType | undefined>(undefined)

export function useOffboardingWizard() {
  const context = useContext(OffboardingWizardContext)
  if (context === undefined) {
    throw new Error('useOffboardingWizard must be used within OffboardingWizardProvider')
  }
  return context
}
