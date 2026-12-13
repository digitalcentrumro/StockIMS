'use client'

import { useCallback, useMemo, useState, ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { OffboardingWizard } from '@/components/offboarding/offboarding-wizard'
import { OffboardingWizardContext } from './offboarding-wizard-context'

export function OffboardingWizardProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [offboardingWizardOpen, setOffboardingWizardOpen] = useState(false)
  const [initialEmployeeId, setInitialEmployeeId] = useState<string | null>(null)
  const [onOffboardingSuccess, setOnOffboardingSuccess] = useState<(() => void) | undefined>(undefined)

  const openOffboardingWizard = useCallback((employeeId?: string) => {
    setInitialEmployeeId(employeeId || null)
    setOffboardingWizardOpen(true)
  }, [])

  const handleOffboardingSuccess = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['employees'] })
    void queryClient.invalidateQueries({ queryKey: ['employees', 'selected'] })
    void queryClient.invalidateQueries({ queryKey: ['employees', 'track'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('employeesChanged'))
    }
    onOffboardingSuccess?.()
  }, [onOffboardingSuccess, queryClient])

  const value = useMemo(() => ({
    openOffboardingWizard,
    offboardingWizardOpen,
    setOffboardingWizardOpen,
    onOffboardingSuccess,
    setOnOffboardingSuccess,
  }), [openOffboardingWizard, offboardingWizardOpen, onOffboardingSuccess])

  return (
    <OffboardingWizardContext.Provider value={value}>
      {children}
      <OffboardingWizard
        open={offboardingWizardOpen}
        onOpenChange={setOffboardingWizardOpen}
        onSuccess={handleOffboardingSuccess}
        initialEmployeeId={initialEmployeeId}
      />
    </OffboardingWizardContext.Provider>
  )
}
