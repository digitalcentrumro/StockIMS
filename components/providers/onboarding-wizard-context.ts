'use client'

import { createContext, useContext } from 'react'

export interface OnboardingWizardContextType {
  openOnboardingWizard: () => void
  onboardingWizardOpen: boolean
  setOnboardingWizardOpen: (open: boolean) => void
  onOnboardingSuccess?: () => void
  setOnOnboardingSuccess?: (callback: (() => void) | undefined) => void
}

export const OnboardingWizardContext = createContext<OnboardingWizardContextType | undefined>(undefined)

export function useOnboardingWizard() {
  const context = useContext(OnboardingWizardContext)
  if (context === undefined) {
    throw new Error('useOnboardingWizard must be used within OnboardingWizardProvider')
  }
  return context
}
