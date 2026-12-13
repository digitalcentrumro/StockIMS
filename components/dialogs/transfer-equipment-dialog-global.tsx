'use client'

import { useDeferredValue, useEffect, useState, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select } from '@/components/ui/select'
import { Buildings, Check, Plus, Trash, Users, X } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useTicketSettings } from '@/lib/hooks/use-jira-config'
import { isTicketFieldEnabled } from '@/lib/ticket-settings'
import { formatTicketInputWithFormat } from '@/lib/utils/validation'
import { useQuery } from '@tanstack/react-query'
import { DetailPill, type DetailPillVariant } from '@/components/ui/detail-pill'
import { SmartEmployeeLookup } from '@/components/ui/smart-employee-lookup'
import { SearchableCombobox } from '@/components/ui/searchable-combobox'

const Building2 = Buildings
const Trash2 = Trash

const getEquipmentStatusPillVariant = (status: string): DetailPillVariant => {
  if (status === 'IN_STOCK') return 'success'
  if (status === 'RETIRED') return 'neutral'
  return 'info'
}

interface Employee {
  id: string
  name: string
  office: { name: string }
  equipmentAssignments: Array<{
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

interface Equipment {
  id: string
  status: string
  assetTag: string | null
  equipmentType: {
    id: string
    name: string
    category: string
    defaultCpu: string | null
    defaultRam: string | null
    defaultStorage: string | null
    defaultGpu: string | null
    isCustom: boolean
  }
  serialNumber: string | null
  imei: string | null
  cpu: string | null
  ram: string | null
  storage: string | null
  gpu: string | null
  customCpu: string | null
  customRam: string | null
  customStorage: string | null
  customGpu: string | null
}

interface EquipmentType {
  id: string
  name: string
  category: string
  defaultCpu: string | null
  defaultRam: string | null
  defaultStorage: string | null
  defaultGpu: string | null
  isCustom: boolean
}

interface TransferEquipmentDialogGlobalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialData?: {
    fromEmployeeId?: string
    equipmentIds?: string[]
  }
  onSuccess?: () => void
}

type TransferType = 'employee' | 'office'

interface EmployeeTransferFormData {
  fromEmployeeId: string
  toEmployeeId: string
  equipmentIds: string[]
  notes: string
  relatedJiraTicket: string
}

const EMPTY_EMPLOYEE_TRANSFER_FORM: EmployeeTransferFormData = {
  fromEmployeeId: '',
  toEmployeeId: '',
  equipmentIds: [],
  notes: '',
  relatedJiraTicket: '',
}

const getSpecsDisplay = (eq: Equipment): string => {
  const parts: string[] = []
  const cpu = eq.customCpu || eq.cpu
  const ram = eq.customRam || eq.ram
  const storage = eq.customStorage || eq.storage
  const gpu = eq.customGpu || eq.gpu

  if (cpu) parts.push(cpu)
  if (ram) parts.push(ram)
  if (storage) parts.push(storage)
  if (gpu) parts.push(gpu)

  return parts.length > 0 ? parts.join('/') : ''
}

function useTransferEquipmentDialogGlobal({ open, onOpenChange, initialData, onSuccess}: TransferEquipmentDialogGlobalProps) {
  const toast = useToast()
  const router = useRouter()
  const { settings: ticketSettings } = useTicketSettings()
  const showRequestTicket = isTicketFieldEnabled(ticketSettings, 'request.transferEquipment')
  const [transferType, setTransferType] = useState<TransferType>('employee')
  
  // Employee transfer state
  // Office transfer state
  const [selectedEquipment, setSelectedEquipment] = useState<Equipment[]>([])
  const [selectedFromTable, setSelectedFromTable] = useState<string[]>([]) // IDs of equipment selected from the table
  const [quickSelectionQuery, setQuickSelectionQuery] = useState('')
  const deferredQuickSelectionQuery = useDeferredValue(quickSelectionQuery.trim())
  const [quickSelectedEquipment, setQuickSelectedEquipment] = useState<Equipment | null>(null)
  
  // Office transfer form state
  const [officeFormData, setOfficeFormData] = useState({
    fromOfficeId: '',
    toOfficeId: '',
    sdTicket: '',
    notes: '',
    category: '',
    typeName: '',
    configId: '',
  })
  
  // Employee transfer form state
  const initialEmployeeFormData = useMemo<EmployeeTransferFormData>(() => {
    if (!initialData?.fromEmployeeId) {
      return EMPTY_EMPLOYEE_TRANSFER_FORM
    }

    return {
      ...EMPTY_EMPLOYEE_TRANSFER_FORM,
      fromEmployeeId: initialData.fromEmployeeId,
      equipmentIds: initialData.equipmentIds || [],
    }
  }, [initialData])
  const [employeeFormDraft, setEmployeeFormDraft] = useState<EmployeeTransferFormData | null>(null)
  const employeeFormData = employeeFormDraft ?? initialEmployeeFormData
  const setEmployeeFormData = (
    nextValue: EmployeeTransferFormData | ((previousValue: EmployeeTransferFormData) => EmployeeTransferFormData)
  ) => {
    setEmployeeFormDraft(
      typeof nextValue === 'function' ? nextValue(employeeFormData) : nextValue
    )
  }

  const { data: selectedSourceEmployee } = useQuery<Employee>({
    queryKey: ['transfer-dialog', 'employee', employeeFormData.fromEmployeeId],
    enabled: open && transferType === 'employee' && Boolean(employeeFormData.fromEmployeeId),
    queryFn: async () => {
      const res = await fetch(`/api/employees/${employeeFormData.fromEmployeeId}`)
      if (!res.ok) {
        throw new Error('Failed to fetch employee')
      }
      return res.json()
    },
  })

  const { data: offices = [] } = useQuery<Office[]>({
    queryKey: ['transfer-dialog', 'offices'],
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

  const { data: equipmentTypes = [] } = useQuery<EquipmentType[]>({
    queryKey: ['transfer-dialog', 'equipment-types'],
    enabled: open,
    queryFn: async () => {
      const res = await fetch('/api/equipment-types')
      if (!res.ok) {
        throw new Error('Failed to fetch equipment types')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
  })

  const { data: availableEquipment = [] } = useQuery<Equipment[]>({
    queryKey: ['transfer-dialog', 'office-equipment', officeFormData.fromOfficeId],
    enabled: open && transferType === 'office' && Boolean(officeFormData.fromOfficeId),
    queryFn: async () => fetchOfficeEquipment(officeFormData.fromOfficeId),
  })

  const availableEquipmentForEmployee = useMemo(() => {
    if (transferType !== 'employee' || !employeeFormData.fromEmployeeId) {
      return []
    }

    return selectedSourceEmployee?.equipmentAssignments.map((assignment) => assignment.equipment) || []
  }, [transferType, employeeFormData.fromEmployeeId, selectedSourceEmployee])

  const resetForms = () => {
    setEmployeeFormDraft(null)
    setOfficeFormData({
      fromOfficeId: '',
      toOfficeId: '',
      sdTicket: '',
      notes: '',
      category: '',
      typeName: '',
      configId: '',
    })
    setSelectedEquipment([])
    setSelectedFromTable([])
    setQuickSelectionQuery('')
    setQuickSelectedEquipment(null)
  }

  const fetchOfficeEquipment = useCallback(async (fromOfficeId: string): Promise<Equipment[]> => {
    try {
      // Fetch IN_STOCK and RETIRED equipment separately (API doesn't support multiple status values)
      const [inStockRes, retiredRes] = await Promise.all([
        fetch(`/api/equipment?officeId=${fromOfficeId}&status=IN_STOCK&limit=20`),
        fetch(`/api/equipment?officeId=${fromOfficeId}&status=RETIRED&limit=20`),
      ])
      
      let equipment: Equipment[] = []
      
      if (inStockRes.ok) {
        const inStockData = await inStockRes.json()
        const inStockEquipment = Array.isArray(inStockData) ? inStockData : (inStockData.equipment || [])
        // Ensure status field is set
        const withStatus = inStockEquipment.map((eq: any) => ({ ...eq, status: eq.status || 'IN_STOCK' }))
        equipment = [...equipment, ...withStatus]
      }
      
      if (retiredRes.ok) {
        const retiredData = await retiredRes.json()
        const retiredEquipment = Array.isArray(retiredData) ? retiredData : (retiredData.equipment || [])
        // Ensure status field is set
        const withStatus = retiredEquipment.map((eq: any) => ({ ...eq, status: eq.status || 'RETIRED' }))
        equipment = [...equipment, ...withStatus]
      }
      
      // Filter to only show IN_STOCK or RETIRED equipment (double-check)
      const filteredEquipment = equipment.filter(eq => 
        (eq.status === 'IN_STOCK' || eq.status === 'RETIRED') &&
        eq.equipmentType // Ensure equipmentType exists
      )
      
      console.log('Fetched office equipment:', filteredEquipment.length, 'items')
      return filteredEquipment
    } catch (error) {
      console.error('Failed to fetch office equipment:', error)
      return []
    }
  }, [])

  const { data: quickSelectionResults = [], isFetching: quickSelectionLoading } = useQuery<Equipment[]>({
    queryKey: ['transfer-dialog', 'quick-selection', officeFormData.fromOfficeId, deferredQuickSelectionQuery],
    enabled: open && transferType === 'office' && Boolean(officeFormData.fromOfficeId) && deferredQuickSelectionQuery.length >= 2,
    queryFn: async () => {
      const baseParams = new URLSearchParams({
        officeId: officeFormData.fromOfficeId,
        search: deferredQuickSelectionQuery,
        page: '1',
        limit: '20',
      })
      const [inStockResponse, retiredResponse] = await Promise.all([
        fetch(`/api/equipment?${baseParams}&status=IN_STOCK`),
        fetch(`/api/equipment?${baseParams}&status=RETIRED`),
      ])
      const responses = await Promise.all([inStockResponse, retiredResponse].map(async (response) => {
        if (!response.ok) return [] as Equipment[]
        const payload = await response.json()
        return Array.isArray(payload?.equipment) ? payload.equipment as Equipment[] : []
      }))
      return responses.flat()
    },
  })

  const officeEquipmentPool = useMemo(() => {
    if (!quickSelectedEquipment || availableEquipment.some((item) => item.id === quickSelectedEquipment.id)) {
      return availableEquipment
    }
    return [quickSelectedEquipment, ...availableEquipment]
  }, [availableEquipment, quickSelectedEquipment])

  const quickSelectionOptions = useMemo(() => {
    const items = quickSelectedEquipment
      ? [quickSelectedEquipment, ...quickSelectionResults.filter((item) => item.id !== quickSelectedEquipment.id)]
      : quickSelectionResults
    return items.map((item) => ({
      value: item.id,
      label: item.equipmentType.name,
      keywords: [item.assetTag, item.serialNumber, item.imei].filter(Boolean).join(' '),
      description: [
        item.assetTag ? `Asset: ${item.assetTag}` : null,
        item.serialNumber ? `S/N: ${item.serialNumber}` : null,
        item.imei ? `IMEI: ${item.imei}` : null,
      ].filter(Boolean).join(' · '),
    }))
  }, [quickSelectedEquipment, quickSelectionResults])

  const handleQuickSelection = (equipmentId: string) => {
    const equipmentItem = quickSelectionResults.find((item) => item.id === equipmentId)
    if (!equipmentItem) return

    setQuickSelectedEquipment(equipmentItem)
    setOfficeFormData((current) => ({
      ...current,
      category: equipmentItem.equipmentType.category,
      typeName: equipmentItem.equipmentType.name,
      configId: equipmentItem.equipmentType.id,
    }))
    setSelectedFromTable((current) => current.includes(equipmentItem.id) ? current : [...current, equipmentItem.id])
  }

  // Filter equipment based on category, type, and config.
  const filteredOfficeEquipment = useMemo(() => {
    // Require both category and type to be selected before showing equipment
    if (!officeFormData.category || !officeFormData.typeName) {
      return []
    }

    let filtered = officeEquipmentPool

    // Ensure only IN_STOCK or RETIRED equipment
    filtered = filtered.filter(eq => eq.status === 'IN_STOCK' || eq.status === 'RETIRED')

    // Filter by category (required)
    filtered = filtered.filter(eq => eq.equipmentType.category === officeFormData.category)

    // Filter by type name (required)
    filtered = filtered.filter(eq => eq.equipmentType.name === officeFormData.typeName)

    // Filter by config (if selected)
    if (officeFormData.configId && officeFormData.configId !== 'all') {
      filtered = filtered.filter(eq => {
        if (officeFormData.configId === 'custom') {
          return eq.equipmentType.isCustom && !eq.equipmentType.defaultCpu
        }
        // Match by equipment type ID
        return eq.equipmentType.id === officeFormData.configId
      })
    }

    return filtered
  }, [officeEquipmentPool, officeFormData.category, officeFormData.typeName, officeFormData.configId])

  // Get unique equipment type names for selected category (only from available equipment)
  const uniqueTypeNames = useMemo(() => {
    if (!officeFormData.category) {
      // If no category selected, get all unique type names from available equipment
      const types = officeEquipmentPool.reduce<string[]>((names, equipmentItem) => {
        if (equipmentItem.status === 'IN_STOCK' || equipmentItem.status === 'RETIRED') {
          names.push(equipmentItem.equipmentType.name)
        }
        return names
      }, [])
      return Array.from(new Set(types)).sort()
    }
    // Filter by category from available equipment
    const types = officeEquipmentPool.reduce<string[]>((names, equipmentItem) => {
      if (
        (equipmentItem.status === 'IN_STOCK' || equipmentItem.status === 'RETIRED') &&
        equipmentItem.equipmentType.category === officeFormData.category
      ) {
        names.push(equipmentItem.equipmentType.name)
      }
      return names
    }, [])
    return Array.from(new Set(types)).sort()
  }, [officeEquipmentPool, officeFormData.category])

  // Get available configurations for selected type name (only from available equipment)
  const availableConfigurations = useMemo(() => {
    if (!officeFormData.typeName) return []
    
    // Get equipment type IDs from available equipment with matching name
    const availableTypeIds = new Set(
      officeEquipmentPool.reduce<string[]>((ids, equipmentItem) => {
        if (
          (equipmentItem.status === 'IN_STOCK' || equipmentItem.status === 'RETIRED') &&
          equipmentItem.equipmentType.name === officeFormData.typeName &&
          (!officeFormData.category || equipmentItem.equipmentType.category === officeFormData.category)
        ) {
          ids.push(equipmentItem.equipmentType.id)
        }
        return ids
      }, [])
    )
    
    // Return equipment types that match and are in available equipment
    return equipmentTypes.filter(t => 
      t.name === officeFormData.typeName &&
      (!officeFormData.category || t.category === officeFormData.category) &&
      availableTypeIds.has(t.id)
    )
  }, [officeEquipmentPool, equipmentTypes, officeFormData.typeName, officeFormData.category])

  // Get categories (only OFFICE assignment type for office transfers, and only from available equipment)
  const officeCategories = useMemo(() => {
    // Get categories from available equipment (IN_STOCK or RETIRED only)
    const categoriesFromEquipment = new Set(
      officeEquipmentPool
        .flatMap(eq => (eq.status === 'IN_STOCK' || eq.status === 'RETIRED') && eq.equipmentType.category ? [eq.equipmentType.category] : [])
    )
    
    // Preserve the existing fallback behavior: show categories found in available equipment.
    const allCategories = Array.from(categoriesFromEquipment)
    
    return Array.from(new Set(allCategories)).sort()
  }, [officeEquipmentPool])

  const handleToggleEquipmentFromTable = (equipmentId: string) => {
    setSelectedFromTable(prev => 
      prev.includes(equipmentId)
        ? prev.filter(id => id !== equipmentId)
        : [...prev, equipmentId]
    )
  }

  const handleSelectAllFromTable = () => {
    if (selectedFromTable.length === filteredOfficeEquipment.length) {
      // Deselect all
      setSelectedFromTable([])
    } else {
      // Select all
      setSelectedFromTable(filteredOfficeEquipment.map(eq => eq.id))
    }
  }

  const handleAddEquipmentToTransfer = async () => {
    // Add selected items from table
    if (selectedFromTable.length === 0) {
      toast.showWarning('Please select at least one equipment item from the table')
      return
    }

    // Get equipment items from selected IDs
    const selectedFromTableSet = new Set(selectedFromTable)
    const selectedEquipmentIds = new Set(selectedEquipment.map((equipment) => equipment.id))
    const equipmentToAdd = filteredOfficeEquipment.filter(eq => 
      selectedFromTableSet.has(eq.id) && 
      !selectedEquipmentIds.has(eq.id)
    )
    
    if (equipmentToAdd.length === 0) {
      toast.showWarning('Selected equipment is already in the transfer list')
      return
    }

    setSelectedEquipment([...selectedEquipment, ...equipmentToAdd])
    
    // Clear table selection
    setSelectedFromTable([])
  }

  const handleRemoveEquipment = (equipmentId: string) => {
    setSelectedEquipment(selectedEquipment.filter(eq => eq.id !== equipmentId))
  }

  const handleEmployeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (employeeFormData.equipmentIds.length === 0) {
      toast.showWarning('Please select at least one equipment item')
      return
    }

    try {
      const results = await Promise.all(
        employeeFormData.equipmentIds.map((equipmentId) =>
          fetch('/api/transfers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              equipmentId,
              fromEmployeeId: employeeFormData.fromEmployeeId,
              toEmployeeId: employeeFormData.toEmployeeId,
              notes: employeeFormData.notes || null,
              relatedJiraTicket: showRequestTicket ? employeeFormData.relatedJiraTicket || null : null,
            }),
          })
        )
      )

      const allOk = results.every((res) => res.ok)
      if (allOk) {
        onOpenChange(false)
        resetForms()
        toast.showSuccess('Transfer created successfully')
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('equipmentChanged'))
        }
        if (onSuccess && typeof onSuccess === 'function') {
          try {
            await onSuccess()
          } catch (error) {
            console.error('Error in transfer success callback:', error)
            toast.showError('Transfer completed but failed to refresh data. Please refresh the page.')
          }
        } else {
          router.refresh()
        }
        return
      } else {
        const errors = await Promise.all(
          results.map((res) => {
            if (res.ok) return Promise.resolve(null)
            return res.json()
              .then((errorData) => errorData?.error || `HTTP ${res.status}: ${res.statusText}`)
              .catch(() => `HTTP ${res.status}: ${res.statusText}`)
          })
        )
        const errorMessages = errors.filter(Boolean).join(', ')
        toast.showError(errorMessages || 'Failed to create transfer')
      }
    } catch (error) {
      console.error('Failed to create transfer:', error)
      toast.showError('Failed to create transfer')
    }
  }

  const handleOfficeSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (selectedEquipment.length === 0) {
      toast.showWarning('Please select at least one equipment item')
      return
    }

    try {
      const results = await Promise.all(
        selectedEquipment.map((equipment) =>
          fetch('/api/transfers/office', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              equipmentId: equipment.id,
              fromOfficeId: officeFormData.fromOfficeId,
              toOfficeId: officeFormData.toOfficeId,
              notes: officeFormData.notes || null,
              relatedJiraTicket: showRequestTicket ? officeFormData.sdTicket || null : null,
            }),
          })
        )
      )

      const allOk = results.every((res) => res.ok)
      if (allOk) {
        onOpenChange(false)
        resetForms()
        toast.showSuccess('Transfer created successfully')
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('equipmentChanged'))
        }
        if (onSuccess && typeof onSuccess === 'function') {
          try {
            await onSuccess()
          } catch (error) {
            console.error('Error in transfer success callback:', error)
            toast.showError('Transfer completed but failed to refresh data. Please refresh the page.')
          }
        } else {
          router.refresh()
        }
        return
      } else {
        const errors = await Promise.all(
          results.map((res) => {
            if (res.ok) return Promise.resolve(null)
            return res.json()
              .then((errorData) => errorData?.error || `HTTP ${res.status}: ${res.statusText}`)
              .catch(() => `HTTP ${res.status}: ${res.statusText}`)
          })
        )
        const errorMessages = errors.filter(Boolean).join(', ')
        toast.showError(errorMessages || 'Failed to create transfer')
      }
    } catch (error) {
      console.error('Failed to create transfer:', error)
      toast.showError('Failed to create transfer')
    }
  }

  const handleEquipmentToggle = (equipmentId: string) => {
    setEmployeeFormData((prev) => ({
      ...prev,
      equipmentIds: prev.equipmentIds.includes(equipmentId)
        ? prev.equipmentIds.filter((id) => id !== equipmentId)
        : [...prev.equipmentIds, equipmentId],
    }))
  }

  const handleClose = (isOpen: boolean) => {
    onOpenChange(isOpen)
    if (!isOpen) {
      resetForms()
      setTransferType('employee')
    }
  }

  const selectedEmployeeEquipmentIds = new Set(employeeFormData.equipmentIds)
  const selectedOfficeEquipmentIds = new Set(selectedFromTable)

  return (
    <DetailSidePanel
      open={open}
      onOpenChange={handleClose}
      title="Transfer Equipment"
      description="Transfer equipment between employees or offices"
      size="workspace"
      contentClassName="px-3 py-3 sm:px-4 sm:py-4"
    >

        {/* Transfer Type Selector */}
        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant={transferType === 'employee' ? 'default' : 'outline'}
            onClick={() => {
              setTransferType('employee')
              resetForms()
            }}
            className="min-h-11 flex-1 justify-start whitespace-normal text-left sm:justify-center"
          >
            <Users className="h-4 w-4 mr-2" />
            From Employee to Employee
          </Button>
          <Button
            type="button"
            variant={transferType === 'office' ? 'default' : 'outline'}
            onClick={() => {
              setTransferType('office')
              resetForms()
            }}
            className="min-h-11 flex-1 justify-start whitespace-normal text-left sm:justify-center"
          >
            <Building2 className="h-4 w-4 mr-2" />
            From Office to Other Office
          </Button>
        </div>

        {transferType === 'employee' ? (
          <form onSubmit={handleEmployeeSubmit} className="space-y-4">
            {/* Row 1: From Employee, To Employee, Request Ticket */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {/* From Employee */}
              <div className="space-y-2">
                <Label htmlFor="fromEmployeeId">From Employee</Label>
                <SmartEmployeeLookup
                  value={employeeFormData.fromEmployeeId}
                  onChange={(employeeId) => setEmployeeFormData((previous) => ({ ...previous, fromEmployeeId: employeeId, equipmentIds: [] }))}
                  context="transfer-source-employee"
                  excludeId={employeeFormData.toEmployeeId || undefined}
                  placeholder="Select or search source employee…"
                />
              </div>

              {/* To Employee */}
              <div className="space-y-2">
                <Label htmlFor="toEmployeeId">To Employee</Label>
                <SmartEmployeeLookup
                  value={employeeFormData.toEmployeeId}
                  onChange={(employeeId) => setEmployeeFormData((previous) => ({ ...previous, toEmployeeId: employeeId }))}
                  context="transfer-destination-employee"
                  excludeId={employeeFormData.fromEmployeeId || undefined}
                  placeholder="Select or search destination employee…"
                />
              </div>

              {showRequestTicket && (
                <div className="space-y-2">
                  <Label htmlFor="relatedJiraTicket">Request Ticket</Label>
                  <Input
                    id="relatedJiraTicket"
                    value={employeeFormData.relatedJiraTicket}
                    onChange={(e) => setEmployeeFormData({ ...employeeFormData, relatedJiraTicket: formatTicketInputWithFormat(e.target.value, ticketSettings?.requestFormat || 'REQ-XXXX') })}
                    placeholder={ticketSettings?.requestFormat || 'REQ-XXXX'}
                  />
                </div>
              )}
            </div>

            {/* Equipment Selection Section */}
            <div className="space-y-4 border-t pt-4">
              <Label className="text-sm font-semibold">Equipment Selection</Label>
              <div className="space-y-2">
                <Label className="text-sm">Available Equipment (Select Multiple)</Label>
                {!employeeFormData.fromEmployeeId ? (
                  <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
                    Please select a source employee first
                  </div>
                ) : availableEquipmentForEmployee.length === 0 ? (
                  <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
                    This employee has no assigned equipment
                  </div>
                ) : (
                  <div className="max-h-96 space-y-1.5 overflow-y-auto rounded-lg border bg-muted/20 p-3">
                    {availableEquipmentForEmployee.map((eq) => {
                      const isSelected = selectedEmployeeEquipmentIds.has(eq.id)
                      return (
                        <button
                          type="button"
                          key={eq.id}
                          aria-label={`Select ${eq.equipmentType.name}${eq.serialNumber ? ` serial ${eq.serialNumber}` : ''}`}
                          aria-pressed={isSelected}
                          className={`flex w-full items-center gap-2.5 rounded border p-2 text-left transition-colors hover:bg-muted/50 ${isSelected ? 'border-primary/40 bg-primary/5' : 'bg-background'}`}
                          onClick={() => handleEquipmentToggle(eq.id)}
                        >
                          <div className={`flex h-4 w-4 items-center justify-center rounded border ${isSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>
                            {isSelected && <Check className="h-3 w-3" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{eq.equipmentType.name}</div>
                            {eq.serialNumber && (
                              <div className="font-mono text-xs text-muted-foreground">
                                S/N: {eq.serialNumber}
                              </div>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
                {employeeFormData.equipmentIds.length > 0 && (
                  <div className="text-sm text-muted-foreground">
                    {employeeFormData.equipmentIds.length} of {availableEquipmentForEmployee.length} selected
                  </div>
                )}
              </div>

              {/* Notes */}
              <div className="space-y-2">
                <Label htmlFor="notes">Notes (optional)</Label>
                <Textarea
                  id="notes"
                  value={employeeFormData.notes}
                  onChange={(e) => setEmployeeFormData({ ...employeeFormData, notes: e.target.value })}
                  rows={4}
                  placeholder="Add any additional notes..."
                />
              </div>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  !employeeFormData.fromEmployeeId ||
                  !employeeFormData.toEmployeeId ||
                  employeeFormData.equipmentIds.length === 0
                }
              >
                Transfer {employeeFormData.equipmentIds.length > 0 && `(${employeeFormData.equipmentIds.length})`}
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleOfficeSubmit} className="space-y-4">
            {/* Row 1: From Office, To Office, Request Ticket */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="fromOfficeId">From Office</Label>
                <Select
                  id="fromOfficeId"
                  aria-label="From office"
                  className="h-10"
                  value={officeFormData.fromOfficeId}
                  onChange={(e) => {
                    setOfficeFormData({
                      ...officeFormData,
                      fromOfficeId: e.target.value,
                      category: '',
                      typeName: '',
                      configId: '',
                    })
                    setQuickSelectedEquipment(null)
                    setQuickSelectionQuery('')
                    setSelectedFromTable([])
                  }}
                >
                  <option value="">Select office</option>
                  {offices.map((office) => (
                    <option key={office.id} value={office.id}>
                      {office.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="toOfficeId">To Office</Label>
                <Select
                  id="toOfficeId"
                  aria-label="To office"
                  className="h-10"
                  value={officeFormData.toOfficeId}
                  onChange={(e) => setOfficeFormData({ ...officeFormData, toOfficeId: e.target.value })}
                >
                  <option value="">Select office</option>
                  {offices.map((office) => (
                    <option key={office.id} value={office.id}>
                      {office.name}
                    </option>
                  ))}
                </Select>
              </div>

              {showRequestTicket && (
                <div className="space-y-2">
                  <Label htmlFor="sdTicket">Request Ticket</Label>
                  <Input
                    id="sdTicket"
                    value={officeFormData.sdTicket}
                    onChange={(e) => setOfficeFormData({ ...officeFormData, sdTicket: formatTicketInputWithFormat(e.target.value, ticketSettings?.requestFormat || 'REQ-XXXX') })}
                    placeholder={ticketSettings?.requestFormat || 'REQ-XXXX'}
                  />
                </div>
              )}
            </div>

            {/* Equipment Selection Section */}
            <div className="space-y-4 border-t pt-4">
              <Label className="text-sm font-semibold">Equipment Selection</Label>
              
              {/* Quick selection searches identifiers and fills the filters below. */}
              <div className="space-y-2">
                <Label htmlFor="officeEquipmentQuickSelection">Quick Selection</Label>
                <SearchableCombobox
                  id="officeEquipmentQuickSelection"
                  value={quickSelectedEquipment?.id || ''}
                  options={quickSelectionOptions}
                  onChange={(value) => handleQuickSelection(String(value))}
                  ariaLabel="Quick select equipment by asset tag, serial number, or IMEI"
                  placeholder="Search and select equipment"
                  searchPlaceholder="Search asset tag, serial number, or IMEI…"
                  emptyText={deferredQuickSelectionQuery.length < 2 ? 'Enter at least 2 characters' : 'No transferable equipment found in this office'}
                  loading={quickSelectionLoading}
                  filterOptions={false}
                  searchValue={quickSelectionQuery}
                  onSearchValueChange={setQuickSelectionQuery}
                  disabled={!officeFormData.fromOfficeId}
                />
                <p className="text-xs text-muted-foreground">Selecting a result fills Category, Type, and Config and checks it in Available Equipment.</p>
              </div>

              {/* Filter Row: Category, Type, Config */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="category">Category *</Label>
                  <Select
                    id="category"
                    aria-label="Equipment category"
                    className="h-10"
                    value={officeFormData.category}
                    onChange={(e) => setOfficeFormData({ 
                      ...officeFormData, 
                      category: e.target.value,
                      typeName: '',
                      configId: '',
                    })}
                    disabled={!officeFormData.fromOfficeId}
                    required
                  >
                    <option value="">Select category</option>
                    {officeCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="typeName">Type *</Label>
                  <Select
                    id="typeName"
                    aria-label="Equipment type"
                    className="h-10"
                    value={officeFormData.typeName}
                    onChange={(e) => setOfficeFormData({ 
                      ...officeFormData, 
                      typeName: e.target.value,
                      configId: '',
                    })}
                    disabled={!officeFormData.fromOfficeId || !officeFormData.category}
                    required
                  >
                    <option value="">Select type</option>
                    {uniqueTypeNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="configId">Config</Label>
                  <Select
                    id="configId"
                    aria-label="Equipment configuration"
                    className="h-10"
                    value={officeFormData.configId}
                    onChange={(e) => setOfficeFormData({ ...officeFormData, configId: e.target.value })}
                    disabled={!officeFormData.typeName}
                  >
                    <option value="all">All Configs</option>
                    {availableConfigurations.map((config) => {
                      const specs: string[] = []
                      if (config.defaultCpu) specs.push(config.defaultCpu)
                      if (config.defaultRam) specs.push(config.defaultRam)
                      if (config.defaultStorage) specs.push(config.defaultStorage)
                      if (config.defaultGpu) specs.push(config.defaultGpu)
                      const displayName = specs.length > 0 ? `${config.name} (${specs.join('/')})` : config.name
                      return (
                        <option key={config.id} value={config.id}>
                          {displayName}
                        </option>
                      )
                    })}
                    {availableConfigurations.some(c => c.isCustom) && (
                      <option value="custom">Custom</option>
                    )}
                  </Select>
                </div>

              </div>

              {/* Equipment Table */}
              {filteredOfficeEquipment.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <Label className="text-sm font-semibold">
                      Available Equipment ({filteredOfficeEquipment.length} item{filteredOfficeEquipment.length !== 1 ? 's' : ''})
                    </Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSelectAllFromTable}
                      className="text-xs"
                    >
                      {selectedFromTable.length === filteredOfficeEquipment.length && filteredOfficeEquipment.length > 0 ? 'Deselect All' : 'Select All'}
                    </Button>
                  </div>
                  <div className="space-y-2 md:hidden">
                    {filteredOfficeEquipment.map((eq) => {
                      const specs = getSpecsDisplay(eq)
                      const isSelected = selectedOfficeEquipmentIds.has(eq.id)
                      return (
                        <button
                          key={eq.id}
                          type="button"
                          aria-label={`Select ${eq.equipmentType.name}${eq.serialNumber ? ` serial ${eq.serialNumber}` : ''}`}
                          aria-pressed={isSelected}
                          className={`w-full rounded-lg border p-3 text-left transition-colors ${
                            isSelected ? 'border-primary/40 bg-primary/5' : 'bg-background hover:bg-muted/50'
                          }`}
                          onClick={() => handleToggleEquipmentFromTable(eq.id)}
                        >
                          <div className="flex items-start gap-3">
                            <div className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                              isSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                            }`}>
                              {isSelected && <Check className="h-3.5 w-3.5" />}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium">{eq.equipmentType.name}</div>
                                  <div className="text-xs text-muted-foreground">{eq.equipmentType.category}</div>
                                </div>
                                <DetailPill variant={getEquipmentStatusPillVariant(eq.status)}>
                                  {eq.status === 'IN_STOCK' ? 'In Stock' : eq.status === 'RETIRED' ? 'Retired' : eq.status}
                                </DetailPill>
                              </div>
                              {specs && (
                                <div className="break-words text-xs text-muted-foreground">{specs}</div>
                              )}
                              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                <span className="font-mono">S/N: {eq.serialNumber || '-'}</span>
                                {eq.imei && <span className="font-mono">IMEI: {eq.imei}</span>}
                              </div>
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                  <div className="hidden max-h-96 overflow-y-auto rounded-lg border md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-12">
                            <div className="flex items-center justify-center">
                              <input
                                type="checkbox"
                                aria-label="Select all office equipment"
                                checked={selectedFromTable.length === filteredOfficeEquipment.length && filteredOfficeEquipment.length > 0}
                                onChange={handleSelectAllFromTable}
                                className="h-4 w-4 rounded border-gray-300 cursor-pointer"
                              />
                            </div>
                          </TableHead>
                          <TableHead>Equipment</TableHead>
                          <TableHead>Specs</TableHead>
                          <TableHead>Serial Number</TableHead>
                          {(officeFormData.category === 'Phones' || officeFormData.category === 'Phone' || 
                            filteredOfficeEquipment.some(eq => eq.equipmentType.category === 'Phones' || eq.equipmentType.category === 'Phone')) && (
                            <TableHead>IMEI</TableHead>
                          )}
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredOfficeEquipment.map((eq) => {
                          const specs = getSpecsDisplay(eq)
                          const isPhone = eq.equipmentType.category === 'Phones' || eq.equipmentType.category === 'Phone'
                          const isSelected = selectedOfficeEquipmentIds.has(eq.id)
                          return (
                            <TableRow
                              key={eq.id}
                              className={`cursor-pointer ${isSelected ? 'bg-muted/50' : ''}`}
                              onClick={() => handleToggleEquipmentFromTable(eq.id)}
                            >
                              <TableCell>
                                <div className="flex items-center justify-center">
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${eq.equipmentType.name}`}
                                    checked={isSelected}
                                    onChange={() => handleToggleEquipmentFromTable(eq.id)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="h-4 w-4 rounded border-gray-300 cursor-pointer"
                                  />
                                </div>
                              </TableCell>
                              <TableCell className="font-medium">{eq.equipmentType.name}</TableCell>
                              <TableCell className="text-sm text-muted-foreground">
                                {specs || '-'}
                              </TableCell>
                              <TableCell className="font-mono text-sm">
                                {eq.serialNumber || '-'}
                              </TableCell>
                              {isPhone && (
                                <TableCell className="font-mono text-sm">
                                  {eq.imei || '-'}
                                </TableCell>
                              )}
                              <TableCell>
                                <DetailPill variant={getEquipmentStatusPillVariant(eq.status)}>
                                  {eq.status === 'IN_STOCK' ? 'In Stock' : eq.status === 'RETIRED' ? 'Retired' : eq.status}
                                </DetailPill>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-sm text-muted-foreground">
                      {selectedFromTable.length} of {filteredOfficeEquipment.length} selected
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleAddEquipmentToTransfer}
                      disabled={selectedFromTable.length === 0 || !officeFormData.fromOfficeId}
                      className="flex items-center justify-center gap-2 sm:justify-start"
                    >
                      <Plus className="h-4 w-4" />
                      Add Selected ({selectedFromTable.length}) to Transfer
                    </Button>
                  </div>
                </div>
              )}

              {filteredOfficeEquipment.length === 0 && officeFormData.fromOfficeId && (
                <div className="text-sm text-muted-foreground p-4 border rounded-lg bg-muted/20 text-center">
                  {!officeFormData.category || !officeFormData.typeName 
                    ? 'Please select a Category and Type to view available equipment.'
                    : 'No equipment matches your filters. Try adjusting config or serial search.'}
                </div>
              )}

              {/* Selected Equipment List */}
              {selectedEquipment.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-sm font-semibold">Selected Equipment ({selectedEquipment.length})</Label>
                  <div className="border rounded-lg p-3 max-h-60 overflow-y-auto space-y-2 bg-muted/20">
                    {selectedEquipment.map((eq) => {
                      const specs = getSpecsDisplay(eq)
                      return (
                        <div
                          key={eq.id}
                          className="flex items-start justify-between gap-3 rounded border bg-background p-2 hover:bg-muted/50"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate">{eq.equipmentType.name}</div>
                            {specs && (
                              <div className="text-xs text-muted-foreground">{specs}</div>
                            )}
                            {eq.serialNumber && (
                              <div className="text-xs text-muted-foreground font-mono">
                                S/N: {eq.serialNumber}
                              </div>
                            )}
                            {eq.imei && (
                              <div className="text-xs text-muted-foreground font-mono">
                                IMEI: {eq.imei}
                              </div>
                            )}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRemoveEquipment(eq.id)}
                            className="ml-2"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Notes */}
            <div className="space-y-2">
              <Label htmlFor="notes">Notes (optional)</Label>
              <Textarea
                id="notes"
                value={officeFormData.notes}
                onChange={(e) => setOfficeFormData({ ...officeFormData, notes: e.target.value })}
                rows={4}
                placeholder="Add any additional notes..."
              />
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  !officeFormData.fromOfficeId ||
                  !officeFormData.toOfficeId ||
                  selectedEquipment.length === 0
                }
              >
                Transfer {selectedEquipment.length > 0 && `(${selectedEquipment.length})`}
              </Button>
            </div>
          </form>
        )}
    </DetailSidePanel>
  )
}

export function TransferEquipmentDialogGlobal(props: TransferEquipmentDialogGlobalProps) {
  return useTransferEquipmentDialogGlobal(props)
}
