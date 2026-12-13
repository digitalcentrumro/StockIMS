'use client'

import { useDeferredValue, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Buildings, MagnifyingGlass, UserPlus, X } from '@phosphor-icons/react'
import { format } from 'date-fns'
import { useToast } from '@/components/providers/toast-context'
import { useSmartDefaults } from '@/lib/hooks/use-smart-defaults'
import { useTicketSettings } from '@/lib/hooks/use-jira-config'
import { isTicketFieldEnabled } from '@/lib/ticket-settings'
import { formatTicketInputWithFormat } from '@/lib/utils/validation'

const Building2 = Buildings
const Search = MagnifyingGlass

interface Employee {
  id: string
  name: string
  office: { id: string; name: string }
  endDate: string | null
  equipmentAssignments: Array<{
    id: string
    equipment: {
      id: string
      equipmentType: { name: string }
      serialNumber: string | null
    }
  }>
}

interface Office {
  id: string
  name: string
}

interface RecoverEquipmentDialogGlobalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialData?: {
    employeeId?: string
    equipmentIds?: string[]
  }
  onSuccess?: () => void
}

function useRecoverEquipmentDialogGlobal({ open, onOpenChange, initialData, onSuccess}: RecoverEquipmentDialogGlobalProps) {
  const toast = useToast()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { setLastUsedOffice } = useSmartDefaults()
  const { settings: ticketSettings } = useTicketSettings()
  const [selectedEmployeeIdOverride, setSelectedEmployeeId] = useState<string | null>(null)
  const [selectedEquipmentIdsOverride, setSelectedEquipmentIdsOverride] = useState<string[] | null>(null)
  const [recoveryType, setRecoveryType] = useState<'office' | 'employee'>('office')
  const [selectedOfficeIdValue, setSelectedOfficeId] = useState('')
  const [selectedToEmployeeId, setSelectedToEmployeeId] = useState('')
  const [offboardingTicket, setOffboardingTicket] = useState('')
  const [notes, setNotes] = useState('')
  const [employeeType, setEmployeeType] = useState<'active' | 'former'>('former')
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState('')
  const [currentEmployeeSearchQuery, setCurrentEmployeeSearchQuery] = useState('')
  const [selectedToEmployee, setSelectedToEmployee] = useState<Employee | null>(null)
  const debouncedEmployeeSearchQuery = useDeferredValue(employeeSearchQuery)
  const debouncedCurrentEmployeeSearchQuery = useDeferredValue(currentEmployeeSearchQuery)
  const selectedEmployeeId = selectedEmployeeIdOverride ?? (open ? initialData?.employeeId ?? '' : '')
  const selectedEquipmentIds = selectedEquipmentIdsOverride ?? (open ? initialData?.equipmentIds ?? [] : [])
  const setSelectedEquipmentIds = (next: string[] | ((previous: string[]) => string[])) => {
    setSelectedEquipmentIdsOverride(typeof next === 'function' ? next(selectedEquipmentIds) : next)
  }
  const showRequestTicket = isTicketFieldEnabled(ticketSettings, 'request.recoverEquipment')
  const { data: offices = [] } = useQuery<Office[]>({
    queryKey: ['offices'],
    queryFn: async () => {
      const res = await fetch('/api/offices')
      if (!res.ok) return []
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
  })

  const { data: searchResults = [], isFetching: isSearching } = useQuery<Employee[]>({
    queryKey: ['recover-employees-search', employeeType, debouncedEmployeeSearchQuery],
    enabled: debouncedEmployeeSearchQuery.trim().length >= 2 && !selectedEmployeeId,
    queryFn: async () => {
      const searchType = employeeType === 'former' ? 'inactive' : 'active'
      const response = await fetch(`/api/search/employees?q=${encodeURIComponent(debouncedEmployeeSearchQuery.trim())}&type=${searchType}`)
      if (!response.ok) return []
      const data = await response.json()
      return (data.results || []).map((result: any) => ({
        id: result.id,
        name: result.name,
        office: { id: result.officeId, name: result.office },
        endDate: result.endDate,
        equipmentAssignments: [],
      }))
    },
  })

  const { data: currentEmployeeSearchResults = [], isFetching: isSearchingCurrentEmployees } = useQuery<Employee[]>({
    queryKey: ['recover-current-employees-search', debouncedCurrentEmployeeSearchQuery],
    enabled: debouncedCurrentEmployeeSearchQuery.trim().length >= 2 && !selectedToEmployeeId,
    queryFn: async () => {
      const response = await fetch(`/api/search/employees?q=${encodeURIComponent(debouncedCurrentEmployeeSearchQuery.trim())}&type=active`)
      if (!response.ok) return []
      const data = await response.json()
      return (data.results || []).map((result: any) => ({
        id: result.id,
        name: result.name,
        office: { id: result.officeId, name: result.office },
        endDate: null,
        equipmentAssignments: [],
      }))
    },
  })

  const { data: selectedEmployeeDetails = null } = useQuery<Employee | null>({
    queryKey: ['employee-details', selectedEmployeeId],
    enabled: Boolean(selectedEmployeeId),
    queryFn: async () => {
      const response = await fetch(`/api/employees/${selectedEmployeeId}`)
      if (!response.ok) return null
      return response.json()
    },
  })

  // Listen for offices and equipment types changes to update dropdowns
  useEffect(() => {
    const handleOfficesChange = () => {
      void queryClient.invalidateQueries({ queryKey: ['offices'] })
    }
    const handleEquipmentTypesChange = () => {
      // Equipment types are fetched when employee is selected, so we don't need to refetch here
      // But we could trigger a refetch if needed
    }

    window.addEventListener('officesChanged', handleOfficesChange)
    window.addEventListener('equipmentTypesChanged', handleEquipmentTypesChange)

    return () => {
      window.removeEventListener('officesChanged', handleOfficesChange)
      window.removeEventListener('equipmentTypesChanged', handleEquipmentTypesChange)
    }
  }, [queryClient])

  const filteredEmployees = searchResults
  const filteredCurrentEmployees = currentEmployeeSearchResults

  const selectedEmployee = (selectedEmployeeDetails?.id === selectedEmployeeId ? selectedEmployeeDetails : null) ||
    searchResults.find((e) => e.id === selectedEmployeeId)
  const selectedOfficeId = recoveryType === 'office'
    ? selectedOfficeIdValue || selectedEmployee?.office.id || ''
    : selectedOfficeIdValue
  // EquipmentAssignments don't have an endDate - if they exist, they're active (recovered equipment has the assignment deleted)
  const availableEquipment = selectedEmployee?.equipmentAssignments || []

  const handleEquipmentToggle = (equipmentId: string) => {
    setSelectedEquipmentIds((prev) =>
      prev.includes(equipmentId)
        ? prev.filter((id) => id !== equipmentId)
        : [...prev, equipmentId]
    )
  }

  const handleRecover = async () => {
    if (!selectedEmployeeId || selectedEquipmentIds.length === 0) {
      toast.showWarning('Please select employee and equipment')
      return
    }
    
    if (showRequestTicket && !offboardingTicket) {
      toast.showWarning('Please enter Request Ticket')
      return
    }

    if (recoveryType === 'office' && !selectedOfficeId) {
      toast.showWarning('Please select an office')
      return
    }

    if (recoveryType === 'employee' && !selectedToEmployeeId) {
      toast.showWarning('Please select a current employee')
      return
    }

    try {
      const res = await fetch('/api/equipment/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: selectedEmployeeId,
          equipmentIds: selectedEquipmentIds,
          recoveryType,
          officeId: recoveryType === 'office' ? selectedOfficeId : undefined,
          toEmployeeId: recoveryType === 'employee' ? selectedToEmployeeId : undefined,
          offboardingTicket: showRequestTicket ? offboardingTicket : null,
          notes: notes || null,
        }),
      })

      if (res.ok) {
        onOpenChange(false)
        // Reset form
        setSelectedEmployeeId(null)
        setSelectedEquipmentIdsOverride(null)
        setOffboardingTicket('')
        setNotes('')
        setSelectedOfficeId('')
        setSelectedToEmployeeId('')
      setEmployeeSearchQuery('')
      setCurrentEmployeeSearchQuery('')
      setEmployeeType('former')
        toast.showSuccess('Equipment recovered successfully')
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('equipmentChanged'))
        }
        // Call success callback if provided - don't await to avoid blocking
        if (onSuccess && typeof onSuccess === 'function') {
          // Call async callback - handle errors silently to avoid showing error toast
          try {
            onSuccess()
          } catch (error) {
            console.error('Error in recovery success callback:', error)
            // Don't show error toast - operation succeeded, refresh just failed
          }
        } else {
          // Fallback to router refresh if no callback
          router.refresh()
        }
        return // Exit early to prevent any further execution
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to recover equipment')
      }
    } catch (error) {
      console.error('Failed to recover equipment:', error)
      toast.showError('Failed to recover equipment')
    }
  }

  const handleClose = (isOpen: boolean) => {
    onOpenChange(isOpen)
    if (!isOpen) {
      // Reset form when dialog closes
      setSelectedEmployeeId(null)
      setSelectedEquipmentIdsOverride(null)
      setOffboardingTicket('')
      setNotes('')
      setSelectedOfficeId('')
      setSelectedToEmployeeId('')
      setSelectedToEmployee(null)
      setRecoveryType('office')
      setEmployeeType('former')
      setEmployeeSearchQuery('')
      setCurrentEmployeeSearchQuery('')
    }
  }

  const selectedEquipmentIdSet = new Set(selectedEquipmentIds)

  return (
    <DetailSidePanel
      open={open}
      onOpenChange={handleClose}
      title="Recover Equipment"
      description="Recover equipment from an employee"
      size="standard"
      contentClassName="px-3 py-3 sm:px-4 sm:py-4"
    >
        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-sm">Employee Type</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant={employeeType === 'former' ? 'default' : 'outline'}
                size="sm"
                className="min-h-10 justify-start whitespace-normal text-left sm:justify-center"
                onClick={() => {
                  setEmployeeType('former')
                  setSelectedEmployeeId('')
                  setSelectedEquipmentIds([])
                  setEmployeeSearchQuery('')
                }}
              >
                <span className="relative flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                  </span>
                  Former Employees
                </span>
              </Button>
              <Button
                type="button"
                variant={employeeType === 'active' ? 'default' : 'outline'}
                size="sm"
                className="min-h-10 justify-start whitespace-normal text-left sm:justify-center"
                onClick={() => {
                  setEmployeeType('active')
                  setSelectedEmployeeId('')
                  setSelectedEquipmentIds([])
                  setEmployeeSearchQuery('')
                }}
              >
                <span className="relative flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                  </span>
                  Active Employees
                </span>
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="employeeSearch">Employee</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="employeeSearch"
                type="text"
                placeholder={`Search ${employeeType === 'former' ? 'former' : 'active'} employees...`}
                value={selectedEmployeeId && selectedEmployee ? `${selectedEmployee.name} - ${selectedEmployee.office.name}` : employeeSearchQuery}
                onChange={(e) => {
                  setEmployeeSearchQuery(e.target.value)
                  if (selectedEmployeeId) {
                    setSelectedEmployeeId('')
                    setSelectedEquipmentIds([])
                  }
                }}
                className="pl-10 pr-10"
              />
              {(employeeSearchQuery || selectedEmployeeId) && (
                <button type="button"
                  aria-label="Clear selected employee"
                  onClick={() => {
                    setEmployeeSearchQuery('')
                    setSelectedEmployeeId('')
                    setSelectedEquipmentIds([])
                  }}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2"
                >
                  <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                </button>
              )}
              {(employeeSearchQuery.trim().length >= 2 && !selectedEmployeeId) && (
                <div className="absolute z-50 w-full mt-1 bg-background border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                  {isSearching ? (
                    <div className="p-4 text-center text-sm text-muted-foreground">
                      Searching...
                    </div>
                  ) : filteredEmployees.length > 0 ? (
                    filteredEmployees.map((employee) => (
                    <button
                      type="button"
                      key={employee.id}
                      className={`w-full p-2 cursor-pointer hover:bg-muted/50 transition-colors text-left ${
                        selectedEmployeeId === employee.id ? 'bg-muted' : ''
                      }`}
                      onClick={() => {
                        setSelectedEmployeeId(employee.id)
                        setSelectedEquipmentIds([])
                        setEmployeeSearchQuery('')
                      }}
                    >
                      <div className="text-sm font-medium">
                        {employee.name} - {employee.office.name}
                      </div>
                      {employee.endDate && (
                        <div className="text-xs text-muted-foreground">
                          Left: {format(new Date(employee.endDate), 'yyyy-MM-dd')}
                        </div>
                      )}
                      {!employee.endDate && employeeType === 'active' && (
                        <div className="text-xs text-muted-foreground">
                          Active Employee
                        </div>
                      )}
                    </button>
                    ))
                  ) : (
                    <div className="p-4 text-center text-sm text-muted-foreground">
                      No employees found
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {selectedEmployee && availableEquipment.length > 0 && (
            <div className="space-y-2">
              <Label className="text-sm">Select Equipment to Recover</Label>
              <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border bg-muted/20 p-2 sm:p-3">
                {availableEquipment.map((assignment) => (
                  <label
                    key={assignment.equipment.id}
                    className="flex cursor-pointer items-start gap-2.5 rounded border p-2 transition-colors hover:bg-muted/50"
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select ${assignment.equipment.equipmentType.name}`}
                      checked={selectedEquipmentIdSet.has(assignment.equipment.id)}
                      onChange={() => handleEquipmentToggle(assignment.equipment.id)}
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">
                        {assignment.equipment.equipmentType.name}
                      </div>
                      {assignment.equipment.serialNumber && (
                        <div className="break-words text-xs font-mono text-muted-foreground">
                          S/N: {assignment.equipment.serialNumber}
                        </div>
                      )}
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {selectedEmployee && availableEquipment.length === 0 && (
            <div className="text-sm text-muted-foreground p-4 border rounded-lg">
              This employee has no assigned equipment.
            </div>
          )}

          {showRequestTicket && (
            <div className="space-y-2">
              <Label htmlFor="offboardingTicket">
                Request Ticket <span className="text-destructive">*</span>
              </Label>
              <Input
                id="offboardingTicket"
                value={offboardingTicket}
                onChange={(e) => setOffboardingTicket(formatTicketInputWithFormat(e.target.value, ticketSettings?.requestFormat || 'REQ-XXXX'))}
                placeholder={ticketSettings?.requestFormat || 'REQ-XXXX'}
                required
              />
            </div>
          )}

          <div className="space-y-2">
            <Label className="text-sm">Recovery Type</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant={recoveryType === 'office' ? 'default' : 'outline'}
                size="sm"
                className="min-h-10 justify-start whitespace-normal text-left sm:justify-center"
                onClick={() => {
                  setRecoveryType('office')
                  setSelectedToEmployeeId('')
                  setSelectedToEmployee(null)
                  setCurrentEmployeeSearchQuery('')
                }}
              >
                <Building2 className="h-4 w-4 mr-2" />
                Recover to Office Stock
              </Button>
              <Button
                type="button"
                variant={recoveryType === 'employee' ? 'default' : 'outline'}
                size="sm"
                className="min-h-10 justify-start whitespace-normal text-left sm:justify-center"
                onClick={() => {
                  setRecoveryType('employee')
                  setSelectedOfficeId('')
                  // Clear selected employee when switching recovery type
                  setSelectedToEmployeeId('')
                  setSelectedToEmployee(null)
                  setCurrentEmployeeSearchQuery('')
                }}
              >
                <UserPlus className="h-4 w-4 mr-2" />
                Recover to different Employee
              </Button>
            </div>
          </div>

          {recoveryType === 'office' && (
            <div className="space-y-2">
              <Label>Select Office</Label>
              <FilterDropdown
                ariaLabel="Select recovery office"
                value={selectedOfficeId}
                onChange={(officeId) => {
                  setSelectedOfficeId(officeId)
                  setLastUsedOffice(officeId)
                }}
                options={[{ value: '', label: 'Select an office' }, ...offices.map((office) => ({ value: office.id, label: office.name }))]}
              />
            </div>
          )}

          {recoveryType === 'employee' && (
            <div className="space-y-2">
              <Label htmlFor="currentEmployeeSearch">Select Employee</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="currentEmployeeSearch"
                  type="text"
                  placeholder="Search current employees..."
                  value={selectedToEmployeeId && selectedToEmployee ? `${selectedToEmployee.name} - ${selectedToEmployee.office.name}` : currentEmployeeSearchQuery}
                  onChange={(e) => {
                    setCurrentEmployeeSearchQuery(e.target.value)
                    // If user starts typing, clear selection to allow new search
                    if (selectedToEmployeeId) {
                      setSelectedToEmployeeId('')
                      setSelectedToEmployee(null)
                    }
                  }}
                  className="pl-10 pr-10"
                />
                {(currentEmployeeSearchQuery || selectedToEmployeeId) && (
                  <button type="button"
                    aria-label="Clear destination employee"
                    onClick={() => {
                      setCurrentEmployeeSearchQuery('')
                      setSelectedToEmployeeId('')
                      setSelectedToEmployee(null)
                    }}
                    className="absolute right-3 top-1/2 transform -translate-y-1/2"
                  >
                    <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                  </button>
                )}
              </div>
              {currentEmployeeSearchQuery.trim().length >= 2 && !selectedToEmployeeId && (
                <div className="absolute z-50 w-full mt-1 bg-background border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                  {isSearchingCurrentEmployees ? (
                    <div className="p-4 text-center text-sm text-muted-foreground">
                      Searching...
                    </div>
                  ) : filteredCurrentEmployees.length > 0 ? (
                    filteredCurrentEmployees.map((employee) => (
                      <button
                        type="button"
                        key={employee.id}
                        className="w-full p-2 cursor-pointer hover:bg-muted/50 transition-colors text-left"
                        onClick={() => {
                          setSelectedToEmployeeId(employee.id)
                          setSelectedToEmployee(employee)
                          setCurrentEmployeeSearchQuery('')
                        }}
                      >
                        <div className="text-sm font-medium">
                          {employee.name} - {employee.office.name}
                        </div>
                        {!employee.endDate && (
                          <div className="text-xs text-muted-foreground">
                            Active Employee
                          </div>
                        )}
                      </button>
                    ))
                  ) : (
                    <div className="p-4 text-center text-sm text-muted-foreground">
                      No employees found matching &quot;{currentEmployeeSearchQuery}&quot;
                    </div>
                  )}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Equipment will be assigned to this employee for logistic/holding purposes
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="notes">Notes (optional)</Label>
            <Input
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Additional notes about the recovery"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => handleClose(false)}>
              Cancel
            </Button>
            <Button 
              onClick={handleRecover}
              disabled={!selectedEmployeeId || selectedEquipmentIds.length === 0 || (showRequestTicket && !offboardingTicket)}
            >
              Recover Equipment
            </Button>
          </div>
        </div>
    </DetailSidePanel>
  )
}

export function RecoverEquipmentDialogGlobal(props: RecoverEquipmentDialogGlobalProps) {
  return useRecoverEquipmentDialogGlobal(props)
}
