'use client'

import { useCallback, useMemo, useState, ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { OnboardingWizard } from '@/components/onboarding/onboarding-wizard'
import { OnboardingWizardContext } from './onboarding-wizard-context'

export function OnboardingWizardProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [onboardingWizardOpen, setOnboardingWizardOpen] = useState(false)
  const [onOnboardingSuccess, setOnOnboardingSuccess] = useState<(() => void) | undefined>(undefined)

  const openOnboardingWizard = useCallback(() => {
    setOnboardingWizardOpen(true)
  }, [])

  const handleOnboardingSuccess = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['employees'] })
    void queryClient.invalidateQueries({ queryKey: ['employees', 'track'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('employeesChanged'))
    }
    onOnboardingSuccess?.()
  }, [onOnboardingSuccess, queryClient])

  const value = useMemo(() => ({
    openOnboardingWizard,
    onboardingWizardOpen,
    setOnboardingWizardOpen,
    onOnboardingSuccess,
    setOnOnboardingSuccess,
  }), [openOnboardingWizard, onboardingWizardOpen, onOnboardingSuccess])

  return (
    <OnboardingWizardContext.Provider value={value}>
      {children}
      <OnboardingWizard
        open={onboardingWizardOpen}
        onOpenChange={setOnboardingWizardOpen}
        onSuccess={handleOnboardingSuccess}
      />
    </OnboardingWizardContext.Provider>
  )
}
















