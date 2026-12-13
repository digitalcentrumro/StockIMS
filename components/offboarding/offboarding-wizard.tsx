'use client'

import { useState, useEffect, useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { DetailSidePanel, DetailSidePanelSections } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { CaretLeft, CaretRight, Check, Key, MagnifyingGlass, Package, SpinnerGap, User } from '@phosphor-icons/react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useToast } from '@/components/providers/toast-context'
import { useFormValidation } from '@/lib/hooks/use-form-validation'
import { useWorkflowFieldSettings } from '@/lib/hooks/use-workflow-field-settings'
import { formatTicketInput, validateTicketFormat } from '@/lib/utils/validation'
import { WizardStepIndicator } from '@/components/workflow/wizard-step-indicator'
import { WorkflowCompletionDialog } from '@/components/workflow/workflow-completion-dialog'

const ChevronLeft = CaretLeft
const ChevronRight = CaretRight
const Loader2 = SpinnerGap
const Search = MagnifyingGlass

interface OffboardingWizardProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess?: () => void
  initialEmployeeId?: string | null
}

interface Employee {
  id: string
  name: string
  jobTitle?: string
  office: { id: string; name: string }
  startDate: string
  endDate?: string | null
}

interface Equipment {
  id: string
  assetKind?: 'equipment' | 'accessory'
  serialNumber: string | null
  equipmentType: { id: string; name: string; category: string }
  office: { id: string; name: string }
  status: string
}

interface License {
  id: string
  name: string
  category: { id: string; name: string }
}

interface Office {
  id: string
  name: string
}

interface Step1Data {
  employeeSearch: string
}

interface Step2Data {
  equipmentActions: Array<{
    equipmentId: string
    assetKind?: 'equipment' | 'accessory'
    action: 'transfer' | 'recover'
    toEmployeeId?: string
    toOfficeId?: string
  }>
  offboardingTicket: string
}

interface Step3Data {
  selectedLicenses: Array<{ licenseId: string }>
}

interface OffboardingTicketFieldProps {
  value: string
  label: string
  required: boolean
  helperText?: string
  error?: string
  onChange: (value: string) => void
  onBlur: () => void
}

function OffboardingTicketField({
  value,
  label,
  required,
  helperText,
  error,
  onChange,
  onBlur,
}: OffboardingTicketFieldProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor="offboardingTicket">
        {label} (REQ-XXXX) {required ? '*' : '(Optional)'}
      </Label>
      <Input
        id="offboardingTicket"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        placeholder="REQ-1234"
      />
      {error && <p className="text-destructive text-xs">{error}</p>}
      {helperText && <p className="text-xs text-muted-foreground">{helperText}</p>}
    </div>
  )
}

function useOffboardingWizard({ open, onOpenChange, onSuccess, initialEmployeeId}: OffboardingWizardProps) {
  const toast = useToast()
  const { validateTicket, validateRequiredField, errors, clearErrors } = useFormValidation()
  const [currentStep, setCurrentStep] = useState(1)
  const [submitting, setSubmitting] = useState(false)
  const [completion, setCompletion] = useState<{
    employeeId: string
    employeeName: string
    documentId?: string | null
    documentFileName?: string | null
    documentError?: string | null
  } | null>(null)
  const [loadingEquipment, setLoadingEquipment] = useState(false)
  const [loadingLicenses, setLoadingLicenses] = useState(false)

  const [step1Data, setStep1Data] = useState<Step1Data>({
    employeeSearch: '',
  })
  const [endDate, setEndDate] = useState('')

  const [step2Data, setStep2Data] = useState<Step2Data>({
    equipmentActions: [],
    offboardingTicket: '',
  })

  const [step3Data, setStep3Data] = useState<Step3Data>({
    selectedLicenses: [],
  })

  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null)
  const selectedEmployeeId = selectedEmployee?.id || ''
  const [equipment, setEquipment] = useState<Equipment[]>([])
  const [licenses, setLicenses] = useState<License[]>([])
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState('')
  const [debouncedEmployeeSearchQuery, setDebouncedEmployeeSearchQuery] = useState('')
  const [transferEmployeeSearches, setTransferEmployeeSearches] = useState<Record<string, string>>({})
  const [transferEmployeeResults, setTransferEmployeeResults] = useState<Record<string, any[]>>({})
  const [showTransferDropdowns, setShowTransferDropdowns] = useState<Record<string, boolean>>({})
  const workflowSettings = useWorkflowFieldSettings('quick_offboarding', open)
  const isFieldEnabled = workflowSettings.isEnabled
  const isFieldRequired = workflowSettings.isRequired
  const equipmentActionsEnabled = isFieldEnabled('equipment_actions')
  const offboardingTicketEnabled = isFieldEnabled('offboarding_ticket')
  const licenseUnassignmentEnabled = isFieldEnabled('license_unassignment')
  const actionStepEnabled = equipmentActionsEnabled || offboardingTicketEnabled
  const actionStepLabel = equipmentActionsEnabled
    ? workflowSettings.label('equipment_actions', 'Equipment Actions')
    : workflowSettings.label('offboarding_ticket', 'Offboarding Ticket')
  const visibleSteps = useMemo(() => {
    return [
      1,
      ...(actionStepEnabled ? [2] : []),
      ...(licenseUnassignmentEnabled ? [3] : []),
      4,
    ]
  }, [actionStepEnabled, equipmentActionsEnabled, offboardingTicketEnabled, licenseUnassignmentEnabled])
  const currentVisibleStep = visibleSteps.includes(currentStep)
    ? currentStep
    : visibleSteps.find((step) => step > currentStep) ?? visibleSteps[visibleSteps.length - 1] ?? 1
  const currentStepIndex = Math.max(visibleSteps.indexOf(currentVisibleStep), 0)
  const currentStepNumber = currentStepIndex + 1
  const totalVisibleSteps = visibleSteps.length
  const isLastVisibleStep = currentVisibleStep === visibleSteps[visibleSteps.length - 1]
  const progressStepLabels = visibleSteps.map((step) => (
    step === 1 ? 'Employee' :
    step === 2 ? actionStepLabel :
    step === 3 ? workflowSettings.label('license_unassignment', 'Licenses') :
    'Review'
  ))
  const getStepTitle = (step: number) => (
    step === 1 ? 'Select Employee' :
    step === 2 ? actionStepLabel :
    step === 3 ? workflowSettings.label('license_unassignment', 'License Unassignment') :
    'Review & Complete'
  )
  const goToNextStep = () => {
    const nextIndex = Math.min(currentStepIndex + 1, visibleSteps.length - 1)
    setCurrentStep(visibleSteps[nextIndex])
  }
  const goToPreviousStep = () => {
    const nextIndex = Math.max(currentStepIndex - 1, 0)
    setCurrentStep(visibleSteps[nextIndex])
  }

  useEffect(() => {
    if (employeeSearchQuery.length < 2) {
      setDebouncedEmployeeSearchQuery('')
      return
    }

    const timeoutId = setTimeout(() => {
      setDebouncedEmployeeSearchQuery(employeeSearchQuery)
    }, 300)

    return () => clearTimeout(timeoutId)
  }, [employeeSearchQuery])

  const { data: employeeSearchResults = [] } = useQuery<Employee[]>({
    queryKey: ['offboarding-employee-search', debouncedEmployeeSearchQuery],
    enabled: debouncedEmployeeSearchQuery.length >= 2 && !selectedEmployee,
    queryFn: async () => {
      const res = await fetch(`/api/search/employees?q=${encodeURIComponent(debouncedEmployeeSearchQuery)}`)
      if (!res.ok) return []
      const data = await res.json()
      return (data.results || []).map((result: any) => ({
        id: result.id,
        name: result.name,
        jobTitle: result.jobTitle || '',
        office: { id: '', name: result.office },
        startDate: '',
        endDate: null,
      }))
    },
  })

  const { data: offices = [] } = useQuery<Office[]>({
    queryKey: ['offboarding-offices'],
    enabled: open,
    queryFn: async () => {
      const res = await fetch('/api/offices')
      if (!res.ok) {
        throw new Error('Failed to fetch offices')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
  })

  const transferEmployeeLookupIds = useMemo(() => {
    const employeeIds = new Set<string>()
    for (const action of step2Data.equipmentActions) {
      if (action.action === 'transfer' && action.toEmployeeId) {
        employeeIds.add(action.toEmployeeId)
      }
    }
    return Array.from(employeeIds)
  }, [step2Data.equipmentActions])

  const transferEmployeeLookupQueries = useQueries({
    queries: transferEmployeeLookupIds.map((employeeId) => ({
      queryKey: ['employee-summary', employeeId],
      enabled: currentVisibleStep === 2,
      queryFn: async () => {
        const res = await fetch(`/api/employees/${employeeId}`)
        if (!res.ok) return null
        return res.json() as Promise<{ id: string; name?: string | null }>
      },
    })),
  })

  const transferEmployeeNameById = useMemo(() => {
    const names = new Map<string, string>()
    transferEmployeeLookupQueries.forEach((query, index) => {
      const employeeId = transferEmployeeLookupIds[index]
      if (employeeId && query.data?.name) {
        names.set(employeeId, query.data.name)
      }
    })
    return names
  }, [transferEmployeeLookupIds, transferEmployeeLookupQueries])

  const loadEmployeeData = async (employee: Employee) => {
    setLoadingEquipment(true)
    setLoadingLicenses(true)

    try {
      const employeeId = employee.id

      // Load employee details
      const empRes = await fetch(`/api/employees/${employeeId}`)
      if (empRes.ok) {
        const empData = await empRes.json()
        setSelectedEmployee(empData)
      }

      // Load equipment
      const eqRes = await fetch(`/api/equipment?assignedTo=${encodeURIComponent(employeeId)}&status=ASSIGNED&limit=500`)
      if (eqRes.ok) {
        const eqData = await eqRes.json()
        const equipmentList = Array.isArray(eqData) ? eqData : (eqData.equipment || [])
        // Filter to only assigned equipment for this employee
        const assignedEquipment = equipmentList.filter((eq: any) =>
          eq.assignments?.some((a: any) => a.employeeId === employeeId && !a.endDate)
        )
        const accessoryResponse = await fetch(`/api/accessories?paged=true&view=units&assignedTo=${encodeURIComponent(employeeId)}&pageSize=100`)
        const accessoryPayload = accessoryResponse.ok ? await accessoryResponse.json() : { accessories: [] }
        const assignedAccessories: Equipment[] = (accessoryPayload.items || []).map((item: any) => ({ id: item.id, assetKind: 'accessory', serialNumber: item.serialNumber || null, equipmentType: { id: item.categoryId || item.id, name: item.name, category: item.accessoryCategory?.name || item.category || 'Accessory' }, office: item.office, status: item.status }))
        const assignedAssets = [...assignedEquipment.map((item: Equipment) => ({ ...item, assetKind: 'equipment' as const })), ...assignedAccessories]
        setEquipment(assignedAssets)
        // Auto-select all equipment with default action (recover)
        setStep2Data(prev => ({
          ...prev,
          equipmentActions: assignedAssets.map((eq: Equipment) => ({
            equipmentId: eq.id,
            assetKind: eq.assetKind,
            action: 'recover' as const,
          })),
        }))
      }

      // Load licenses
      const licRes = await fetch(`/api/license-assignments?employeeId=${employeeId}`)
      if (licRes.ok) {
        const licData = await licRes.json()
        const assignedLicenses = licData.map((a: any) => ({
          id: a.license.id,
          name: a.license.name,
          category: a.license.category,
        }))
        setLicenses(assignedLicenses)
        // Auto-select all licenses
        setStep3Data({
          selectedLicenses: assignedLicenses.map((lic: License) => ({ licenseId: lic.id })),
        })
      }
    } catch (error) {
      console.error('Failed to load employee data:', error)
      toast.showError('Failed to load employee data.')
    } finally {
      setLoadingEquipment(false)
      setLoadingLicenses(false)
    }
  }

  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect -- Opening the shared wizard with a preselected employee is an imperative UI transition; cancellation prevents stale results from changing the form.
  useEffect(() => {
    if (!open || !initialEmployeeId || selectedEmployee?.id === initialEmployeeId) return
    let cancelled = false
    void fetch(`/api/employees/${initialEmployeeId}`)
      .then((response) => response.ok ? response.json() : null)
      .then((employee: Employee | null) => {
        if (cancelled || !employee) return
        setStep1Data({ employeeSearch: employee.name })
        setEndDate('')
        setEmployeeSearchQuery(employee.name)
        return loadEmployeeData(employee)
      })
    return () => { cancelled = true }
  }, [initialEmployeeId, open, selectedEmployee?.id]) // eslint-disable-line react-doctor/exhaustive-deps

  const handleNext = () => {
    clearErrors()
    let isValid = true

    if (currentVisibleStep === 1) {
      if (!validateRequiredField(selectedEmployeeId, 'employeeId', workflowSettings.label('employee', 'Employee'))) {
        isValid = false
      }
      if (!validateRequiredField(endDate, 'endDate', workflowSettings.label('end_date', 'End Date'))) {
        isValid = false
      }
    } else if (currentVisibleStep === 2) {
      // Ticket is only required if there's equipment or licenses to track
      // If no equipment and no licenses, ticket is optional
      const hasEquipment = equipmentActionsEnabled && equipment.length > 0
      const hasLicenses = licenseUnassignmentEnabled && licenses.length > 0
      const ticketRequired = offboardingTicketEnabled && isFieldRequired('offboarding_ticket') && (hasEquipment || hasLicenses)
      
      if (ticketRequired) {
        // Validate required field - use 'offboardingTicket' as field name to match error key
        if (!validateRequiredField(step2Data.offboardingTicket, 'offboardingTicket', workflowSettings.label('offboarding_ticket', 'Offboarding Ticket'))) {
        isValid = false
      }
      }
      
      // Validate ticket format if provided - check directly and also set error in state
      if (offboardingTicketEnabled && step2Data.offboardingTicket) {
        const validationError = validateTicketFormat(step2Data.offboardingTicket, 'offboarding')
        if (validationError) {
          // Set error in state for display
          validateTicket(step2Data.offboardingTicket, 'offboarding', 'offboardingTicket')
          isValid = false
        } else {
          // Clear any existing error
          validateTicket(step2Data.offboardingTicket, 'offboarding', 'offboardingTicket')
        }
      }
    }

    if (isValid) {
      goToNextStep()
    } else {
      toast.showWarning('Please correct the errors before continuing.')
    }
  }

  const handleBack = () => {
    goToPreviousStep()
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    try {
      // Update employee end date
      if (selectedEmployeeId && endDate) {
        await fetch(`/api/employees/${selectedEmployeeId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endDate,
            ...(offboardingTicketEnabled ? { offboardingTicket: step2Data.offboardingTicket || null } : {}),
          }),
        })
      }

      // Process equipment actions
      const recoverActions = equipmentActionsEnabled ? step2Data.equipmentActions.filter(a => a.action === 'recover') : []
      const transferActions = equipmentActionsEnabled ? step2Data.equipmentActions.filter(a => a.action === 'transfer') : []

      // Recover equipment
      if (recoverActions.length > 0) {
        const recoverPromises = recoverActions.map(action => action.assetKind === 'accessory'
          ? fetch(`/api/accessories/${action.equipmentId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'recover',
              requestTicket: offboardingTicketEnabled ? step2Data.offboardingTicket || null : null,
              notes: 'Recovered during offboarding',
            }),
          })
          : fetch('/api/equipment/recover', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              employeeId: selectedEmployeeId,
              equipmentIds: [action.equipmentId],
              recoveryType: 'office',
              officeId: action.toOfficeId || selectedEmployee?.office.id,
              offboardingTicket: offboardingTicketEnabled ? step2Data.offboardingTicket || null : null,
              notes: 'Recovered during offboarding',
            }),
          })
        )
        await Promise.all(recoverPromises)
      }

      // Transfer equipment
      if (transferActions.length > 0) {
        const transferPromises = transferActions.map(action => action.assetKind === 'accessory'
          ? fetch(`/api/accessories/${action.equipmentId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'transfer', employeeId: action.toEmployeeId!, notes: step2Data.offboardingTicket || null }) })
          : fetch('/api/transfers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              equipmentId: action.equipmentId,
              fromEmployeeId: selectedEmployeeId,
              toEmployeeId: action.toEmployeeId!,
              relatedJiraTicket: offboardingTicketEnabled ? step2Data.offboardingTicket || null : null,
            }),
          })
        )
        await Promise.all(transferPromises)
      }

      // Unassign licenses
      if (licenseUnassignmentEnabled && step3Data.selectedLicenses.length > 0) {
        const unassignPromises = step3Data.selectedLicenses.map(lic => {
          const params = new URLSearchParams({
            licenseId: lic.licenseId,
            employeeId: selectedEmployeeId,
            notes: 'Recovered during offboarding',
          })
          if (offboardingTicketEnabled && step2Data.offboardingTicket) {
            params.set('requestTicket', step2Data.offboardingTicket)
          }
          return fetch(`/api/license-assignments?${params.toString()}`, {
            method: 'DELETE',
          })
        })
        await Promise.all(unassignPromises)
      }

      let documentId: string | null = null
      let documentFileName: string | null = null
      let documentError: string | null = null
      try {
        const documentAssets = equipment.reduce<{ equipmentIds: string[]; accessoryIds: string[] }>((assets, item) => {
          assets[item.assetKind === 'accessory' ? 'accessoryIds' : 'equipmentIds'].push(item.id)
          return assets
        }, { equipmentIds: [], accessoryIds: [] })
        const documentResponse = await fetch(`/api/employees/${selectedEmployeeId}/workflow-document`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: 'OFFBOARDING',
            equipmentIds: documentAssets.equipmentIds,
            accessoryIds: documentAssets.accessoryIds,
            licenseIds: licenses.map((item) => item.id),
          }),
        })
        if (!documentResponse.ok) {
          const errorResult = await documentResponse.json().catch(() => null)
          throw new Error(errorResult?.error || 'Failed to create the offboarding document.')
        }
        const documentResult = await documentResponse.json()
        documentId = documentResult.document?.id || null
        documentFileName = documentResult.document?.fileName || null
      } catch (error) {
        documentError = error instanceof Error ? error.message : 'The offboarding document could not be generated.'
      }

      toast.showSuccess('Employee offboarded successfully!')
      setCompletion({
        employeeId: selectedEmployeeId,
        employeeName: selectedEmployee?.name || 'Employee',
        documentId,
        documentFileName,
        documentError,
      })
      onSuccess?.()
      handleDialogOpenChange(false)
    } catch (error) {
      console.error('Error offboarding employee:', error)
      toast.showError('An unexpected error occurred during offboarding.')
    } finally {
      setSubmitting(false)
    }
  }

  const resetWizard = () => {
    setCurrentStep(1)
    setStep1Data({ employeeSearch: '' })
    setEndDate('')
    setStep2Data({ equipmentActions: [], offboardingTicket: '' })
    setStep3Data({ selectedLicenses: [] })
    setSelectedEmployee(null)
    setEquipment([])
    setLicenses([])
    setEmployeeSearchQuery('')
    setDebouncedEmployeeSearchQuery('')
    setTransferEmployeeSearches({})
    setTransferEmployeeResults({})
    setShowTransferDropdowns({})
    clearErrors()
  }

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetWizard()
    }
    onOpenChange(nextOpen)
  }

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      if (!target.closest('.employee-search-container')) {
        setShowTransferDropdowns({})
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const offboardingTicketRequired = offboardingTicketEnabled
    && isFieldRequired('offboarding_ticket')
    && ((equipmentActionsEnabled && equipment.length > 0) || (licenseUnassignmentEnabled && licenses.length > 0))

  const handleOffboardingTicketChange = (value: string) => {
    const formatted = formatTicketInput(value, 'offboarding')
    setStep2Data({ ...step2Data, offboardingTicket: formatted })
    if (errors.offboardingTicket) {
      const validationError = validateTicketFormat(formatted, 'offboarding')
      if (!validationError) {
        clearErrors()
      }
    }
  }

  const handleOffboardingTicketBlur = () => {
    if (step2Data.offboardingTicket) {
      validateTicket(step2Data.offboardingTicket, 'offboarding', 'offboardingTicket')
    }
  }

  return (
    <>
    <DetailSidePanel
      open={open}
      onOpenChange={handleDialogOpenChange}
      title="Offboard Employee"
      description={`Step ${currentStepNumber} of ${totalVisibleSteps}: ${getStepTitle(currentVisibleStep)}`}
      size="standard"
      contentClassName="px-3 py-3 sm:px-4 sm:py-4"
    >

        <div className="mb-6 rounded-lg border border-border/70 bg-muted/15 px-3 py-4">
          <WizardStepIndicator steps={progressStepLabels} currentIndex={currentStepIndex} />
        </div>

        {/* Step Content */}
        <div className="space-y-4">
          {currentVisibleStep === 1 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="employeeSearch">Search {workflowSettings.label('employee', 'Employee')}</Label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="employeeSearch"
                    type="text"
                    placeholder="Search by name or ticket..."
                    value={employeeSearchQuery}
                    onChange={(e) => {
                      setEmployeeSearchQuery(e.target.value)
                      setStep1Data((previous) => ({ ...previous, employeeSearch: e.target.value }))
                    }}
                    className="pl-9"
                  />
                </div>
                {employeeSearchResults.length > 0 && !selectedEmployee && (
                  <div className="border rounded-lg max-h-64 overflow-y-auto divide-y">
                    {employeeSearchResults.map((emp) => (
                      <button type="button"
                        key={emp.id}
                        onClick={() => {
                          setStep1Data((previous) => ({
                            ...previous,
                            employeeSearch: emp.name,
                          }))
                          setEndDate('')
                          setSelectedEmployee(emp)
                          setEmployeeSearchQuery(emp.name)
                          setDebouncedEmployeeSearchQuery('')
                          void loadEmployeeData(emp)
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-accent transition-colors"
                      >
                        <div className="font-medium text-foreground">{emp.name}</div>
                        <div className="text-sm text-muted-foreground mt-0.5">
                          {emp.jobTitle && <span>{emp.jobTitle}</span>}
                          {emp.jobTitle && emp.office.name && <span className="mx-1">•</span>}
                          {emp.office.name && <span>{emp.office.name}</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {selectedEmployee && (
                <>
                  <div className="flex items-start justify-between gap-4 rounded-lg border bg-muted/20 p-3">
                    <div>
                      <div className="font-medium">{selectedEmployee.name}</div>
                      <div className="text-sm text-muted-foreground">
                        {[selectedEmployee.jobTitle, selectedEmployee.office.name].filter(Boolean).join(' • ')}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedEmployee(null)
                        setStep1Data({ employeeSearch: '' })
                        setEmployeeSearchQuery('')
                        setDebouncedEmployeeSearchQuery('')
                        setEndDate('')
                        setEquipment([])
                        setLicenses([])
                        setStep2Data({ equipmentActions: [], offboardingTicket: '' })
                        setStep3Data({ selectedLicenses: [] })
                        clearErrors()
                      }}
                    >
                      Change employee
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="endDate">{workflowSettings.requiredLabel('end_date', 'End Date')}</Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const today = new Date()
                          const localDate = [
                            today.getFullYear(),
                            String(today.getMonth() + 1).padStart(2, '0'),
                            String(today.getDate()).padStart(2, '0'),
                          ].join('-')
                          setEndDate(localDate)
                          if (errors.endDate) clearErrors()
                        }}
                      >
                        Use today
                      </Button>
                    </div>
                    <Input
                      id="endDate"
                      type="date"
                      value={endDate}
                      onChange={(e) => {
                        setEndDate(e.target.value)
                        if (errors.endDate) {
                          clearErrors()
                        }
                      }}
                      onBlur={() => {
                        if (endDate) {
                          validateRequiredField(endDate, 'endDate', workflowSettings.label('end_date', 'End Date'))
                        }
                      }}
                      required
                    />
                    {errors.endDate && <p className="text-destructive text-xs">{errors.endDate}</p>}
                    {workflowSettings.field('end_date')?.helperText && (
                      <p className="text-xs text-muted-foreground">{workflowSettings.field('end_date')?.helperText}</p>
                    )}
                  </div>
                </>
              )}

              {errors.employeeId && <p className="text-destructive text-xs">{errors.employeeId}</p>}
            </div>
          )}

          {currentVisibleStep === 2 && (
            <div className="space-y-4">
              {!equipmentActionsEnabled ? (
                offboardingTicketEnabled ? (
                  <OffboardingTicketField
                    value={step2Data.offboardingTicket}
                    label={workflowSettings.label('offboarding_ticket', 'Offboarding Ticket')}
                    required={offboardingTicketRequired}
                    helperText={workflowSettings.field('offboarding_ticket')?.helperText}
                    error={errors.offboardingTicket}
                    onChange={handleOffboardingTicketChange}
                    onBlur={handleOffboardingTicketBlur}
                  />
                ) : null
              ) : loadingEquipment ? (
                <div className="text-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-4" />
                  <p className="text-muted-foreground">Loading equipment...</p>
                </div>
              ) : equipment.length === 0 ? (
                <div className="space-y-4">
                <div className="text-center py-8 text-muted-foreground">
                  No equipment assigned to this employee.
                  </div>
                  
                  {offboardingTicketEnabled && (
                    <OffboardingTicketField
                      value={step2Data.offboardingTicket}
                      label={workflowSettings.label('offboarding_ticket', 'Offboarding Ticket')}
                      required={offboardingTicketRequired}
                      helperText={workflowSettings.field('offboarding_ticket')?.helperText}
                      error={errors.offboardingTicket}
                      onChange={handleOffboardingTicketChange}
                      onBlur={handleOffboardingTicketBlur}
                    />
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-3 md:hidden">
                    {equipment.map((eq) => {
                      const action = step2Data.equipmentActions.find(a => a.equipmentId === eq.id) || {
                        equipmentId: eq.id,
                        assetKind: eq.assetKind,
                        action: 'recover' as const,
                        toOfficeId: selectedEmployee?.office.id || '',
                      }

                      return (
                        <div key={eq.id} className="space-y-3 rounded-lg border bg-background p-3">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{eq.equipmentType.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {eq.serialNumber ? `S/N: ${eq.serialNumber}` : 'No serial number'}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <Label className="text-xs text-muted-foreground">Action</Label>
                            <Select
                              value={action.action}
                              onChange={(e) => {
                                const newAction = e.target.value as 'recover' | 'transfer'
                                const newActions = step2Data.equipmentActions.filter(a => a.equipmentId !== eq.id)
                                newActions.push({
                                  equipmentId: eq.id,
                                  assetKind: eq.assetKind,
                                  action: newAction,
                                  ...(newAction === 'recover'
                                    ? { toOfficeId: selectedEmployee?.office.id || '', toEmployeeId: undefined }
                                    : { toEmployeeId: undefined, toOfficeId: undefined }
                                  ),
                                })
                                setStep2Data({ ...step2Data, equipmentActions: newActions })
                              }}
                            >
                              <option value="recover">Recover to Office</option>
                              <option value="transfer">Transfer to Employee</option>
                            </Select>
                          </div>

                          <div className="space-y-2">
                            <Label className="text-xs text-muted-foreground">Destination</Label>
                            {action.action === 'recover' ? (
                              <Select
                                value={action.toOfficeId || selectedEmployee?.office.id || ''}
                                onChange={(e) => {
                                  const newActions = step2Data.equipmentActions.map(a =>
                                    a.equipmentId === eq.id
                                      ? { ...a, toOfficeId: e.target.value, toEmployeeId: undefined }
                                      : a
                                  )
                                  setStep2Data({ ...step2Data, equipmentActions: newActions })
                                }}
                              >
                                <option value={selectedEmployee?.office.id || ''}>
                                  {selectedEmployee?.office.name || 'Employee Office'}
                                </option>
                                {offices.reduce<JSX.Element[]>((options, office) => {
                                  if (office.id === selectedEmployee?.office.id) {
                                    return options
                                  }

                                  options.push(
                                    <option key={office.id} value={office.id}>{office.name}</option>
                                  )
                                  return options
                                }, [])}
                              </Select>
                            ) : (
                              <div className="relative employee-search-container">
                                <Search className="absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 transform text-muted-foreground" />
                                <Input
                                  type="text"
                                  placeholder="Search employee..."
                                  className="pl-9"
                                  value={transferEmployeeSearches[eq.id] || (action.toEmployeeId ? transferEmployeeNameById.get(action.toEmployeeId) || '' : '')}
                                  onChange={async (e) => {
                                    const query = e.target.value
                                    setTransferEmployeeSearches(prev => ({ ...prev, [eq.id]: query }))
                                    setShowTransferDropdowns(prev => ({ ...prev, [eq.id]: true }))

                                    if (query.length >= 2) {
                                      try {
                                        const res = await fetch(`/api/search/employees?q=${encodeURIComponent(query)}`)
                                        if (res.ok) {
                                          const data = await res.json()
                                          setTransferEmployeeResults(prev => ({ ...prev, [eq.id]: data.results || [] }))
                                        }
                                      } catch (error) {
                                        console.error('Search error:', error)
                                      }
                                    } else {
                                      setTransferEmployeeResults(prev => ({ ...prev, [eq.id]: [] }))
                                    }
                                  }}
                                  onFocus={() => {
                                    if (transferEmployeeSearches[eq.id] && transferEmployeeSearches[eq.id].length >= 2) {
                                      setShowTransferDropdowns(prev => ({ ...prev, [eq.id]: true }))
                                    }
                                  }}
                                />
                                {showTransferDropdowns[eq.id] && transferEmployeeResults[eq.id] && transferEmployeeResults[eq.id].length > 0 && (
                                  <div className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border bg-background shadow-lg">
                                    {transferEmployeeResults[eq.id].map((result: any) => (
                                      <button
                                        key={result.id}
                                        type="button"
                                        onClick={() => {
                                          const newActions = step2Data.equipmentActions.map(a =>
                                            a.equipmentId === eq.id
                                              ? { ...a, toEmployeeId: result.id, toOfficeId: undefined }
                                              : a
                                          )
                                          setStep2Data({ ...step2Data, equipmentActions: newActions })
                                          setTransferEmployeeSearches(prev => ({ ...prev, [eq.id]: result.name }))
                                          setShowTransferDropdowns(prev => ({ ...prev, [eq.id]: false }))
                                          setTransferEmployeeResults(prev => ({ ...prev, [eq.id]: [] }))
                                        }}
                                        className="w-full px-3 py-2 text-left transition-colors hover:bg-accent"
                                      >
                                        <div className="truncate text-sm font-medium text-foreground">{result.name}</div>
                                        <div className="truncate text-xs text-muted-foreground">
                                          {[result.jobTitle, result.office].filter(Boolean).join(' / ')}
                                        </div>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  <div className="hidden overflow-hidden rounded-lg border md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Equipment</TableHead>
                          <TableHead className="text-center">Serial Number</TableHead>
                          <TableHead>Action</TableHead>
                          <TableHead>Destination</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {equipment.map((eq) => {
                          const action = step2Data.equipmentActions.find(a => a.equipmentId === eq.id) || {
                            equipmentId: eq.id,
                            assetKind: eq.assetKind,
                            action: 'recover' as const,
                            toOfficeId: selectedEmployee?.office.id || '',
                          }
                          
                          return (
                            <TableRow key={eq.id}>
                              <TableCell className="font-medium">{eq.equipmentType.name}</TableCell>
                              <TableCell className="text-center align-middle text-muted-foreground">
                                {eq.serialNumber || '-'}
                              </TableCell>
                              <TableCell>
                                <Select
                                  value={action.action}
                                  onChange={(e) => {
                                    const newAction = e.target.value as 'recover' | 'transfer'
                                    const newActions = step2Data.equipmentActions.filter(a => a.equipmentId !== eq.id)
                                    newActions.push({
                                      equipmentId: eq.id,
                                      assetKind: eq.assetKind,
                                      action: newAction,
                                      ...(newAction === 'recover' 
                                        ? { toOfficeId: selectedEmployee?.office.id || '', toEmployeeId: undefined }
                                        : { toEmployeeId: undefined, toOfficeId: undefined }
                                      ),
                                    })
                                    setStep2Data({ ...step2Data, equipmentActions: newActions })
                                  }}
                                  className="w-full min-w-[180px]"
                                >
                                  <option value="recover">Recover to Office</option>
                                  <option value="transfer">Transfer to Employee</option>
                                </Select>
                              </TableCell>
                              <TableCell>
                                {action.action === 'recover' ? (
                                  <Select
                                    value={action.toOfficeId || selectedEmployee?.office.id || ''}
                                    onChange={(e) => {
                                      const newActions = step2Data.equipmentActions.map(a =>
                                        a.equipmentId === eq.id
                                          ? { ...a, toOfficeId: e.target.value, toEmployeeId: undefined }
                                          : a
                                      )
                                      setStep2Data({ ...step2Data, equipmentActions: newActions })
                                    }}
                                    className="w-full min-w-[180px]"
                                  >
                                    <option value={selectedEmployee?.office.id || ''}>
                                      {selectedEmployee?.office.name || 'Employee Office'}
                                    </option>
                                    {offices.reduce<JSX.Element[]>((options, office) => {
                                      if (office.id === selectedEmployee?.office.id) {
                                        return options
                                      }

                                      options.push(
                                        <option key={office.id} value={office.id}>{office.name}</option>
                                      )
                                      return options
                                    }, [])}
                                  </Select>
                                ) : (
                                  <div className="relative employee-search-container">
                                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground z-10" />
                                    <Input
                                      type="text"
                                      placeholder="Search employee..."
                                      className="pl-9 min-w-[180px]"
                                      value={transferEmployeeSearches[eq.id] || (action.toEmployeeId ? transferEmployeeNameById.get(action.toEmployeeId) || '' : '')}
                                      onChange={async (e) => {
                                        const query = e.target.value
                                        setTransferEmployeeSearches(prev => ({ ...prev, [eq.id]: query }))
                                        setShowTransferDropdowns(prev => ({ ...prev, [eq.id]: true }))
                                        
                                        if (query.length >= 2) {
                                          try {
                                            const res = await fetch(`/api/search/employees?q=${encodeURIComponent(query)}`)
                                            if (res.ok) {
                                              const data = await res.json()
                                              setTransferEmployeeResults(prev => ({ ...prev, [eq.id]: data.results || [] }))
                                            }
                                          } catch (error) {
                                            console.error('Search error:', error)
                                          }
                                        } else {
                                          setTransferEmployeeResults(prev => ({ ...prev, [eq.id]: [] }))
                                        }
                                      }}
                                      onFocus={() => {
                                        if (transferEmployeeSearches[eq.id] && transferEmployeeSearches[eq.id].length >= 2) {
                                          setShowTransferDropdowns(prev => ({ ...prev, [eq.id]: true }))
                                        }
                                      }}
                                    />
                                    {showTransferDropdowns[eq.id] && transferEmployeeResults[eq.id] && transferEmployeeResults[eq.id].length > 0 && (
                                      <div className="absolute z-50 w-full mt-1 bg-background border rounded-lg shadow-lg max-h-64 overflow-y-auto">
                                        {transferEmployeeResults[eq.id].map((result: any) => (
                                          <button
                                            key={result.id}
                                            type="button"
                                            onClick={() => {
                                              const newActions = step2Data.equipmentActions.map(a =>
                                                a.equipmentId === eq.id
                                                  ? { ...a, toEmployeeId: result.id, toOfficeId: undefined }
                                                  : a
                                              )
                                              setStep2Data({ ...step2Data, equipmentActions: newActions })
                                              setTransferEmployeeSearches(prev => ({ ...prev, [eq.id]: result.name }))
                                              setShowTransferDropdowns(prev => ({ ...prev, [eq.id]: false }))
                                              setTransferEmployeeResults(prev => ({ ...prev, [eq.id]: [] }))
                                            }}
                                            className="w-full text-left px-4 py-3 hover:bg-accent transition-colors"
                                          >
                                            <div className="font-medium text-foreground">{result.name}</div>
                                            <div className="text-sm text-muted-foreground mt-0.5">
                                              {result.jobTitle && <span>{result.jobTitle}</span>}
                                              {result.jobTitle && result.office && <span className="mx-1">•</span>}
                                              {result.office && <span>{result.office}</span>}
                                            </div>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {offboardingTicketEnabled && (
                    <OffboardingTicketField
                      value={step2Data.offboardingTicket}
                      label={workflowSettings.label('offboarding_ticket', 'Offboarding Ticket')}
                      required={offboardingTicketRequired}
                      helperText={workflowSettings.field('offboarding_ticket')?.helperText}
                      error={errors.offboardingTicket}
                      onChange={handleOffboardingTicketChange}
                      onBlur={handleOffboardingTicketBlur}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {currentVisibleStep === 3 && (
            <div className="space-y-4">
              {loadingLicenses ? (
                <div className="text-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-4" />
                  <p className="text-muted-foreground">Loading licenses...</p>
                </div>
              ) : licenses.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  No licenses assigned to this employee.
                </div>
              ) : (
                <div className="space-y-2">
                  <Label>Select {workflowSettings.label('license_unassignment', 'Licenses to Unassign')} (All selected by default)</Label>
                  <div className="border rounded-lg p-3 max-h-64 overflow-y-auto space-y-2">
                    {licenses.map((lic) => {
                      const isSelected = step3Data.selectedLicenses.some(sl => sl.licenseId === lic.id)
                      return (
                        <label
                          key={lic.id}
                          className="flex items-center gap-2 cursor-pointer hover:bg-accent p-2 rounded"
                        >
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setStep3Data({
                                  selectedLicenses: [...step3Data.selectedLicenses, { licenseId: lic.id }],
                                })
                              } else {
                                setStep3Data({
                                  selectedLicenses: step3Data.selectedLicenses.filter(sl => sl.licenseId !== lic.id),
                                })
                              }
                            }}
                          />
                          <div className="flex-1">
                            <span className="text-sm font-medium">{lic.name}</span>
                            <span className="text-xs text-muted-foreground ml-2">({lic.category.name})</span>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {currentVisibleStep === 4 && (
            <DetailSidePanelSections>
              <div className="space-y-3">
                <h3 className="text-lg font-semibold">Employee Information</h3>
                <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                  <div>
                    <div className="text-muted-foreground">Name</div>
                    <div className="font-medium">{selectedEmployee?.name}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Job Title</div>
                    <div className="font-medium">{selectedEmployee?.jobTitle}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Office</div>
                    <div className="font-medium">{selectedEmployee?.office.name}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">{workflowSettings.label('end_date', 'End Date')}</div>
                    <div className="font-medium">{endDate ? new Date(endDate).toLocaleDateString('en-US', { timeZone: 'UTC' }) : '-'}</div>
                  </div>
                  {offboardingTicketEnabled && (
                    <div>
                      <div className="text-muted-foreground">{workflowSettings.label('offboarding_ticket', 'Offboarding Ticket')}</div>
                      <div className="font-medium">{step2Data.offboardingTicket || '-'}</div>
                    </div>
                  )}
                </div>
              </div>

              {equipmentActionsEnabled && (
              <div className="space-y-3">
                <h3 className="text-lg font-semibold">{workflowSettings.label('equipment_actions', 'Equipment Actions')} ({step2Data.equipmentActions.length} items)</h3>
                {step2Data.equipmentActions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No equipment actions.</p>
                ) : (
                  <div className="space-y-2">
                    {step2Data.equipmentActions.map((action) => {
                      const eq = equipment.find(e => e.id === action.equipmentId)
                      const office = offices.find(o => o.id === action.toOfficeId)
                      return eq ? (
                        <div key={action.equipmentId} className="text-sm p-2 bg-muted/50 rounded">
                          <div className="font-medium">{eq.equipmentType.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {action.action === 'recover' 
                              ? `Recover to ${office?.name || selectedEmployee?.office.name || 'office'}`
                              : `Transfer to employee (ID: ${action.toEmployeeId})`}
                          </div>
                        </div>
                      ) : null
                    })}
                  </div>
                )}
              </div>
              )}

              {licenseUnassignmentEnabled && (
              <div className="space-y-3">
                <h3 className="text-lg font-semibold">{workflowSettings.label('license_unassignment', 'Licenses to Unassign')} ({step3Data.selectedLicenses.length} items)</h3>
                {step3Data.selectedLicenses.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No licenses to unassign.</p>
                ) : (
                  <div className="space-y-2">
                    {step3Data.selectedLicenses.map((sl) => {
                      const lic = licenses.find(l => l.id === sl.licenseId)
                      return lic ? (
                        <div key={sl.licenseId} className="text-sm p-2 bg-muted/50 rounded">
                          {lic.name} ({lic.category.name})
                        </div>
                      ) : null
                    })}
                  </div>
                )}
              </div>
              )}
            </DetailSidePanelSections>
          )}
        </div>

        {/* Navigation Buttons */}
        <div className="flex justify-between mt-6">
          <Button onClick={handleBack} disabled={currentStepIndex === 0 || submitting} variant="outline">
            <ChevronLeft className="h-4 w-4 mr-2" /> Back
          </Button>
          {!isLastVisibleStep ? (
            <Button 
              onClick={handleNext} 
              disabled={
                submitting || 
                (currentVisibleStep === 1 && (!selectedEmployeeId || !endDate)) ||
                (currentVisibleStep === 2 && Object.keys(errors).length > 0)
              }
            >
              Next <ChevronRight className="h-4 w-4 ml-2" />
            </Button>
          ) : (
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Completing...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4 mr-2" /> Complete Offboarding
                </>
              )}
            </Button>
          )}
        </div>
    </DetailSidePanel>
    <WorkflowCompletionDialog
      open={Boolean(completion)}
      onOpenChange={(nextOpen) => { if (!nextOpen) setCompletion(null) }}
      kind="offboarding"
      employeeId={completion?.employeeId || ''}
      employeeName={completion?.employeeName || ''}
      documentId={completion?.documentId}
      documentFileName={completion?.documentFileName}
      documentError={completion?.documentError}
    />
    </>
  )
}

export function OffboardingWizard(props: OffboardingWizardProps) {
  return useOffboardingWizard(props)
}
