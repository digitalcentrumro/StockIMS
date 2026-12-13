'use client'

import { useState, useMemo, useCallback, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { PencilSimple, Plus, Trash, X } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { useSmartDefaults } from '@/lib/hooks/use-smart-defaults'
import { isCustomValue } from '@/lib/equipment-specs'
import { useTicketSettings } from '@/lib/hooks/use-jira-config'
import { isTicketFieldEnabled } from '@/lib/ticket-settings'
import { formatTicketInputWithFormat } from '@/lib/utils/validation'
import { useCostSettings } from '@/lib/hooks/use-cost-settings'
import { AssetTagLabel } from '@/components/inventory/asset-tag-field'

// Standard categories that should always be available (using plural forms).
// Accessories are managed in their own inventory module, not as equipment.
const STANDARD_CATEGORIES = ['Laptops', 'Phones', 'Monitors', 'Workstations', 'Printers & Scanners']

const createLocalEntryId = () => `${Date.now()}-${Math.random()}`

const Edit = PencilSimple
const Trash2 = Trash

interface EquipmentType {
  id: string
  name: string
  category: string
  isCustom: boolean
  defaultCpu: string | null
  defaultRam: string | null
  defaultStorage: string | null
  defaultGpu: string | null
}

interface Office {
  id: string
  name: string
}

interface EquipmentSpec {
  id: string
  type: 'CPU' | 'RAM' | 'STORAGE' | 'GPU'
  value: string
  order: number
}

interface AddEquipmentDialogGlobalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialData?: {
    officeId?: string
    equipmentTypeId?: string
    purchaseTicket?: string
  }
  onSuccess?: (createdEquipmentIds?: string[]) => void
}

function useAddEquipmentDialogGlobal({ open, onOpenChange, initialData, onSuccess}: AddEquipmentDialogGlobalProps) {
  const costSettings = useCostSettings()
  const toast = useToast()
  const router = useRouter()
  const { getDefaultOffice, setLastUsedOffice, sortEquipmentTypesByRecent, trackEquipmentType } = useSmartDefaults()
  const { settings: ticketSettings } = useTicketSettings()
  const { data: equipmentTypes = [] } = useQuery<EquipmentType[]>({
    queryKey: ['equipment-types'],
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
  const { data: offices = [] } = useQuery<Office[]>({
    queryKey: ['offices'],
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
  const { data: equipmentSpecs = [] } = useQuery<EquipmentSpec[]>({
    queryKey: ['equipment-specs'],
    enabled: open,
    queryFn: async () => {
      const res = await fetch('/api/equipment-specs')
      if (!res.ok) {
        throw new Error('Failed to fetch equipment specs')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
  })
  const { data: equipmentCategories = [] } = useQuery<Array<{ id: string; name: string; assignmentType: string; requiresSerialNumber: boolean; requiresImei: boolean }>>({
    queryKey: ['equipment-categories'],
    enabled: open,
    queryFn: async () => {
      const res = await fetch('/api/equipment-categories')
      if (!res.ok) {
        throw new Error('Failed to fetch equipment categories')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
  })
  const [showCustomInputs, setShowCustomInputs] = useState({
    cpu: false,
    ram: false,
    storage: false,
    gpu: false,
    customCpu: false,
    customRam: false,
    customStorage: false,
    customGpu: false,
  })
  const defaultFormData = useMemo(() => ({
    purchaseTicket: initialData?.purchaseTicket || '',
    category: '',
    equipmentTypeId: initialData?.equipmentTypeId || '',
    officeId: initialData?.officeId || getDefaultOffice() || '',
    quantity: 1,
    serialNumber: '',
    imei: '',
    cpu: '',
    ram: '',
    storage: '',
    gpu: '',
    customCpu: '',
    customRam: '',
    customStorage: '',
    customGpu: '',
    supplier: '',
    purchaseCost: '',
    currency: 'EUR',
  }), [getDefaultOffice, initialData?.equipmentTypeId, initialData?.officeId, initialData?.purchaseTicket])
  const [formDataDraft, setFormDataDraft] = useState<typeof defaultFormData | null>(null)
  const formData = formDataDraft ?? defaultFormData
  const setFormData = useCallback((nextFormData: typeof defaultFormData | ((previous: typeof defaultFormData) => typeof defaultFormData)) => {
    setFormDataDraft(typeof nextFormData === 'function' ? nextFormData(formData) : nextFormData)
  }, [formData]) // eslint-disable-line react-doctor/exhaustive-deps

  const [selectedEquipmentTypeName, setSelectedEquipmentTypeName] = useState('')
  const [selectedConfigId, setSelectedConfigId] = useState('')
  const [adding, setAdding] = useState(false)
  const [documents, setDocuments] = useState<File[]>([])
  const [mode, setMode] = useState<'single' | 'multiple' | null>('multiple')
  const showPurchaseTicket = isTicketFieldEnabled(ticketSettings, 'purchase.addEquipment')
  const [multipleEntries, setMultipleEntries] = useState<Array<{
    id: string
    category: string
    typeName: string
    configId: string
    configDisplay: string
    quantity: number
    equipmentTypeId: string | null
    cpu?: string
    ram?: string
    storage?: string
    gpu?: string
  }>>([])
  const [unitDrafts, setUnitDrafts] = useState<Array<{ id: string; entryId: string; typeName: string; category: string; equipmentTypeId: string; assetTag: string; serialNumber: string; imei: string; requiresSerialNumber: boolean; requiresImei: boolean }>>([])
  const [addEntryDialogOpen, setAddEntryDialogOpen] = useState(true)
  const [entryFormData, setEntryFormData] = useState({
    category: '',
    typeName: '',
    configId: '',
    quantity: 1,
    cpu: '',
    ram: '',
    storage: '',
    gpu: '',
  })
  const [entryShowCustomInputs, setEntryShowCustomInputs] = useState({
    cpu: false,
    ram: false,
    storage: false,
    gpu: false,
  })

  const uploadDocuments = useCallback(async (equipmentIds: string[]) => {
    if (documents.length === 0 || equipmentIds.length === 0) return
    const body = new FormData()
    documents.forEach((file) => body.append('files', file))
    const sourceResponse = await fetch(`/api/equipment/${equipmentIds[0]}/invoices`, { method: 'POST', body })
    let sharedResponse: Response | null = null
    if (sourceResponse.ok && equipmentIds.length > 1) {
      sharedResponse = await fetch('/api/equipment/batch-invoices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceEquipmentId: equipmentIds[0], equipmentIds: equipmentIds.slice(1) }) })
    }
    if (!sourceResponse.ok || (sharedResponse && !sharedResponse.ok)) {
      toast.showWarning('Equipment was created, but one or more documents could not be uploaded.')
    }
  }, [documents, toast])

  // Helper function to get display name with configuration for equipment types with same name
  const getEquipmentTypeDisplayName = useCallback((type: EquipmentType) => {
    const specs: string[] = []
    if (type.defaultCpu) specs.push(type.defaultCpu)
    if (type.defaultRam) specs.push(type.defaultRam)
    if (type.defaultStorage) specs.push(type.defaultStorage)
    if (type.defaultGpu) specs.push(type.defaultGpu)
    
    // Check if there are other equipment types with the same name
    const sameNameTypes = equipmentTypes.filter(t => t.name === type.name && t.id !== type.id)
    if (sameNameTypes.length > 0 && specs.length > 0) {
      return `${type.name} (${specs.join('/')})`
    }
    return type.name
  }, [equipmentTypes])

  // Get unique categories from the equipment categories API. Office-assigned
  // equipment must remain selectable here so it can be stocked and then
  // automatically assigned to the selected office after creation.
  const categories = useMemo(() => {
    const categoriesFromAPI = equipmentCategories
      .flatMap(cat => cat.name ? [cat.name] : [])
    // Also include categories from equipment types as fallback (in case API doesn't have all)
    const categoriesFromTypes = equipmentTypes
      .flatMap(t => t.category ? [t.category] : []) // Filter out null/undefined
    // Combine API categories (prioritized) with types and safe fallbacks.
    const allCategories = new Set([
      ...categoriesFromAPI, // API categories first (should have correct plural names)
      ...categoriesFromTypes, // Fallback to types
      ...STANDARD_CATEGORIES, // Final fallback
    ])
    return Array.from(allCategories)
      .filter(Boolean)
      .sort()
  }, [equipmentTypes, equipmentCategories])
  
  // Filter equipment types by the selected category and sort by recent usage.
  const filteredEquipmentTypes = useMemo(() => {
    let filtered = equipmentTypes
    if (formData.category) {
      filtered = filtered.filter(t => t.category === formData.category)
    }
    return sortEquipmentTypesByRecent(filtered)
    // eslint-disable-next-line react-doctor/exhaustive-deps
  }, [equipmentTypes, formData.category, sortEquipmentTypesByRecent])

  // Get unique equipment type names (grouped by name)
  const uniqueEquipmentTypeNames = useMemo(() => {
    const names = new Set(filteredEquipmentTypes.map(t => t.name))
    return Array.from(names).sort()
  }, [filteredEquipmentTypes])

  // Get configurations for selected equipment type name
  const availableConfigurations = useMemo(() => {
    if (!selectedEquipmentTypeName) return []
    return filteredEquipmentTypes.reduce<Array<{
      id: string
      name: string
      specs: string
      type: EquipmentType
    }>>((configs, type) => {
        if (type.name !== selectedEquipmentTypeName) {
          return configs
        }

        const specs: string[] = []
        if (type.defaultCpu) specs.push(type.defaultCpu)
        if (type.defaultRam) specs.push(type.defaultRam)
        if (type.defaultStorage) specs.push(type.defaultStorage)
        if (type.defaultGpu) specs.push(type.defaultGpu)
        configs.push({
          id: type.id,
          name: type.name,
          specs: specs.length > 0 ? specs.join('/') : 'Default',
          type: type,
        })
        return configs
      }, [])
  }, [filteredEquipmentTypes, selectedEquipmentTypeName])

  // Check if the selected equipment type has any Custom configurations
  const hasCustomConfigurations = useMemo(() => {
    if (!selectedEquipmentTypeName) return false
    return filteredEquipmentTypes
      .filter(t => t.name === selectedEquipmentTypeName)
      .some(t => t.isCustom === true)
  }, [filteredEquipmentTypes, selectedEquipmentTypeName])

  // Check if "Custom" config is selected
  const isCustomConfigSelected = selectedConfigId === 'custom'

  const getSpecOptions = (type: 'CPU' | 'RAM' | 'STORAGE' | 'GPU'): string[] => {
    return equipmentSpecs
      .filter(s => s.type === type)
      .sort((a, b) => a.order - b.order)
      .map(s => s.value)
  }

  const handleAddEquipment = async () => {
    if (!formData.category) {
      toast.showWarning('Please select category')
      return
    }
    if (!selectedEquipmentTypeName) {
      toast.showWarning('Please select type')
      return
    }
    // Only require config selection if this is a Custom equipment type
    if (hasCustomConfigurations) {
      if (!selectedConfigId) {
        toast.showWarning('Please select config')
        return
      }
      // If custom config is selected, equipmentTypeId will be empty, which is fine
      // If pre-defined config is selected, equipmentTypeId must be set
      if (selectedConfigId !== 'custom' && !formData.equipmentTypeId) {
        toast.showWarning('Please select config')
        return
      }
    } else {
      // For Standard equipment, ensure equipmentTypeId is set
      if (!formData.equipmentTypeId) {
        toast.showWarning('Please select equipment type')
        return
      }
    }
    if (!formData.officeId) {
      toast.showWarning('Please select office')
      return
    }
    
    // For custom config, we need to validate that specs are filled
    if (selectedConfigId === 'custom') {
      const category = formData.category
      if (category === 'Laptops' || category === 'Laptop' || category === 'Workstations' || category === 'Workstation') {
        if (!formData.cpu && !formData.customCpu) {
          toast.showWarning('Please select CPU')
          return
        }
        if (!formData.ram && !formData.customRam) {
          toast.showWarning('Please select RAM')
          return
        }
        if (!formData.storage && !formData.customStorage) {
          toast.showWarning('Please select Storage')
          return
        }
      }
    }
    
    // Validate required fields for Phone category
    const selectedType = filteredEquipmentTypes.find(t => t.id === formData.equipmentTypeId)
    if (selectedType?.category === 'Phones' || selectedType?.category === 'Phone') {
      if (!formData.storage?.trim()) {
        toast.showWarning('Storage is required for Phone equipment')
        return
      }
      if (formData.quantity === 1 && !formData.imei?.trim()) {
        toast.showWarning('IMEI is required for Phone equipment when quantity is 1')
        return
      }
    }

    setAdding(true)
    try {
      const selectedType = filteredEquipmentTypes.find(t => t.id === formData.equipmentTypeId)
      const payload: any = {
        equipmentTypeId: selectedConfigId === 'custom' ? null : formData.equipmentTypeId,
        officeId: formData.officeId,
        quantity: formData.quantity,
        purchaseTicket: formData.purchaseTicket || null,
        supplier: formData.supplier.trim() || null,
        purchaseCost: formData.purchaseCost ? Number(formData.purchaseCost) : null,
        currency: formData.purchaseCost ? formData.currency : null,
      }

      // Add specs based on config selection
      if (selectedConfigId === 'custom') {
        // Custom config - use the specs fields directly
        const category = formData.category
        if (category === 'Laptops' || category === 'Laptop' || category === 'Workstations' || category === 'Workstation') {
          payload.cpu = formData.cpu || null
          payload.ram = formData.ram || null
          payload.storage = formData.storage || null
          payload.gpu = formData.gpu || null
        } else if (category === 'Phones' || category === 'Phone') {
          payload.storage = formData.storage || null
          if (formData.quantity === 1) {
            payload.imei = formData.imei || null
          }
        }
      } else {
        // Pre-defined config - use the equipment type's default specs
        if (selectedType?.isCustom || selectedType?.category === 'Workstations' || selectedType?.category === 'Workstation') {
          payload.customCpu = selectedType.defaultCpu || null
          payload.customRam = selectedType.defaultRam || null
          payload.customStorage = selectedType.defaultStorage || null
          payload.customGpu = selectedType.defaultGpu || null
        } else if (selectedType?.category === 'Laptops' || selectedType?.category === 'Laptop' || selectedType?.category === 'Workstations' || selectedType?.category === 'Workstation') {
          payload.cpu = selectedType.defaultCpu || null
          payload.ram = selectedType.defaultRam || null
          payload.storage = selectedType.defaultStorage || null
          payload.gpu = selectedType.defaultGpu || null
        } else if (selectedType?.category === 'Phones' || selectedType?.category === 'Phone') {
          payload.storage = selectedType.defaultStorage || null
          if (formData.quantity === 1) {
            payload.imei = formData.imei || null
          }
        }
      }

      const res = await fetch('/api/equipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (res.ok) {
        const responseData = await res.json()
        // Track equipment type usage
        if (formData.equipmentTypeId) {
          trackEquipmentType(formData.equipmentTypeId)
        }
        
        // Check if this is an OFFICE category - if so, automatically assign to office
        const selectedType = filteredEquipmentTypes.find(t => t.id === formData.equipmentTypeId)
        const categoryObj = equipmentCategories.find(c => c.name === selectedType?.category)
        const equipmentIds = responseData.equipmentIds || (responseData.id ? [responseData.id] : [])
        await uploadDocuments(equipmentIds)
        
        if (categoryObj?.assignmentType === 'OFFICE' && formData.officeId && equipmentIds.length > 0) {
          // Automatically assign to office
          try {
            const assignmentPromises = equipmentIds.map((equipmentId: string) =>
              fetch('/api/office-equipment-assignments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  equipmentId,
                  officeId: formData.officeId,
                   purchaseTicket: formData.purchaseTicket || null,
                   requestTicket: null,
                   notes: null,
                   initialBatchCreation: true,
                }),
              })
            )
            
            await Promise.all(assignmentPromises)
            toast.showSuccess('Equipment added and assigned to office successfully')
          } catch (error) {
            console.error('Failed to assign equipment to office:', error)
            toast.showSuccess('Equipment added successfully, but failed to assign to office')
          }
        } else {
          toast.showSuccess('Equipment added successfully')
        }
        
        handleDialogOpenChange(false)
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('equipmentChanged'))
        }
        // Call success callback if provided, passing equipment IDs
        if (onSuccess && typeof onSuccess === 'function') {
          try {
            onSuccess(equipmentIds)
          } catch (error) {
            console.error('Error in add equipment success callback:', error)
          }
        } else {
          // Fallback to router refresh if no callback
          router.refresh()
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to add equipment')
      }
    } catch (error) {
      console.error('Failed to add equipment:', error)
      toast.showError('Failed to add equipment')
    } finally {
      setAdding(false)
    }
  }

  const resetDialogState = () => {
    setFormDataDraft(null)
    setSelectedEquipmentTypeName('')
    setSelectedConfigId('')
    setMode('multiple')
    setMultipleEntries([])
    setUnitDrafts([])
    setDocuments([])
    setAddEntryDialogOpen(false)
    setEntryFormData({
      category: '',
      typeName: '',
      configId: '',
      quantity: 1,
      cpu: '',
      ram: '',
      storage: '',
      gpu: '',
    })
    setEntryShowCustomInputs({
      cpu: false,
      ram: false,
      storage: false,
      gpu: false,
    })
    setShowCustomInputs({
      cpu: false,
      ram: false,
      storage: false,
      gpu: false,
      customCpu: false,
      customRam: false,
      customStorage: false,
      customGpu: false,
    })
  }

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetDialogState()
    }
    onOpenChange(nextOpen)
  }

  const handleAddMultipleEquipment = async () => {
    if (!formData.officeId) {
      toast.showWarning('Please select office')
      return
    }
    if (multipleEntries.length === 0) {
      toast.showWarning('Please add at least one equipment entry')
      return
    }
    if (unitDrafts.length === 0 || unitDrafts.some((unit) => !unit.assetTag.trim() || (unit.requiresSerialNumber && !unit.serialNumber.trim()) || (unit.requiresImei && !unit.imei.trim()))) {
      toast.showWarning('Complete all required Asset Tag, Serial Number, and IMEI fields before adding equipment')
      return
    }
    if (new Set(unitDrafts.map((unit) => unit.assetTag.trim().toLowerCase())).size !== unitDrafts.length) {
      toast.showWarning('Asset tags must be unique within the batch')
      return
    }

    setAdding(true)
    try {
      const equipmentTypeById = new Map(filteredEquipmentTypes.map(type => [type.id, type]))
      const categoryByName = new Map(equipmentCategories.map(category => [category.name, category]))
      const entryPayloads: Array<{ entry: typeof multipleEntries[number]; payload: any }> = []

      // Process each entry
      for (const entry of multipleEntries) {
        const units = unitDrafts.filter((unit) => unit.entryId === entry.id)
        if (units.length === 0) continue
        const payload: any = {
          equipmentTypeId: entry.configId === 'custom' ? null : entry.equipmentTypeId,
          officeId: formData.officeId,
          quantity: units.length,
          units: units.map((unit) => ({ assetTag: unit.assetTag.trim(), serialNumber: unit.serialNumber.trim() || null, imei: unit.imei.trim() || null })),
          purchaseTicket: formData.purchaseTicket || null,
          supplier: formData.supplier.trim() || null,
          purchaseCost: formData.purchaseCost ? Number(formData.purchaseCost) : null,
          currency: formData.purchaseCost ? formData.currency : null,
        }

        if (entry.configId === 'custom') {
          // Custom config - use specs from entry
          if (entry.category === 'Laptops' || entry.category === 'Laptop' || entry.category === 'Workstations' || entry.category === 'Workstation') {
            payload.cpu = entry.cpu || null
            payload.ram = entry.ram || null
            payload.storage = entry.storage || null
            payload.gpu = entry.gpu || null
          } else if (entry.category === 'Phones' || entry.category === 'Phone') {
            payload.storage = entry.storage || null
          }
        } else {
          // Pre-defined config - use specs from equipment type
          const selectedType = entry.equipmentTypeId ? equipmentTypeById.get(entry.equipmentTypeId) : undefined
          if (!selectedType) {
            toast.showWarning(`Equipment type not found for ${entry.typeName}`)
            continue
          }

          // Add specs based on equipment type
          if (selectedType.isCustom || selectedType.category === 'Workstations' || selectedType.category === 'Workstation') {
            payload.customCpu = selectedType.defaultCpu || null
            payload.customRam = selectedType.defaultRam || null
            payload.customStorage = selectedType.defaultStorage || null
            payload.customGpu = selectedType.defaultGpu || null
          } else if (selectedType.category === 'Laptops' || selectedType.category === 'Laptop' || selectedType.category === 'Workstations' || selectedType.category === 'Workstation') {
            payload.cpu = selectedType.defaultCpu || null
            payload.ram = selectedType.defaultRam || null
            payload.storage = selectedType.defaultStorage || null
            payload.gpu = selectedType.defaultGpu || null
          } else if (selectedType.category === 'Phones' || selectedType.category === 'Phone') {
            payload.storage = selectedType.defaultStorage || null
          }
        }

        entryPayloads.push({ entry, payload })
      }

      const addResults = await Promise.all(
        entryPayloads.map(({ entry, payload }) =>
          fetch('/api/equipment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
            .then((res) => {
              if (!res.ok) {
                return res.json()
                  .then((error) => ({
                    equipmentIds: [] as string[],
                    error: `Failed to add ${entry.typeName}: ${error.error || 'Unknown error'}`,
                  }))
                  .catch(() => ({
                    equipmentIds: [] as string[],
                    error: `Failed to add ${entry.typeName}: Unknown error`,
                  }))
              }

              return res.json().then((responseData) => {
                const equipmentIds = responseData.equipmentIds || (responseData.id ? [responseData.id] : [])

                // Track equipment type usage
                if (entry.equipmentTypeId) {
                  trackEquipmentType(entry.equipmentTypeId)
                }

                // Check if this is an OFFICE category - if so, automatically assign to office
                const categoryObj = categoryByName.get(entry.category)
                const assignmentPromise = categoryObj?.assignmentType === 'OFFICE' && formData.officeId && equipmentIds.length > 0
                  ? Promise.all(
                      equipmentIds.map((equipmentId: string) =>
                        fetch('/api/office-equipment-assignments', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            equipmentId,
                            officeId: formData.officeId,
                            purchaseTicket: formData.purchaseTicket || null,
                            requestTicket: null,
                            notes: null,
                            initialBatchCreation: true,
                          }),
                        })
                      )
                    ).catch((error) => {
                      console.error('Failed to assign equipment to office:', error)
                    })
                  : Promise.resolve()

                return assignmentPromise.then(() => ({
                  equipmentIds,
                  error: null as string | null,
                }))
              })
            })
        )
      )

      addResults.forEach((result) => {
        if (result.error) {
          toast.showError(result.error)
        }
      })

      const allEquipmentIds = addResults.flatMap((result) => result.equipmentIds)

      if (allEquipmentIds.length > 0) {
        await uploadDocuments(allEquipmentIds)
        toast.showSuccess(`Successfully added ${allEquipmentIds.length} equipment item(s)`)
        handleDialogOpenChange(false)
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('equipmentChanged'))
        }
        // Call success callback if provided
        if (onSuccess && typeof onSuccess === 'function') {
          try {
            onSuccess(allEquipmentIds)
          } catch (error) {
            console.error('Error in add equipment success callback:', error)
          }
        } else {
          router.refresh()
        }
      }
    } catch (error) {
      console.error('Failed to add multiple equipment:', error)
      toast.showError('Failed to add equipment')
    } finally {
      setAdding(false)
    }
  }

  const resetEntryForm = useCallback(() => {
    setEntryFormData({
      category: '',
      typeName: '',
      configId: '',
      quantity: 1,
      cpu: '',
      ram: '',
      storage: '',
      gpu: '',
    })
    setEntryShowCustomInputs({
      cpu: false,
      ram: false,
      storage: false,
      gpu: false,
    })
  }, [])

  const handleCancelEntry = useCallback(() => {
    setAddEntryDialogOpen(false)
    resetEntryForm()
  }, [resetEntryForm])

  const handleSaveEntry = useCallback(async () => {
    if (!entryFormData.category || !entryFormData.typeName) {
      toast.showWarning('Please fill all required fields')
      return
    }

    const matchingTypes = filteredEquipmentTypes.filter(t => t.name === entryFormData.typeName)
    const selectedType = matchingTypes.find((type) => type.id === entryFormData.configId) || matchingTypes[0]
    if (!selectedType) { toast.showWarning('Please select equipment type'); return }

    if (entryFormData.configId === 'custom') {
      if (entryFormData.category === 'Laptops' || entryFormData.category === 'Laptop' || entryFormData.category === 'Workstations' || entryFormData.category === 'Workstation') {
        if (!entryFormData.cpu || !entryFormData.ram || !entryFormData.storage) {
          toast.showWarning('Please fill CPU, RAM, and Storage for custom config')
          return
        }
      }
    }

    const finalConfigId = selectedType.id
    const configDisplay = entryFormData.configId === 'custom'
      ? `Custom (${[entryFormData.cpu, entryFormData.ram, entryFormData.storage, entryFormData.gpu].filter(Boolean).join('/')})`
      : (() => {
          const type = filteredEquipmentTypes.find(t => t.id === finalConfigId)
          const specs: string[] = []
          if (type?.defaultCpu) specs.push(type.defaultCpu)
          if (type?.defaultRam) specs.push(type.defaultRam)
          if (type?.defaultStorage) specs.push(type.defaultStorage)
          if (type?.defaultGpu) specs.push(type.defaultGpu)
          return specs.length > 0 ? specs.join('/') : 'Default'
        })()

    if (!formData.officeId) { toast.showWarning('Please select the destination office first'); return }
    const equipmentTypeId = finalConfigId === 'custom' ? (filteredEquipmentTypes.find((type) => type.name === entryFormData.typeName)?.id || '') : finalConfigId
    if (!equipmentTypeId) { toast.showWarning('A saved equipment type is required before preparing units'); return }
    const entryId = createLocalEntryId()
    const entry = { id: entryId, category: entryFormData.category, typeName: entryFormData.typeName, configId: finalConfigId, configDisplay, quantity: entryFormData.quantity, equipmentTypeId, ...(entryFormData.configId === 'custom' ? { cpu: entryFormData.cpu, ram: entryFormData.ram, storage: entryFormData.storage, gpu: entryFormData.gpu || undefined } : {}) }
    try {
      const response = await fetch('/api/equipment/draft-identities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ officeId: formData.officeId, equipmentTypeId, quantity: entry.quantity, reservedAssetTags: [] }) })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to prepare asset tags')
      const categorySettings = equipmentCategories.find((category) => category.name === entry.category)
      setMultipleEntries([entry])
      setUnitDrafts(payload.assetTags.map((assetTag: string, index: number) => ({ id: `${entryId}-${index}`, entryId, typeName: entry.typeName, category: entry.category, equipmentTypeId, assetTag, serialNumber: '', imei: '', requiresSerialNumber: Boolean(categorySettings?.requiresSerialNumber), requiresImei: Boolean(categorySettings?.requiresImei) })))
      toast.showSuccess(`Prepared ${entry.quantity} ${entry.typeName} unit${entry.quantity === 1 ? '' : 's'}`)
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to prepare units')
      return
    }

    setAddEntryDialogOpen(true)
  }, [entryFormData, equipmentCategories, filteredEquipmentTypes, formData.officeId, toast])

  return (
    <DetailSidePanel
      open={open}
      onOpenChange={handleDialogOpenChange}
      title="Add Equipment"
      description="Add new equipment to the inventory"
      size="workspace"
      contentClassName="px-3 py-3 sm:px-4 sm:py-4"
    >
        
        {mode === null ? (
          // Mode selection
          <div className="mt-4 space-y-3">
            <div className="text-sm text-muted-foreground">
              Select how you want to add equipment:
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                className="h-auto min-h-16 justify-start gap-3 px-3 py-3 text-left sm:min-h-24 sm:flex-col sm:items-center sm:justify-center sm:text-center"
                onClick={() => setMode('single')}
              >
                <Plus className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">Single Equipment</span>
                  <span className="text-xs font-normal text-muted-foreground">Add one equipment item</span>
                </span>
              </Button>
              <Button
                variant="outline"
                className="h-auto min-h-16 justify-start gap-3 px-3 py-3 text-left sm:min-h-24 sm:flex-col sm:items-center sm:justify-center sm:text-center"
                onClick={() => setMode('multiple')}
              >
                <Plus className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">Multiple Equipment</span>
                  <span className="text-xs font-normal text-muted-foreground">Add several items in one batch</span>
                </span>
              </Button>
            </div>
          </div>
        ) : mode === 'multiple' ? (
          // Multiple Equipment Mode
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-border/80 bg-muted/10 p-4 md:grid-cols-2">
              <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="addOfficeId">Office *</Label>
                <Select
                  id="addOfficeId"
                  value={formData.officeId}
                  onChange={(e) => {
                    const officeId = e.target.value
                    setFormData({ ...formData, officeId })
                    setLastUsedOffice(officeId)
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
                <Label htmlFor="entryCategoryInline">Category *</Label>
                <Select
                  id="entryCategoryInline"
                  value={entryFormData.category}
                  onChange={(event) => {
                    setEntryFormData({
                      ...entryFormData,
                      category: event.target.value,
                      typeName: '',
                      configId: '',
                      cpu: '',
                      ram: '',
                      storage: '',
                      gpu: '',
                    })
                    setEntryShowCustomInputs({ cpu: false, ram: false, storage: false, gpu: false })
                  }}
                >
                  <option value="">Select category</option>
                  {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="entryTypeNameInline">Type *</Label>
                <Select
                  id="entryTypeNameInline"
                  value={entryFormData.typeName}
                  onChange={(event) => setEntryFormData({ ...entryFormData, typeName: event.target.value, configId: '', cpu: '', ram: '', storage: '', gpu: '' })}
                  disabled={!entryFormData.category}
                >
                  <option value="">Select type</option>
                  {Array.from(filteredEquipmentTypes.reduce<Set<string>>((names, type) => {
                    if (type.category === entryFormData.category) names.add(type.name)
                    return names
                  }, new Set())).map((name) => <option key={name} value={name}>{name}</option>)}
                </Select>
              </div>
              {(() => {
                const matchingTypes = filteredEquipmentTypes.filter((type) => type.name === entryFormData.typeName)
                const hasAvailableSpecs = matchingTypes.some((type) => Boolean(type.defaultCpu || type.defaultRam || type.defaultStorage || type.defaultGpu))
                return <div className="space-y-2">
                  <Label htmlFor="entryConfigIdInline">Specs</Label>
                  <Select
                    id="entryConfigIdInline"
                    value={entryFormData.configId}
                    onChange={(event) => setEntryFormData({ ...entryFormData, configId: event.target.value, cpu: '', ram: '', storage: '', gpu: '' })}
                    disabled={!entryFormData.typeName || !hasAvailableSpecs}
                  >
                    <option value="">{hasAvailableSpecs ? 'Select specs' : 'No saved specs available'}</option>
                    {matchingTypes.reduce<ReactNode[]>((options, type) => {
                      const specs = [type.defaultCpu, type.defaultRam, type.defaultStorage, type.defaultGpu].filter(Boolean).join('/')
                      if (specs) options.push(<option key={type.id} value={type.id}>{specs}</option>)
                      return options
                    }, [])}
                  </Select>
                </div>
              })()}
              <div className="space-y-2">
                <Label htmlFor="entryQuantityInline">Quantity *</Label>
                <Input
                  id="entryQuantityInline"
                  type="number"
                  min="1"
                  max="9999"
                  value={entryFormData.quantity}
                  onChange={(event) => setEntryFormData({ ...entryFormData, quantity: Math.min(9999, Math.max(1, Number.parseInt(event.target.value, 10) || 1)) })}
                />
              </div>
              <div className="flex justify-end border-t border-border/70 pt-4">
                <Button onClick={handleSaveEntry}>{unitDrafts.length > 0 ? 'Regenerate Units' : 'Prepare Units'}</Button>
              </div>
              </div>
              <div className="space-y-4">
                {costSettings.enabled && <div className="space-y-2"><Label htmlFor="multiCost">Cost per unit ({costSettings.currency}, optional)</Label><Input id="multiCost" type="number" min="0" step="0.01" value={formData.purchaseCost} onChange={(event) => setFormData({ ...formData, purchaseCost: event.target.value })} placeholder="0.00" /></div>}
                <div className="space-y-2"><Label htmlFor="multiSupplier">Supplier (optional)</Label><Input id="multiSupplier" value={formData.supplier} onChange={(event) => setFormData({ ...formData, supplier: event.target.value })} placeholder="Supplier name" /></div>
                {showPurchaseTicket && <div className="space-y-2"><Label htmlFor="purchaseTicket">Purchase Ticket</Label><Input id="purchaseTicket" value={formData.purchaseTicket} onChange={(e) => setFormData({ ...formData, purchaseTicket: formatTicketInputWithFormat(e.target.value, ticketSettings?.purchaseFormat || 'PUR-XXXX') })} placeholder={ticketSettings?.purchaseFormat || 'PUR-XXXX'} /></div>}
                <div className="space-y-2"><Label htmlFor="multiDocuments">Documents / invoices</Label><Input id="multiDocuments" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.xls,.xlsx" onChange={(event) => setDocuments(Array.from(event.target.files || []))} /><p className="text-[11px] text-muted-foreground">Stored once and shared by every unit created in this batch.</p></div>
              </div>
            </div>

            {/* Entries List */}
            {false && multipleEntries.length > 0 && (
              <div className="space-y-2">
                <Label>Equipment Entries ({multipleEntries.length})</Label>
                <div className="overflow-hidden rounded-md border border-border/80">
                  <Table className="table-fixed">
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead className="w-[18%] text-xs font-medium">Category</TableHead>
                        <TableHead className="w-[24%] text-xs font-medium">Equipment</TableHead>
                        <TableHead className="w-[28%] text-xs font-medium">Configuration</TableHead>
                        <TableHead className="w-[10%] text-xs font-medium">Qty</TableHead>
                        <TableHead className="w-[12%] text-xs font-medium">Specs</TableHead>
                        <TableHead className="w-[8%] text-right text-xs font-medium">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {multipleEntries.map((entry, index) => (
                        <TableRow key={`${entry.id}-table`}>
                          <TableCell className="truncate text-sm">{entry.category}</TableCell>
                          <TableCell className="truncate text-sm font-medium">{entry.typeName}</TableCell>
                          <TableCell className="truncate text-sm text-muted-foreground">{entry.configDisplay || '-'}</TableCell>
                          <TableCell>
                            <span className="inline-flex w-[56px] justify-center rounded-md border border-border/80 bg-muted/25 px-2 py-1 text-xs font-medium tabular-nums">
                              {Math.min(entry.quantity, 9999)}
                            </span>
                          </TableCell>
                          <TableCell className="truncate text-xs text-muted-foreground">
                            {[entry.cpu, entry.ram, entry.storage, entry.gpu].filter(Boolean).join(' / ') || '-'}
                          </TableCell>
                          <TableCell>
                            <div className="flex justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => {
                                  setEntryFormData({
                                    category: entry.category,
                                    typeName: entry.typeName,
                                    configId: entry.configId,
                                    quantity: entry.quantity,
                                    cpu: entry.cpu || '',
                                    ram: entry.ram || '',
                                    storage: entry.storage || '',
                                    gpu: entry.gpu || '',
                                  })
                                  setEntryShowCustomInputs({
                                    cpu: entry.cpu ? isCustomValue(entry.cpu) : false,
                                    ram: entry.ram ? isCustomValue(entry.ram) : false,
                                    storage: entry.storage ? isCustomValue(entry.storage) : false,
                                    gpu: entry.gpu ? isCustomValue(entry.gpu) : false,
                                  })
                                  setMultipleEntries(multipleEntries.filter((_, i) => i !== index))
                                  setUnitDrafts((current) => current.filter((unit) => unit.entryId !== entry.id))
                                  setAddEntryDialogOpen(true)
                                }}
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => {
                                  setMultipleEntries(multipleEntries.filter((_, i) => i !== index))
                                  setUnitDrafts((current) => current.filter((unit) => unit.entryId !== entry.id))
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <div className="hidden">
                  {multipleEntries.map((entry, index) => (
                    <div key={entry.id} className="flex items-start justify-between gap-3 p-3 hover:bg-muted/50">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-sm">{entry.typeName}</div>
                        <div className="break-words text-xs text-muted-foreground">
                          {entry.category} • {entry.configDisplay} • Qty: {entry.quantity}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEntryFormData({
                              category: entry.category,
                              typeName: entry.typeName,
                              configId: entry.configId,
                              quantity: entry.quantity,
                              cpu: entry.cpu || '',
                              ram: entry.ram || '',
                              storage: entry.storage || '',
                              gpu: entry.gpu || '',
                            })
                            setEntryShowCustomInputs({
                              cpu: entry.cpu ? isCustomValue(entry.cpu) : false,
                              ram: entry.ram ? isCustomValue(entry.ram) : false,
                              storage: entry.storage ? isCustomValue(entry.storage) : false,
                              gpu: entry.gpu ? isCustomValue(entry.gpu) : false,
                            })
                            setMultipleEntries(multipleEntries.filter((_, i) => i !== index))
                            setUnitDrafts((current) => current.filter((unit) => unit.entryId !== entry.id))
                            setAddEntryDialogOpen(true)
                          }}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setMultipleEntries(multipleEntries.filter((_, i) => i !== index))
                            setUnitDrafts((current) => current.filter((unit) => unit.entryId !== entry.id))
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {unitDrafts.length > 0 ? <div className="space-y-2"><div><Label>Prepared Units ({unitDrafts.length})</Label><p className="mt-1 text-xs text-muted-foreground">Complete the identifiers required by each category before adding the batch.</p></div><div className="max-h-[360px] overflow-auto rounded-md border border-border/80"><Table><TableHeader><TableRow><TableHead>Equipment</TableHead><TableHead><AssetTagLabel className="text-xs text-muted-foreground" /></TableHead><TableHead>Serial Number</TableHead><TableHead>IMEI</TableHead></TableRow></TableHeader><TableBody>{unitDrafts.map((unit) => <TableRow key={unit.id}><TableCell><div className="font-medium">{unit.typeName}</div><div className="text-xs text-muted-foreground">{unit.category}</div></TableCell><TableCell><Input value={unit.assetTag} readOnly aria-label={`Generated asset tag for ${unit.typeName}`} /></TableCell><TableCell><Input value={unit.serialNumber} onChange={(event) => setUnitDrafts((current) => current.map((item) => item.id === unit.id ? { ...item, serialNumber: event.target.value } : item))} placeholder={unit.requiresSerialNumber ? 'Required' : 'Optional'} aria-label={`Serial number for ${unit.typeName}`} /></TableCell><TableCell><Input value={unit.imei} onChange={(event) => setUnitDrafts((current) => current.map((item) => item.id === unit.id ? { ...item, imei: event.target.value } : item))} placeholder={unit.requiresImei ? 'Required' : 'Optional'} aria-label={`IMEI for ${unit.typeName}`} /></TableCell></TableRow>)}</TableBody></Table></div></div> : null}

            {/* Action Buttons */}
            <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                onClick={() => {
                  setMultipleEntries([])
                  setUnitDrafts([])
                }}
                disabled={adding}
              >
                Clear Batch
              </Button>
              <Button
                variant="outline"
                onClick={() => handleDialogOpenChange(false)}
                disabled={adding}
              >
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
              <Button
                onClick={handleAddMultipleEquipment}
                disabled={
                  adding ||
                  !formData.officeId ||
                  multipleEntries.length === 0 || unitDrafts.length === 0
                }
              >
                <Plus className="h-4 w-4 mr-2" />
                {adding ? 'Adding...' : 'Add Equipment'}
              </Button>
            </div>
          </div>
        ) : (
          // Single Equipment Mode (existing form)
          <div className="mt-4 space-y-4">
          {/* Row 1: Purchase Ticket, Office, and Quantity */}
          <div className={`grid grid-cols-1 gap-4 ${showPurchaseTicket ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
            {/* Purchase Ticket */}
            {showPurchaseTicket && (
              <div className="space-y-2">
                <Label htmlFor="purchaseTicket">Purchase Ticket</Label>
                <Input
                  id="purchaseTicket"
                  value={formData.purchaseTicket}
                  onChange={(e) => setFormData({ ...formData, purchaseTicket: formatTicketInputWithFormat(e.target.value, ticketSettings?.purchaseFormat || 'PUR-XXXX') })}
                  placeholder={ticketSettings?.purchaseFormat || 'PUR-XXXX'}
                />
              </div>
            )}

            {/* Office */}
            <div className="space-y-2">
              <Label htmlFor="addOfficeId">Office *</Label>
              <Select
                id="addOfficeId"
                value={formData.officeId}
                onChange={(e) => {
                  const officeId = e.target.value
                  setFormData({ ...formData, officeId })
                  setLastUsedOffice(officeId)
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

            {/* Quantity */}
            <div className="space-y-2">
              <Label htmlFor="quantity">Quantity *</Label>
              <Input
                id="quantity"
                type="number"
                min="1"
                value={formData.quantity}
                onChange={(e) => {
                  const newQuantity = Math.max(1, parseInt(e.target.value) || 1)
                  const selectedType = filteredEquipmentTypes.find(t => t.id === formData.equipmentTypeId)
                  const isPhone = selectedType?.category === 'Phones' || selectedType?.category === 'Phone'
                  
                  setFormData({ 
                    ...formData, 
                    quantity: newQuantity,
                    // Clear IMEI if quantity > 1 for phones
                    imei: (newQuantity > 1 && isPhone) ? '' : formData.imei,
                    // Keep storage for phones even when quantity > 1
                  })
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="space-y-2"><Label htmlFor="singleSupplier">Supplier (optional)</Label><Input id="singleSupplier" value={formData.supplier} onChange={(event) => setFormData({ ...formData, supplier: event.target.value })} placeholder="Supplier name" /></div>
            {costSettings.enabled && <div className="space-y-2"><Label htmlFor="singleCost">Cost per unit ({costSettings.currency}, optional)</Label><Input id="singleCost" type="number" min="0" step="0.01" value={formData.purchaseCost} onChange={(event) => setFormData({ ...formData, purchaseCost: event.target.value })} placeholder="0.00" /></div>}
            <div className="space-y-2"><Label htmlFor="singleDocuments">Documents / invoices</Label><Input id="singleDocuments" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.xls,.xlsx" onChange={(event) => setDocuments(Array.from(event.target.files || []))} /><p className="text-[11px] text-muted-foreground">PDF, JPG, PNG or Excel. Applied to every created unit.</p></div>
          </div>

          {/* Row 2: Equipment Category, Equipment Type, Config (if Custom), Storage (for phones) */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {/* Equipment Category */}
            <div className="space-y-2">
              <Label htmlFor="category">Category *</Label>
              <Select
                id="category"
                value={formData.category}
                onChange={(e) => {
                  const selectedCategory = e.target.value
                  setFormData({ 
                    ...formData, 
                    category: selectedCategory,
                    equipmentTypeId: '', // Reset equipment type when category changes
                    // Reset specs when category changes
                    imei: '',
                    cpu: '',
                    ram: '',
                    storage: '',
                    gpu: '',
                    customCpu: '',
                    customRam: '',
                    customStorage: '',
                    customGpu: '',
                  })
                  setSelectedEquipmentTypeName('')
                  setSelectedConfigId('')
                  setShowCustomInputs({
                    cpu: false,
                    ram: false,
                    storage: false,
                    gpu: false,
                    customCpu: false,
                    customRam: false,
                    customStorage: false,
                    customGpu: false,
                  })
                }}
              >
                <option value="">Select category</option>
                {categories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </Select>
            </div>

            {/* Equipment Type Name */}
            <div className="space-y-2">
              <Label htmlFor="addEquipmentTypeName">Type *</Label>
              <Select
                id="addEquipmentTypeName"
                value={selectedEquipmentTypeName}
                onChange={(e) => {
                  const typeName = e.target.value
                  setSelectedEquipmentTypeName(typeName)
                  
                  // Get configurations for this type name
                  const configs = filteredEquipmentTypes.reduce<Array<{
                    id: string
                    name: string
                    specs: string
                    type: EquipmentType
                  }>>((items, type) => {
                      if (type.name !== typeName) {
                        return items
                      }

                      const specs: string[] = []
                      if (type.defaultCpu) specs.push(type.defaultCpu)
                      if (type.defaultRam) specs.push(type.defaultRam)
                      if (type.defaultStorage) specs.push(type.defaultStorage)
                      if (type.defaultGpu) specs.push(type.defaultGpu)
                      items.push({
                        id: type.id,
                        name: type.name,
                        specs: specs.length > 0 ? specs.join('/') : 'Default',
                        type: type,
                      })
                      return items
                    }, [])
                  
                  // Auto-select if only one configuration
                  if (configs.length === 1) {
                    const singleConfig = configs[0]
                    setSelectedConfigId(singleConfig.id)
                    const selectedType = singleConfig.type
                    const newFormData: any = { ...formData, equipmentTypeId: singleConfig.id, storage: '' }
                    
                    // Track equipment type usage
                    trackEquipmentType(singleConfig.id)
                    
                    // Auto-fill specs if the type has default specs
                    if (selectedType && formData.quantity === 1) {
                      if (selectedType.isCustom && selectedType.defaultCpu) {
                        newFormData.customCpu = selectedType.defaultCpu
                      } else if (!selectedType.isCustom && selectedType.defaultCpu && (selectedType.category === 'Laptops' || selectedType.category === 'Laptop' || selectedType.category === 'Workstations' || selectedType.category === 'Workstation')) {
                        newFormData.cpu = selectedType.defaultCpu
                      }
                      
                      if (selectedType.isCustom && selectedType.defaultRam) {
                        newFormData.customRam = selectedType.defaultRam
                      } else if (!selectedType.isCustom && selectedType.defaultRam && (selectedType.category === 'Laptops' || selectedType.category === 'Laptop' || selectedType.category === 'Workstations' || selectedType.category === 'Workstation')) {
                        newFormData.ram = selectedType.defaultRam
                      }
                      
                      if (selectedType.isCustom && selectedType.defaultStorage) {
                        newFormData.customStorage = selectedType.defaultStorage
                      } else if (!selectedType.isCustom && selectedType.defaultStorage && (selectedType.category === 'Laptops' || selectedType.category === 'Laptop' || selectedType.category === 'Workstations' || selectedType.category === 'Workstation')) {
                        newFormData.storage = selectedType.defaultStorage
                      }
                      
                      if (selectedType.isCustom && selectedType.defaultGpu) {
                        newFormData.customGpu = selectedType.defaultGpu
                      }
                    }
                    
                    setFormData(newFormData)
                  } else {
                    setSelectedConfigId('')
                    setFormData({ 
                      ...formData, 
                      equipmentTypeId: '',
                      // Reset specs when type changes
                      imei: '',
                      cpu: '',
                      ram: '',
                      storage: '',
                      gpu: '',
                      customCpu: '',
                      customRam: '',
                      customStorage: '',
                      customGpu: '',
                    })
                    setShowCustomInputs({
                      cpu: false,
                      ram: false,
                      storage: false,
                      gpu: false,
                      customCpu: false,
                      customRam: false,
                      customStorage: false,
                      customGpu: false,
                    })
                  }
                }}
                disabled={!formData.category}
              >
                <option value="">Select type</option>
                {uniqueEquipmentTypeNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </div>

            {/* Config - Only show for Custom equipment types */}
            {selectedEquipmentTypeName && hasCustomConfigurations && availableConfigurations.length > 0 ? (
              <div className="space-y-2">
                <Label htmlFor="addConfigId">Config *</Label>
                <Select
                  id="addConfigId"
                  value={selectedConfigId}
                  onChange={(e) => {
                    const configId = e.target.value
                    setSelectedConfigId(configId)
                    
                    if (configId === 'custom') {
                      // Custom config selected - clear equipmentTypeId and reset specs
                      setFormData({ 
                        ...formData, 
                        equipmentTypeId: '',
                        cpu: '',
                        ram: '',
                        storage: '',
                        gpu: '',
                        customCpu: '',
                        customRam: '',
                        customStorage: '',
                        customGpu: '',
                      })
                      setShowCustomInputs({
                        cpu: false,
                        ram: false,
                        storage: false,
                        gpu: false,
                        customCpu: false,
                        customRam: false,
                        customStorage: false,
                        customGpu: false,
                      })
                    } else {
                      // Pre-defined config selected
                      const selectedConfig = availableConfigurations.find(c => c.id === configId)
                      const selectedType = selectedConfig?.type
                      const newFormData: any = { ...formData, equipmentTypeId: configId, storage: '' }
                      
                      // Track equipment type usage
                      if (configId) {
                        trackEquipmentType(configId)
                      }
                      
                      // Auto-fill specs if the type has default specs
                      if (selectedType && formData.quantity === 1) {
                        if (selectedType.isCustom && selectedType.defaultCpu) {
                          newFormData.customCpu = selectedType.defaultCpu
                        } else if (!selectedType.isCustom && selectedType.defaultCpu && (selectedType.category === 'Laptops' || selectedType.category === 'Laptop' || selectedType.category === 'Workstations' || selectedType.category === 'Workstation')) {
                          newFormData.cpu = selectedType.defaultCpu
                        }
                        
                        if (selectedType.isCustom && selectedType.defaultRam) {
                          newFormData.customRam = selectedType.defaultRam
                        } else if (!selectedType.isCustom && selectedType.defaultRam && (selectedType.category === 'Laptops' || selectedType.category === 'Laptop' || selectedType.category === 'Workstations' || selectedType.category === 'Workstation')) {
                          newFormData.ram = selectedType.defaultRam
                        }
                        
                        if (selectedType.isCustom && selectedType.defaultStorage) {
                          newFormData.customStorage = selectedType.defaultStorage
                        } else if (!selectedType.isCustom && selectedType.defaultStorage && (selectedType.category === 'Laptops' || selectedType.category === 'Laptop' || selectedType.category === 'Workstations' || selectedType.category === 'Workstation')) {
                          newFormData.storage = selectedType.defaultStorage
                        }
                        
                        if (selectedType.isCustom && selectedType.defaultGpu) {
                          newFormData.customGpu = selectedType.defaultGpu
                        }
                      } else {
                        // Clear phone-specific specs if quantity > 1 or no type selected
                        if (selectedType?.category === 'Phones' || selectedType?.category === 'Phone') {
                          newFormData.imei = ''
                        }
                      }
                      
                      // Clear custom specs fields when pre-defined config is selected
                      newFormData.cpu = ''
                      newFormData.ram = ''
                      newFormData.storage = ''
                      newFormData.gpu = ''
                      newFormData.customCpu = ''
                      newFormData.customRam = ''
                      newFormData.customStorage = ''
                      newFormData.customGpu = ''
                      
                      setFormData(newFormData)
                      setShowCustomInputs({
                        cpu: false,
                        ram: false,
                        storage: false,
                        gpu: false,
                        customCpu: false,
                        customRam: false,
                        customStorage: false,
                        customGpu: false,
                      })
                    }
                  }}
                >
                  <option value="">Select config</option>
                  {availableConfigurations.map((config) => (
                    <option key={config.id} value={config.id}>
                      {config.specs}
                    </option>
                  ))}
                  <option value="custom">Custom</option>
                </Select>
              </div>
            ) : null}

            {/* Storage (for phones) */}
            {(formData.category === 'Phones' || formData.category === 'Phone') ? (
              <div className="space-y-2">
                <Label htmlFor="addPhoneStorage">Storage *</Label>
                <Select
                  id="addPhoneStorage"
                  value={formData.storage}
                  onChange={(e) => setFormData({ ...formData, storage: e.target.value })}
                  required
                  disabled={!formData.category}
                >
                  <option value="">Select Storage</option>
                  {getSpecOptions('STORAGE').map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
          </div>

          {/* Informative message about Serial Number and IMEI */}
          <div className="bg-muted/50 border border-border rounded-md p-3">
            <p className="text-sm text-muted-foreground">
              <strong>Note:</strong> Serial Number and IMEI (for phones) can be added after the equipment has been added to inventory. These fields are optional during initial creation.
            </p>
          </div>

          {/* IMEI (for phones, only when quantity = 1) */}
          {formData.quantity === 1 && (filteredEquipmentTypes.find(t => t.id === formData.equipmentTypeId)?.category === 'Phones' || filteredEquipmentTypes.find(t => t.id === formData.equipmentTypeId)?.category === 'Phone') && (
            <div className="space-y-2">
              <Label htmlFor="addImei">IMEI *</Label>
              <Input
                id="addImei"
                value={formData.imei}
                onChange={(e) => setFormData({ ...formData, imei: e.target.value })}
                placeholder="Enter IMEI"
                required
              />
            </div>
          )}

          {/* Specifications - Only show when "Custom" config is selected */}
          {isCustomConfigSelected && selectedEquipmentTypeName && (() => {
            const selectedType = filteredEquipmentTypes.find(t => t.name === selectedEquipmentTypeName)
            const category = selectedType?.category || formData.category
            
            // Hide specs for phones when quantity > 1
            if ((category === 'Phones' || category === 'Phone') && formData.quantity > 1) {
              return null
            }
            
            // Show specs for laptops/workstations or custom workstations
            if (category === 'Laptops' || category === 'Laptop' || category === 'Workstations' || category === 'Workstation') {
              return (
                <>
                  {/* Row 3: CPU, RAM */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="addCpu">CPU</Label>
                      <Select
                        id="addCpu"
                        value={showCustomInputs.cpu ? 'Custom' : (formData.cpu || '')}
                        onChange={(e) => {
                          const value = e.target.value
                          if (isCustomValue(value)) {
                            setShowCustomInputs({ ...showCustomInputs, cpu: true })
                            setFormData({ ...formData, cpu: '' })
                          } else {
                            setShowCustomInputs({ ...showCustomInputs, cpu: false })
                            setFormData({ ...formData, cpu: value })
                          }
                        }}
                      >
                        <option value="">Select CPU</option>
                        {getSpecOptions('CPU').map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </Select>
                      {showCustomInputs.cpu && (
                        <Input
                          id="customCpuInput"
                          value={formData.cpu}
                          onChange={(e) => setFormData({ ...formData, cpu: e.target.value })}
                          placeholder="Enter custom CPU"
                        />
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="addRam">RAM</Label>
                      <Select
                        id="addRam"
                        value={showCustomInputs.ram ? 'Custom' : (formData.ram || '')}
                        onChange={(e) => {
                          const value = e.target.value
                          if (isCustomValue(value)) {
                            setShowCustomInputs({ ...showCustomInputs, ram: true })
                            setFormData({ ...formData, ram: '' })
                          } else {
                            setShowCustomInputs({ ...showCustomInputs, ram: false })
                            setFormData({ ...formData, ram: value })
                          }
                        }}
                      >
                        <option value="">Select RAM</option>
                        {getSpecOptions('RAM').map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </Select>
                      {showCustomInputs.ram && (
                        <Input
                          id="customRamInput"
                          value={formData.ram}
                          onChange={(e) => setFormData({ ...formData, ram: e.target.value })}
                          placeholder="Enter custom RAM"
                        />
                      )}
                    </div>
                  </div>
                  {/* Row 4: Storage, GPU */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="addStorage">Storage</Label>
                      <Select
                        id="addStorage"
                        value={showCustomInputs.storage ? 'Custom' : (formData.storage || '')}
                        onChange={(e) => {
                          const value = e.target.value
                          if (isCustomValue(value)) {
                            setShowCustomInputs({ ...showCustomInputs, storage: true })
                            setFormData({ ...formData, storage: '' })
                          } else {
                            setShowCustomInputs({ ...showCustomInputs, storage: false })
                            setFormData({ ...formData, storage: value })
                          }
                        }}
                      >
                        <option value="">Select Storage</option>
                        {getSpecOptions('STORAGE').map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </Select>
                      {showCustomInputs.storage && (
                        <Input
                          id="customStorageInput"
                          value={formData.storage}
                          onChange={(e) => setFormData({ ...formData, storage: e.target.value })}
                          placeholder="Enter custom Storage"
                        />
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="addGpu">GPU</Label>
                      <Select
                        id="addGpu"
                        value={showCustomInputs.gpu ? 'Custom' : (formData.gpu || '')}
                        onChange={(e) => {
                          const value = e.target.value
                          if (isCustomValue(value)) {
                            setShowCustomInputs({ ...showCustomInputs, gpu: true })
                            setFormData({ ...formData, gpu: '' })
                          } else {
                            setShowCustomInputs({ ...showCustomInputs, gpu: false })
                            setFormData({ ...formData, gpu: value })
                          }
                        }}
                      >
                        <option value="">Select GPU</option>
                        {getSpecOptions('GPU').map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </Select>
                      {showCustomInputs.gpu && (
                        <Input
                          id="customGpuInput"
                          value={formData.gpu}
                          onChange={(e) => setFormData({ ...formData, gpu: e.target.value })}
                          placeholder="Enter custom GPU"
                        />
                      )}
                    </div>
                  </div>
                </>
              )
            }
            return null
          })()}

          {/* Action Buttons */}
          <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={() => {
                setMode(null)
                setFormData({
                  purchaseTicket: '',
                  category: '',
                  equipmentTypeId: '',
                  officeId: initialData?.officeId || '',
                  quantity: 1,
                  serialNumber: '',
                  imei: '',
                  cpu: '',
                  ram: '',
                  storage: '',
                  gpu: '',
                  customCpu: '',
                  customRam: '',
                  customStorage: '',
                  customGpu: '',
                  supplier: '',
                  purchaseCost: '',
                  currency: 'EUR',
                })
                setDocuments([])
                setSelectedEquipmentTypeName('')
                setSelectedConfigId('')
              }}
              disabled={adding}
            >
              Back
            </Button>
            <Button
              variant="outline"
              onClick={() => handleDialogOpenChange(false)}
              disabled={adding}
            >
              <X className="h-4 w-4 mr-2" />
              Cancel
            </Button>
            <Button
              onClick={handleAddEquipment}
              disabled={
                adding || 
                !formData.category || 
                !selectedEquipmentTypeName ||
                (hasCustomConfigurations && !selectedConfigId) ||
                (hasCustomConfigurations && selectedConfigId !== 'custom' && !formData.equipmentTypeId) ||
                (!hasCustomConfigurations && !formData.equipmentTypeId) ||
                !formData.officeId ||
                (selectedConfigId === 'custom' && (formData.category === 'Laptops' || formData.category === 'Laptop' || formData.category === 'Workstations' || formData.category === 'Workstation') && (!formData.cpu && !formData.customCpu || !formData.ram && !formData.customRam || !formData.storage && !formData.customStorage)) ||
                ((filteredEquipmentTypes.find(t => t.id === formData.equipmentTypeId)?.category === 'Phones' || filteredEquipmentTypes.find(t => t.id === formData.equipmentTypeId)?.category === 'Phone') && 
                 (!formData.storage?.trim() || 
                  (formData.quantity === 1 && !formData.imei?.trim())))
              }
            >
              <Plus className="h-4 w-4 mr-2" />
              {adding ? 'Adding...' : 'Add Equipment'}
            </Button>
          </div>
        </div>
        )}

        <DetailSidePanel
          open={false}
          onOpenChange={setAddEntryDialogOpen}
          title="Add Equipment Entry"
          description="Select category, type, config, and quantity for this entry"
          size="workspace"
          contentClassName="px-3 py-3 sm:px-4 sm:py-4"
        >
            <div className="space-y-4 mt-4">
              {/* Row 1: Category, Type, Config (if Custom), Storage (if Phones), Quantity */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
                {/* Category */}
                <div className="space-y-2">
                  <Label htmlFor="entryCategory">Category *</Label>
                  <Select
                    id="entryCategory"
                    value={entryFormData.category}
                    onChange={(e) => {
                      setEntryFormData({
                        ...entryFormData,
                        category: e.target.value,
                        typeName: '',
                        configId: '',
                        cpu: '',
                        ram: '',
                        storage: '',
                        gpu: '',
                      })
                      setEntryShowCustomInputs({
                        cpu: false,
                        ram: false,
                        storage: false,
                        gpu: false,
                      })
                    }}
                  >
                    <option value="">Select category</option>
                    {categories.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Type */}
                <div className="space-y-2">
                  <Label htmlFor="entryTypeName">Type *</Label>
                  <Select
                    id="entryTypeName"
                    value={entryFormData.typeName}
                    onChange={(e) => {
                      setEntryFormData({
                        ...entryFormData,
                        typeName: e.target.value,
                        configId: '',
                        cpu: '',
                        ram: '',
                        storage: '',
                        gpu: '',
                      })
                      setEntryShowCustomInputs({
                        cpu: false,
                        ram: false,
                        storage: false,
                        gpu: false,
                      })
                    }}
                    disabled={!entryFormData.category}
                  >
                    <option value="">Select type</option>
                    {Array.from(filteredEquipmentTypes.reduce<Set<string>>((names, type) => {
                      if (type.category === entryFormData.category) {
                        names.add(type.name)
                      }
                      return names
                    }, new Set())).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Config - Only show for Custom equipment types */}
                {entryFormData.typeName && (() => {
                  const entryHasCustom = filteredEquipmentTypes
                    .filter(t => t.name === entryFormData.typeName)
                    .some(t => t.isCustom === true)
                  
                  if (!entryHasCustom) return null
                  
                  const entryConfigs = filteredEquipmentTypes.reduce<Array<{
                    id: string
                    specs: string
                    type: EquipmentType
                  }>>((configs, type) => {
                      if (type.name !== entryFormData.typeName) {
                        return configs
                      }

                      const specs: string[] = []
                      if (type.defaultCpu) specs.push(type.defaultCpu)
                      if (type.defaultRam) specs.push(type.defaultRam)
                      if (type.defaultStorage) specs.push(type.defaultStorage)
                      if (type.defaultGpu) specs.push(type.defaultGpu)
                      configs.push({
                        id: type.id,
                        specs: specs.length > 0 ? specs.join('/') : 'Default',
                        type: type,
                      })
                      return configs
                    }, [])
                  
                  return (
                    <div className="space-y-2">
                      <Label htmlFor="entryConfigId">Config *</Label>
                      <Select
                        id="entryConfigId"
                        value={entryFormData.configId}
                        onChange={(e) => {
                          const configId = e.target.value
                          setEntryFormData({
                            ...entryFormData,
                            configId: configId,
                            cpu: configId === 'custom' ? entryFormData.cpu : '',
                            ram: configId === 'custom' ? entryFormData.ram : '',
                            storage: configId === 'custom' ? entryFormData.storage : '',
                            gpu: configId === 'custom' ? entryFormData.gpu : '',
                          })
                          setEntryShowCustomInputs({
                            cpu: false,
                            ram: false,
                            storage: false,
                            gpu: false,
                          })
                        }}
                        disabled={!entryFormData.typeName}
                      >
                        <option value="">Select config</option>
                        {entryConfigs.map((config) => (
                          <option key={config.id} value={config.id}>
                            {config.specs}
                          </option>
                        ))}
                        <option value="custom">Custom</option>
                      </Select>
                    </div>
                  )
                })()}

                {/* Storage (for phones) */}
                {(entryFormData.category === 'Phones' || entryFormData.category === 'Phone') ? (
                  <div className="space-y-2">
                    <Label htmlFor="entryStorage">Storage *</Label>
                    <Select
                      id="entryStorage"
                      value={entryFormData.storage}
                      onChange={(e) => setEntryFormData({ ...entryFormData, storage: e.target.value })}
                      disabled={!entryFormData.category}
                    >
                      <option value="">Select Storage</option>
                      {getSpecOptions('STORAGE').map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </Select>
                  </div>
                ) : null}

                {/* Quantity */}
                <div className="space-y-2">
                  <Label htmlFor="entryQuantity">Quantity *</Label>
                  <Input
                    id="entryQuantity"
                    type="number"
                    min="1"
                    value={entryFormData.quantity}
                    onChange={(e) => {
                      setEntryFormData({
                        ...entryFormData,
                        quantity: Math.max(1, parseInt(e.target.value) || 1),
                      })
                    }}
                  />
                </div>
              </div>

              {/* Row 2: CPU, RAM, Storage, GPU (only when Custom is selected) */}
              {entryFormData.configId === 'custom' && (entryFormData.category === 'Laptops' || entryFormData.category === 'Laptop' || entryFormData.category === 'Workstations' || entryFormData.category === 'Workstation') && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                  {/* CPU */}
                  <div className="space-y-2">
                    <Label htmlFor="entryCpu">CPU</Label>
                    <Select
                      id="entryCpu"
                      value={entryShowCustomInputs.cpu ? 'Custom' : (entryFormData.cpu || '')}
                      onChange={(e) => {
                        const value = e.target.value
                        if (isCustomValue(value)) {
                          setEntryShowCustomInputs({ ...entryShowCustomInputs, cpu: true })
                          setEntryFormData({ ...entryFormData, cpu: '' })
                        } else {
                          setEntryShowCustomInputs({ ...entryShowCustomInputs, cpu: false })
                          setEntryFormData({ ...entryFormData, cpu: value })
                        }
                      }}
                    >
                      <option value="">Select CPU</option>
                      {getSpecOptions('CPU').map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </Select>
                    {entryShowCustomInputs.cpu && (
                      <Input
                        id="entryCustomCpuInput"
                        value={entryFormData.cpu}
                        onChange={(e) => setEntryFormData({ ...entryFormData, cpu: e.target.value })}
                        placeholder="Enter custom CPU"
                      />
                    )}
                  </div>

                  {/* RAM */}
                  <div className="space-y-2">
                    <Label htmlFor="entryRam">RAM</Label>
                    <Select
                      id="entryRam"
                      value={entryShowCustomInputs.ram ? 'Custom' : (entryFormData.ram || '')}
                      onChange={(e) => {
                        const value = e.target.value
                        if (isCustomValue(value)) {
                          setEntryShowCustomInputs({ ...entryShowCustomInputs, ram: true })
                          setEntryFormData({ ...entryFormData, ram: '' })
                        } else {
                          setEntryShowCustomInputs({ ...entryShowCustomInputs, ram: false })
                          setEntryFormData({ ...entryFormData, ram: value })
                        }
                      }}
                    >
                      <option value="">Select RAM</option>
                      {getSpecOptions('RAM').map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </Select>
                    {entryShowCustomInputs.ram && (
                      <Input
                        id="entryCustomRamInput"
                        value={entryFormData.ram}
                        onChange={(e) => setEntryFormData({ ...entryFormData, ram: e.target.value })}
                        placeholder="Enter custom RAM"
                      />
                    )}
                  </div>

                  {/* Storage */}
                  <div className="space-y-2">
                    <Label htmlFor="entryStorage">Storage</Label>
                    <Select
                      id="entryStorage"
                      value={entryShowCustomInputs.storage ? 'Custom' : (entryFormData.storage || '')}
                      onChange={(e) => {
                        const value = e.target.value
                        if (isCustomValue(value)) {
                          setEntryShowCustomInputs({ ...entryShowCustomInputs, storage: true })
                          setEntryFormData({ ...entryFormData, storage: '' })
                        } else {
                          setEntryShowCustomInputs({ ...entryShowCustomInputs, storage: false })
                          setEntryFormData({ ...entryFormData, storage: value })
                        }
                      }}
                    >
                      <option value="">Select Storage</option>
                      {getSpecOptions('STORAGE').map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </Select>
                    {entryShowCustomInputs.storage && (
                      <Input
                        id="entryCustomStorageInput"
                        value={entryFormData.storage}
                        onChange={(e) => setEntryFormData({ ...entryFormData, storage: e.target.value })}
                        placeholder="Enter custom Storage"
                      />
                    )}
                  </div>

                  {/* GPU */}
                  <div className="space-y-2">
                    <Label htmlFor="entryGpu">GPU</Label>
                    <Select
                      id="entryGpu"
                      value={entryShowCustomInputs.gpu ? 'Custom' : (entryFormData.gpu || '')}
                      onChange={(e) => {
                        const value = e.target.value
                        if (isCustomValue(value)) {
                          setEntryShowCustomInputs({ ...entryShowCustomInputs, gpu: true })
                          setEntryFormData({ ...entryFormData, gpu: '' })
                        } else {
                          setEntryShowCustomInputs({ ...entryShowCustomInputs, gpu: false })
                          setEntryFormData({ ...entryFormData, gpu: value })
                        }
                      }}
                    >
                      <option value="">Select GPU</option>
                      {getSpecOptions('GPU').map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </Select>
                    {entryShowCustomInputs.gpu && (
                      <Input
                        id="entryCustomGpuInput"
                        value={entryFormData.gpu}
                        onChange={(e) => setEntryFormData({ ...entryFormData, gpu: e.target.value })}
                        placeholder="Enter custom GPU"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
                <Button
                  variant="outline"
                  onClick={() => {
                    setAddEntryDialogOpen(false)
                    setEntryFormData({
                      category: '',
                      typeName: '',
                      configId: '',
                      quantity: 1,
                      cpu: '',
                      ram: '',
                      storage: '',
                      gpu: '',
                    })
                    setEntryShowCustomInputs({
                      cpu: false,
                      ram: false,
                      storage: false,
                      gpu: false,
                    })
                  }}
                >
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    if (!entryFormData.category || !entryFormData.typeName) {
                      toast.showWarning('Please fill all required fields')
                      return
                    }
                    // Check if this type has Custom configurations
                    const entryHasCustom = filteredEquipmentTypes
                      .filter(t => t.name === entryFormData.typeName)
                      .some(t => t.isCustom === true)
                    // Only require config if it's a Custom type
                    if (entryHasCustom && !entryFormData.configId) {
                      toast.showWarning('Please select config')
                      return
                    }
                    // For Standard equipment, auto-select the equipment type ID
                    if (!entryHasCustom) {
                      const standardType = filteredEquipmentTypes.find(t => t.name === entryFormData.typeName && !t.isCustom)
                      if (!standardType) {
                        toast.showWarning('Please select equipment type')
                        return
                      }
                      // Update configId to the standard type's ID for consistency
                      setEntryFormData({ ...entryFormData, configId: standardType.id })
                    }

                    // Validate custom specs if Custom is selected
                    if (entryFormData.configId === 'custom') {
                      if (entryFormData.category === 'Laptops' || entryFormData.category === 'Laptop' || entryFormData.category === 'Workstations' || entryFormData.category === 'Workstation') {
                        if (!entryFormData.cpu || !entryFormData.ram || !entryFormData.storage) {
                          toast.showWarning('Please fill CPU, RAM, and Storage for custom config')
                          return
                        }
                      }
                    }
                    
                    const configDisplay = entryFormData.configId === 'custom'
                      ? `Custom (${[entryFormData.cpu, entryFormData.ram, entryFormData.storage, entryFormData.gpu].filter(Boolean).join('/')})`
                      : (() => {
                          const type = filteredEquipmentTypes.find(t => t.id === entryFormData.configId)
                          const specs: string[] = []
                          if (type?.defaultCpu) specs.push(type.defaultCpu)
                          if (type?.defaultRam) specs.push(type.defaultRam)
                          if (type?.defaultStorage) specs.push(type.defaultStorage)
                          if (type?.defaultGpu) specs.push(type.defaultGpu)
                          return specs.length > 0 ? specs.join('/') : 'Default'
                        })()

                    // Check for duplicate (same category, type, config, and specs for custom)
                    const existingIndex = multipleEntries.findIndex(
                      entry => {
                        if (entry.category !== entryFormData.category || entry.typeName !== entryFormData.typeName || entry.configId !== entryFormData.configId) {
                          return false
                        }
                        // For custom configs, also check specs
                        if (entryFormData.configId === 'custom') {
                          return entry.cpu === entryFormData.cpu && 
                                 entry.ram === entryFormData.ram && 
                                 entry.storage === entryFormData.storage && 
                                 entry.gpu === entryFormData.gpu
                        }
                        return true
                      }
                    )

                    if (existingIndex >= 0) {
                      // Update quantity of existing entry
                      const updatedEntries = [...multipleEntries]
                      updatedEntries[existingIndex].quantity += entryFormData.quantity
                      setMultipleEntries(updatedEntries)
                      toast.showSuccess(`Updated quantity for ${entryFormData.typeName} (${configDisplay})`)
                    } else {
                      // Add new entry
                      const entryHasCustomForNew = filteredEquipmentTypes
                        .filter(t => t.name === entryFormData.typeName)
                        .some(t => t.isCustom === true)
                      const finalConfigId = entryHasCustomForNew ? entryFormData.configId : (filteredEquipmentTypes.find(t => t.name === entryFormData.typeName && !t.isCustom)?.id || entryFormData.configId)
                      
                      const newEntry = {
                        id: createLocalEntryId(),
                        category: entryFormData.category,
                        typeName: entryFormData.typeName,
                        configId: finalConfigId,
                        configDisplay: configDisplay,
                        quantity: entryFormData.quantity,
                        equipmentTypeId: finalConfigId === 'custom' ? null : finalConfigId,
                        ...(entryFormData.configId === 'custom' ? {
                          cpu: entryFormData.cpu,
                          ram: entryFormData.ram,
                          storage: entryFormData.storage,
                          gpu: entryFormData.gpu || undefined,
                        } : {}),
                      }
                      setMultipleEntries([...multipleEntries, newEntry])
                      toast.showSuccess(`Added ${entryFormData.typeName} (${configDisplay})`)
                    }

                    setAddEntryDialogOpen(false)
                    setEntryFormData({
                      category: '',
                      typeName: '',
                      configId: '',
                      quantity: 1,
                      cpu: '',
                      ram: '',
                      storage: '',
                      gpu: '',
                    })
                    setEntryShowCustomInputs({
                      cpu: false,
                      ram: false,
                      storage: false,
                      gpu: false,
                    })
                  }}
                >
                  Done
                </Button>
              </div>
            </div>
        </DetailSidePanel>
    </DetailSidePanel>
  )
}

export function AddEquipmentDialogGlobal(props: AddEquipmentDialogGlobalProps) {
  return useAddEquipmentDialogGlobal(props)
}
