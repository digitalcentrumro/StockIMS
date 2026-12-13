'use client'

import { useEffect, useState, useMemo, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Package } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { formatTicketInputWithFormat } from '@/lib/utils/validation'
import { AddEquipmentDialogGlobal } from './add-equipment-dialog-global'
import { useTicketSettings } from '@/lib/hooks/use-jira-config'
import { isTicketFieldEnabled } from '@/lib/ticket-settings'

interface Equipment {
  id: string
  serialNumber: string | null
  imei: string | null
  status: string
  equipmentType: {
    id: string
    name: string
    category: string
  }
  office: {
    id: string
    name: string
  }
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
}

interface Office {
  id: string
  name: string
}

interface Accessory {
  id: string
  name: string
  assetTag: string | null
  serialNumber: string | null
  status: string
  office: Office
  accessoryCategory: { id: string; name: string } | null
  category: string | null
}

interface AssignEquipmentToEmployeeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  employeeId: string
  employeeOfficeId: string
  employeeOfficeName: string
  onSuccess?: () => void
}

const STANDARD_CATEGORIES = ['Laptops', 'Phones', 'Accessories', 'Monitors', 'Workstations']

function useAssignEquipmentToEmployeeDialog({
  open,
  onOpenChange,
  employeeId,
  employeeOfficeId,
  employeeOfficeName,
  onSuccess,}: AssignEquipmentToEmployeeDialogProps) {
  const toast = useToast()
  const [activeTab, setActiveTab] = useState<'stock' | 'new'>('stock')
  const [selectedOfficeIdOverride, setSelectedOfficeId] = useState<string | null>(null)
  const selectedOfficeId = selectedOfficeIdOverride ?? employeeOfficeId
  const [selectedCategory, setSelectedCategory] = useState('')
  const [selectedEquipmentTypeName, setSelectedEquipmentTypeName] = useState('')
  const [selectedConfigId, setSelectedConfigId] = useState('')
  const [selectedEquipmentId, setSelectedEquipmentId] = useState('')
  const [selectedAccessoryId, setSelectedAccessoryId] = useState('')
  const [purchaseTicket, setPurchaseTicket] = useState('')
  const [requestTicket, setRequestTicket] = useState('')
  const [notes, setNotes] = useState('')
  const { settings: ticketSettings } = useTicketSettings()
  const [assigning, setAssigning] = useState(false)
  const [addEquipmentDialogOpen, setAddEquipmentDialogOpen] = useState(false)
  const { data: offices = [], refetch: refetchOffices } = useQuery<Office[]>({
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
  const { data: equipmentTypes = [], refetch: refetchEquipmentTypes } = useQuery<EquipmentType[]>({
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
  const { data: equipmentCategories = [], refetch: refetchEquipmentCategories } = useQuery<Array<{ id: string; name: string; assignmentType: string }>>({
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
  const { data: equipment = [], isLoading: loading, refetch: refetchEquipment } = useQuery<Equipment[]>({
    queryKey: ['equipment', 'assign-to-employee', selectedOfficeId, selectedCategory, selectedConfigId],
    enabled: open && activeTab === 'stock' && Boolean(selectedOfficeId),
    queryFn: async () => {
      if (!selectedOfficeId) {
        return []
      }
      const params = new URLSearchParams({
        officeId: selectedOfficeId,
        status: 'IN_STOCK',
        limit: '20',
      })
      if (selectedCategory) {
        params.append('category', selectedCategory)
      }
      if (selectedConfigId) {
        params.append('equipmentTypeId', selectedConfigId)
      }

      const res = await fetch(`/api/equipment?${params.toString()}`)
      if (!res.ok) {
        toast.showError('Failed to fetch equipment')
        return []
      }
      const data = await res.json()
      return Array.isArray(data.equipment) ? data.equipment : data || []
    },
  })
  const { data: accessories = [], isLoading: loadingAccessories } = useQuery<Accessory[]>({
    queryKey: ['accessories', 'assign-to-employee', selectedOfficeId],
    enabled: open && activeTab === 'stock' && selectedCategory === 'Accessories',
    queryFn: async () => {
      const params = new URLSearchParams({ paged: 'true', view: 'units', status: 'IN_STOCK', pageSize: '20' })
      if (selectedOfficeId) params.set('officeId', selectedOfficeId)
      const res = await fetch(`/api/accessories?${params}`)
      if (!res.ok) throw new Error('Failed to fetch accessories')
      const data = await res.json()
      return Array.isArray(data.items) ? data.items : []
    },
  })
  const fetchOffices = useCallback(() => {
    void refetchOffices()
  }, [refetchOffices])
  const fetchEquipmentTypes = useCallback(() => {
    void refetchEquipmentTypes()
  }, [refetchEquipmentTypes])
  const fetchEquipmentCategories = useCallback(() => {
    void refetchEquipmentCategories()
  }, [refetchEquipmentCategories])
  const fetchEquipment = useCallback(async () => {
    await refetchEquipment()
  }, [refetchEquipment])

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

  // Get unique categories from equipment categories API, excluding OFFICE categories
  // Prioritize API categories over equipment types to ensure we use the correct plural names
  const categories = useMemo(() => {
    const officeCategoryNames = new Set(
      equipmentCategories.reduce<string[]>((names, cat) => {
        if (cat.assignmentType === 'OFFICE') {
          names.push(cat.name)
        }
        return names
      }, [])
    )
    // Get categories from API that are NOT OFFICE categories (EMPLOYEE categories)
    const categoriesFromAPI = equipmentCategories.reduce<string[]>((names, cat) => {
      if (cat.assignmentType === 'EMPLOYEE' || cat.assignmentType !== 'OFFICE') {
        names.push(cat.name)
      }
      return names
    }, [])
    // Also include categories from equipment types as fallback (in case API doesn't have all)
    const categoriesFromTypes = equipmentTypes
      .flatMap(t => t.category ? [t.category] : []) // Filter out null/undefined
    // Combine API categories (prioritized) with types, then filter out office categories
    return Array.from(new Set([
      ...categoriesFromAPI, // API categories first (should have correct plural names)
      ...categoriesFromTypes, // Fallback to types
      ...STANDARD_CATEGORIES, // Final fallback
    ]))
      .filter(cat => cat && !officeCategoryNames.has(cat))
      .sort()
  }, [equipmentTypes, equipmentCategories])

  // Filter equipment types by selected category, excluding OFFICE categories
  const filteredEquipmentTypes = useMemo(() => {
    if (!selectedCategory) return []
    const officeCategoryNames = new Set(
      equipmentCategories.reduce<string[]>((names, cat) => {
        if (cat.assignmentType === 'OFFICE') {
          names.push(cat.name)
        }
        return names
      }, [])
    )
    return equipmentTypes
      .filter(t => t.category === selectedCategory && !officeCategoryNames.has(t.category))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [equipmentTypes, selectedCategory, equipmentCategories])

  // Get unique equipment type names (for the first dropdown)
  const uniqueEquipmentTypeNames = useMemo(() => {
    if (!selectedCategory) return []
    return Array.from(new Set(filteredEquipmentTypes.map(t => t.name))).sort()
  }, [filteredEquipmentTypes, selectedCategory])

  const accessoryProducts = useMemo(() => Array.from(accessories.reduce((products, item) => {
    if (item.office.id === selectedOfficeId && item.status === 'IN_STOCK') products.add(item.name)
    return products
  }, new Set<string>())).sort(), [accessories, employeeOfficeId, selectedOfficeId, selectedOfficeIdOverride])

  const filteredAccessories = useMemo(() => accessories.filter((item) =>
    item.office.id === selectedOfficeId &&
    item.status === 'IN_STOCK' &&
    (!selectedEquipmentTypeName || item.name === selectedEquipmentTypeName)
  ), [accessories, employeeOfficeId, selectedOfficeId, selectedOfficeIdOverride, selectedEquipmentTypeName])

  // Get available configurations for selected equipment type name (that are in stock)
  const getAvailableConfigurations = useCallback((typeName: string) => {
    if (!typeName || !selectedOfficeId) return []
    
    // Get all equipment types with this name (all configurations)
    const typesWithName = filteredEquipmentTypes.filter(t => t.name === typeName)
    
    if (typesWithName.length === 0) return []
    
    // Get equipment in stock for this office and category
    const availableEquipment = equipment.filter(eq => 
      eq.office.id === selectedOfficeId &&
      eq.status === 'IN_STOCK' &&
      eq.equipmentType.category === selectedCategory &&
      eq.equipmentType.name === typeName
    )
    
    // Count equipment per configuration
    const configCountMap = new Map<string, number>()
    availableEquipment.forEach(eq => {
      const count = configCountMap.get(eq.equipmentType.id) || 0
      configCountMap.set(eq.equipmentType.id, count + 1)
    })
    
    // Return all configurations, but only include those that have equipment in stock
    return typesWithName.reduce<Array<{
      id: string
      type: EquipmentType
      specs: string
      count: number
    }>>((configs, type) => {
        if (!configCountMap.has(type.id)) {
          return configs
        }

        const specs: string[] = []
        if (type.defaultCpu) specs.push(type.defaultCpu)
        if (type.defaultRam) specs.push(type.defaultRam)
        if (type.defaultStorage) specs.push(type.defaultStorage)
        if (type.defaultGpu) specs.push(type.defaultGpu)
        
        const count = configCountMap.get(type.id) || 0
        
        configs.push({
          id: type.id,
          type,
          specs: specs.length > 0 ? specs.join('/') : 'Standard',
          count,
        })
        return configs
      }, [])
  }, [filteredEquipmentTypes, equipment, selectedOfficeIdOverride, employeeOfficeId, selectedCategory])

  // Filter equipment by office, category, equipment type name, and config
  const filteredEquipment = useMemo(() => {
    return equipment.filter((eq) => {
      const matchesOffice = !selectedOfficeId || eq.office.id === selectedOfficeId
      const matchesCategory = !selectedCategory || eq.equipmentType.category === selectedCategory
      const matchesTypeName = !selectedEquipmentTypeName || eq.equipmentType.name === selectedEquipmentTypeName
      const matchesConfig = !selectedConfigId || eq.equipmentType.id === selectedConfigId
      return matchesOffice && matchesCategory && matchesTypeName && matchesConfig
    })
  }, [equipment, selectedOfficeId, selectedOfficeIdOverride, employeeOfficeId, selectedCategory, selectedEquipmentTypeName, selectedConfigId])

  // Listen for category, equipment type, and offices changes
  useEffect(() => {
    const handleCategoryChange = () => {
      fetchEquipmentCategories()
    }
    const handleEquipmentTypeChange = () => {
      fetchEquipmentTypes()
    }
    const handleOfficesChange = () => {
      fetchOffices()
    }

    window.addEventListener('equipmentCategoriesChanged', handleCategoryChange)
    window.addEventListener('equipmentTypesChanged', handleEquipmentTypeChange)
    window.addEventListener('officesChanged', handleOfficesChange)

    return () => {
      window.removeEventListener('equipmentCategoriesChanged', handleCategoryChange)
      window.removeEventListener('equipmentTypesChanged', handleEquipmentTypeChange)
      window.removeEventListener('officesChanged', handleOfficesChange)
    }
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- Global catalog listeners are installed once while callbacks read current fetch functions.
  }, [])

  const handleAssign = async () => {
    const assigningAccessory = selectedCategory === 'Accessories'
    if (assigningAccessory ? !selectedAccessoryId : !selectedEquipmentId) {
      toast.showWarning(`Please select ${assigningAccessory ? 'an accessory' : 'equipment'} from stock`)
      return
    }

    setAssigning(true)
    try {
      const res = await fetch(assigningAccessory ? `/api/accessories/${selectedAccessoryId}` : '/api/assignments', {
        method: assigningAccessory ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(assigningAccessory ? {
          action: 'transfer', employeeId, notes: notes || null,
        } : {
          equipmentId: selectedEquipmentId,
          employeeId,
          purchaseTicket: purchaseTicket || null,
          requestTicket: requestTicket || null,
          notes: notes || null,
        }),
      })

      if (res.ok) {
        toast.showSuccess(`${assigningAccessory ? 'Accessory' : 'Equipment'} assigned successfully`)
        onOpenChange(false)
        resetForm()
        if (onSuccess) {
          onSuccess()
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to assign equipment')
      }
    } catch (error) {
      console.error('Failed to assign equipment:', error)
      toast.showError('Failed to assign equipment')
    } finally {
      setAssigning(false)
    }
  }

  const resetForm = () => {
    setSelectedOfficeId(null)
    setSelectedCategory('')
    setSelectedEquipmentTypeName('')
    setSelectedConfigId('')
    setSelectedEquipmentId('')
    setSelectedAccessoryId('')
    setPurchaseTicket('')
    setRequestTicket('')
    setNotes('')
    setActiveTab('stock')
  }

  const showPurchaseTicket = isTicketFieldEnabled(ticketSettings, 'purchase.assignEquipment')
  const showRequestTicket = isTicketFieldEnabled(ticketSettings, 'request.assignEquipment')

  const handleAddEquipmentSuccess = async (createdEquipmentIds?: string[]) => {
    setAddEquipmentDialogOpen(false)
    
    // If equipment was created, automatically assign it to the employee
    if (createdEquipmentIds && createdEquipmentIds.length > 0) {
      setAssigning(true)
      try {
        // Assign all created equipment to the employee
        const assignmentPromises = createdEquipmentIds.map((equipmentId) =>
          fetch('/api/assignments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              equipmentId,
              employeeId,
              purchaseTicket: purchaseTicket || null,
              requestTicket: requestTicket || null,
              notes: notes || null,
            }),
          })
        )

        const results = await Promise.all(assignmentPromises)
        const allSuccess = results.every((res) => res.ok)

        if (allSuccess) {
          toast.showSuccess(`Equipment created and assigned successfully`)
          onOpenChange(false)
          resetForm()
          if (onSuccess) {
            onSuccess()
          }
        } else {
          toast.showError('Equipment created but some assignments failed')
        }
      } catch (error) {
        console.error('Failed to assign equipment:', error)
        toast.showError('Equipment created but assignment failed')
      } finally {
        setAssigning(false)
      }
    } else {
      // Fallback: just refresh
      if (onSuccess) {
        onSuccess()
      }
    }
  }

  return (
    <>
      <DetailSidePanel open={open} onOpenChange={onOpenChange} title="Assign Equipment" description="Assign equipment or accessories from available office stock." size="wide" contentClassName="px-3 py-3 sm:px-4 sm:py-4">
          <div className="space-y-6">
            {activeTab === 'stock' ? (
              <>
                {/* Office Selector */}
                <div className="space-y-2">
                  <Label>Office *</Label>
                  <Select
                    value={selectedOfficeId}
                    onChange={(e) => {
                      setSelectedOfficeId(e.target.value)
                      setSelectedCategory('')
                      setSelectedEquipmentTypeName('')
                      setSelectedConfigId('')
                      setSelectedEquipmentId('')
                      setSelectedAccessoryId('')
                    }}
                  >
                    {offices.map((office) => (
                      <option key={office.id} value={office.id}>
                        {office.name}
                      </option>
                    ))}
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Default: {employeeOfficeName}
                  </p>
                </div>

                {/* Category Selector */}
                {selectedOfficeId && (
                  <div className="space-y-2">
                    <Label>Category</Label>
                    <Select
                      value={selectedCategory}
                      onChange={(e) => {
                        setSelectedCategory(e.target.value)
                        setSelectedEquipmentTypeName('')
                        setSelectedConfigId('')
                        setSelectedEquipmentId('')
                        setSelectedAccessoryId('')
                      }}
                    >
                      <option value="">All Categories</option>
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                {/* Equipment Type Name Selector */}
                {selectedCategory && (
                  <div className="space-y-2">
                    <Label>{selectedCategory === 'Accessories' ? 'Accessory product' : 'Equipment Type'}</Label>
                    <Select
                      value={selectedEquipmentTypeName}
                      onChange={async (e) => {
                        const typeName = e.target.value
                        setSelectedEquipmentTypeName(typeName)
                        setSelectedConfigId('')
                        setSelectedEquipmentId('')
                        
                        // Fetch equipment first to check available configurations
                        if (typeName && selectedOfficeId && selectedCategory) {
                          await fetchEquipment()
                        }
                      }}
                    >
                      <option value="">Select {selectedCategory === 'Accessories' ? 'Accessory Product' : 'Equipment Type'}</option>
                      {(selectedCategory === 'Accessories' ? accessoryProducts : uniqueEquipmentTypeNames).map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                {/* Config Selector - only show if multiple configurations available */}
                {selectedCategory !== 'Accessories' && selectedEquipmentTypeName && (() => {
                  const configs = getAvailableConfigurations(selectedEquipmentTypeName)
                  if (configs.length > 1) {
                    return (
                      <div className="space-y-2">
                        <Label>Config</Label>
                        <Select
                          value={selectedConfigId}
                          onChange={(e) => {
                            setSelectedConfigId(e.target.value)
                            setSelectedEquipmentId('')
                          }}
                        >
                          <option value="">Select Configuration</option>
                          {configs.map((config) => (
                            <option key={config.id} value={config.id}>
                              {config.specs} ({config.count} available)
                            </option>
                          ))}
                        </Select>
                      </div>
                    )
                  } else if (configs.length === 1) {
                    // A selector is unnecessary when only one stock configuration exists.
                    return null
                  }
                  
                  if (configs.length === 0 && !loading) {
                    return (
                      <div className="text-sm text-muted-foreground py-2">
                        No equipment available in stock for this type
                      </div>
                    )
                  }
                  
                  return null
                })()}

                {/* Equipment List */}
                {selectedOfficeId && (
                  <div className="space-y-2">
                    <Label>Available Equipment</Label>
                    {(selectedCategory === 'Accessories' ? loadingAccessories : loading) ? (
                      <div className="text-sm text-muted-foreground py-4">Loading equipment...</div>
                    ) : (selectedCategory === 'Accessories' ? filteredAccessories.length : filteredEquipment.length) === 0 ? (
                      <div className="text-sm text-muted-foreground py-4">
                        {!selectedCategory
                          ? 'Please select a category to view available equipment'
                          : !selectedEquipmentTypeName
                          ? 'Please select an equipment type to view available equipment'
                          : selectedEquipmentTypeName && getAvailableConfigurations(selectedEquipmentTypeName).length > 1 && !selectedConfigId
                          ? 'Please select a configuration to view available equipment'
                          : 'No equipment available in stock for the selected filters'}
                      </div>
                    ) : selectedCategory === 'Accessories' ? (
                      <div className="border rounded-lg max-h-60 overflow-y-auto">
                        {filteredAccessories.map((item) => (
                          <button type="button" key={item.id} onClick={() => setSelectedAccessoryId(item.id)} className={`w-full border-b p-3 text-left last:border-0 hover:bg-muted ${selectedAccessoryId === item.id ? 'bg-muted border-primary' : ''}`}>
                            <div className="flex items-start gap-3"><Package className="mt-0.5 h-5 w-5 text-muted-foreground" /><div className="min-w-0 flex-1"><div className="text-sm font-medium">{item.name}</div><div className="mt-1 text-xs text-muted-foreground">{item.assetTag ? `Asset: ${item.assetTag}` : 'No asset tag'}{item.serialNumber ? ` · SN: ${item.serialNumber}` : ''} · {item.accessoryCategory?.name || item.category || 'Uncategorized'}</div></div></div>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="border rounded-lg max-h-60 overflow-y-auto">
                        {filteredEquipment.map((eq) => {
                          const specs = [
                            eq.customCpu || eq.cpu,
                            eq.customRam || eq.ram,
                            eq.customStorage || eq.storage,
                            eq.customGpu || eq.gpu,
                          ]
                            .filter(Boolean)
                            .join(' / ')

                          return (
                            <button type="button"
                              key={eq.id}
                              onClick={() => setSelectedEquipmentId(eq.id)}
                              className={`w-full text-left p-3 border-b last:border-0 hover:bg-muted transition-colors ${
                                selectedEquipmentId === eq.id ? 'bg-muted border-primary' : ''
                              }`}
                            >
                              <div className="flex items-start gap-3">
                                <Package className="h-5 w-5 text-muted-foreground mt-0.5 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <div className="font-medium text-sm">{eq.equipmentType.name}</div>
                                  <div className="text-xs text-muted-foreground mt-1">
                                    {eq.serialNumber && <span>SN: {eq.serialNumber}</span>}
                                    {eq.imei && <span className="ml-2">IMEI: {eq.imei}</span>}
                                  </div>
                                  {specs && (
                                    <div className="text-xs text-muted-foreground mt-1">Specs: {specs}</div>
                                  )}
                                </div>
                                {selectedEquipmentId === eq.id && (
                                  <div className="text-primary">✓</div>
                                )}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Tickets and Notes */}
                {(showPurchaseTicket || showRequestTicket) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {showPurchaseTicket && (
                      <div className="space-y-2">
                        <Label>Purchase Ticket</Label>
                        <Input
                          value={purchaseTicket}
                          onChange={(e) => setPurchaseTicket(formatTicketInputWithFormat(e.target.value, ticketSettings?.purchaseFormat || 'PUR-XXXX'))}
                          placeholder={ticketSettings?.purchaseFormat || 'PUR-XXXX'}
                        />
                      </div>
                    )}
                    {showRequestTicket && (
                      <div className="space-y-2">
                        <Label>Request Ticket</Label>
                        <Input
                          value={requestTicket}
                          onChange={(e) => setRequestTicket(formatTicketInputWithFormat(e.target.value, ticketSettings?.requestFormat || 'REQ-XXXX'))}
                          placeholder={ticketSettings?.requestFormat || 'REQ-XXXX'}
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Notes</Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional notes..."
                    rows={3}
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false)
                      resetForm()
                    }}
                  >
                    Cancel
                  </Button>
                  <Button onClick={handleAssign} disabled={assigning || (selectedCategory === 'Accessories' ? !selectedAccessoryId : !selectedEquipmentId)}>
                    {assigning ? 'Assigning...' : `Assign ${selectedCategory === 'Accessories' ? 'Accessory' : 'Equipment'}`}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-4 p-4 border rounded-lg bg-muted/20">
                  <div className="text-sm text-muted-foreground">
                    Create new equipment and automatically assign it to this employee. The office is pre-selected to{' '}
                    <span className="font-medium">{employeeOfficeName}</span>.
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setAddEquipmentDialogOpen(true)}
                    className="w-full"
                  >
                    <Package className="h-4 w-4 mr-2" />
                    Add New Equipment
                  </Button>
                </div>

                {/* Tickets and Notes for New Order */}
                {(showPurchaseTicket || showRequestTicket) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {showPurchaseTicket && (
                      <div className="space-y-2">
                        <Label>Purchase Ticket *</Label>
                        <Input
                          value={purchaseTicket}
                          onChange={(e) => setPurchaseTicket(formatTicketInputWithFormat(e.target.value, ticketSettings?.purchaseFormat || 'PUR-XXXX'))}
                          placeholder={ticketSettings?.purchaseFormat || 'PUR-XXXX'}
                          required
                        />
                      </div>
                    )}
                    {showRequestTicket && (
                      <div className="space-y-2">
                        <Label>Request Ticket</Label>
                        <Input
                          value={requestTicket}
                          onChange={(e) => setRequestTicket(formatTicketInputWithFormat(e.target.value, ticketSettings?.requestFormat || 'REQ-XXXX'))}
                          placeholder={ticketSettings?.requestFormat || 'REQ-XXXX'}
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Notes</Label>
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional notes..."
                    rows={3}
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false)
                      resetForm()
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </>
            )}
          </div>
      </DetailSidePanel>

      {/* Add Equipment Dialog for New Order */}
      <AddEquipmentDialogGlobal
        open={addEquipmentDialogOpen}
        onOpenChange={setAddEquipmentDialogOpen}
        initialData={{
          officeId: employeeOfficeId,
          purchaseTicket: purchaseTicket || undefined,
        }}
        onSuccess={handleAddEquipmentSuccess}
      />
    </>
  )
}

export function AssignEquipmentToEmployeeDialog(props: AssignEquipmentToEmployeeDialogProps) {
  return useAssignEquipmentToEmployeeDialog(props)
}
