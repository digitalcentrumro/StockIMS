'use client'

import { useEffect, useState, useMemo, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Package } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { formatTicketInputWithFormat } from '@/lib/utils/validation'
import { useTicketSettings } from '@/lib/hooks/use-jira-config'
import { isTicketFieldEnabled } from '@/lib/ticket-settings'
import { useQuery, useQueryClient } from '@tanstack/react-query'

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

interface AssignEquipmentToOfficeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  officeId: string
  officeName: string
  onSuccess?: () => void
}

function useAssignEquipmentToOfficeDialog({
  open,
  onOpenChange,
  officeId,
  officeName,
  onSuccess,}: AssignEquipmentToOfficeDialogProps) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const { settings: ticketSettings } = useTicketSettings()
  const { data: equipmentCategories = [] } = useQuery<Array<{ id: string; name: string; assignmentType: string }>>({
    queryKey: ['equipment-categories'],
    queryFn: async () => {
      const res = await fetch('/api/equipment-categories')
      if (!res.ok) {
        throw new Error('Failed to fetch equipment categories')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
    enabled: open,
  })
  const { data: allEquipmentTypes = [] } = useQuery<EquipmentType[]>({
    queryKey: ['equipment-types'],
    queryFn: async () => {
      const res = await fetch('/api/equipment-types')
      if (!res.ok) {
        throw new Error('Failed to fetch equipment types')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
    enabled: open,
  })
  const [formData, setFormData] = useState({
    category: '',
    equipmentTypeId: '',
    quantity: 1,
    purchaseTicket: '',
    requestTicket: '',
  })
  const [assigning, setAssigning] = useState(false)
  const showPurchaseTicket = isTicketFieldEnabled(ticketSettings, 'purchase.assignEquipment')
  const showRequestTicket = isTicketFieldEnabled(ticketSettings, 'request.assignEquipment')

  const officeCategoryNames = useMemo(() => new Set(
    equipmentCategories.reduce<string[]>((names, category) => {
      if (category.assignmentType === 'OFFICE') {
        names.push(category.name)
      }
      return names
    }, [])
  ), [equipmentCategories])

  const equipmentTypes = useMemo(
    () => officeCategoryNames.size > 0
      ? allEquipmentTypes.filter((type) => officeCategoryNames.has(type.category))
      : [],
    [allEquipmentTypes, officeCategoryNames]
  )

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

  // Get unique categories (only OFFICE categories)
  const categories = useMemo(() => {
    const officeCategoryNames = new Set(
      equipmentCategories.reduce<string[]>((names, cat) => {
        if (cat.assignmentType === 'OFFICE') {
          names.push(cat.name)
        }
        return names
      }, [])
    )
    return Array.from(new Set(equipmentTypes.map(t => t.category)))
      .filter(cat => officeCategoryNames.has(cat))
      .sort()
  }, [equipmentTypes, equipmentCategories])

  // Filter equipment types by selected category
  const filteredEquipmentTypes = useMemo(() => {
    if (!formData.category) return []
    return equipmentTypes
      .filter(t => t.category === formData.category)
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [equipmentTypes, formData.category])

  // Listen for category, equipment type, specs, and offices changes
  useEffect(() => {
    const handleCategoryChange = () => {
      void queryClient.invalidateQueries({ queryKey: ['equipment-categories'] })
    }
    const handleEquipmentTypeChange = () => {
      void queryClient.invalidateQueries({ queryKey: ['equipment-types'] })
    }
    const handleOfficesChange = () => {
      // Offices are passed as props, so we don't need to refetch here
      // But we could trigger a parent refresh if needed
    }

    window.addEventListener('equipmentCategoriesChanged', handleCategoryChange)
    window.addEventListener('equipmentTypesChanged', handleEquipmentTypeChange)
    window.addEventListener('officesChanged', handleOfficesChange)

    return () => {
      window.removeEventListener('equipmentCategoriesChanged', handleCategoryChange)
      window.removeEventListener('equipmentTypesChanged', handleEquipmentTypeChange)
      window.removeEventListener('officesChanged', handleOfficesChange)
    }
  }, [queryClient])

  const handleAssign = async () => {
    if (!formData.category) {
      toast.showWarning('Please select category')
      return
    }
    if (!formData.equipmentTypeId) {
      toast.showWarning('Please select equipment type')
      return
    }
    if (formData.quantity < 1) {
      toast.showWarning('Quantity must be at least 1')
      return
    }

    setAssigning(true)
    try {
      // Create equipment
      const createRes = await fetch('/api/equipment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentTypeId: formData.equipmentTypeId,
          officeId: officeId,
          quantity: formData.quantity,
          purchaseTicket: formData.purchaseTicket || null,
          serialNumber: null, // Office equipment doesn't need serial numbers
          imei: null,
        }),
      })

      if (!createRes.ok) {
        const error = await createRes.json()
        toast.showError(error.error || 'Failed to create equipment')
        setAssigning(false)
        return
      }

      const responseData = await createRes.json()
      const equipmentIds = responseData.equipmentIds || (responseData.id ? [responseData.id] : [])

      if (equipmentIds.length === 0) {
        toast.showError('No equipment was created')
        setAssigning(false)
        return
      }

      // Assign all created equipment to the office
      const assignmentPromises = equipmentIds.map((equipmentId: string) =>
        fetch('/api/office-equipment-assignments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            equipmentId,
            officeId,
            purchaseTicket: formData.purchaseTicket || null,
            requestTicket: formData.requestTicket || null,
            notes: null,
          }),
        })
      )

      const results = await Promise.all(assignmentPromises)
      const allSuccess = results.every((res) => res.ok)

      if (allSuccess) {
        toast.showSuccess(`Equipment created and assigned to office successfully`)
        onOpenChange(false)
        resetForm()
        if (onSuccess) {
          onSuccess()
        }
      } else {
        const failedCount = results.filter((res) => !res.ok).length
        toast.showError(`${equipmentIds.length - failedCount} equipment created, but ${failedCount} assignment(s) failed`)
      }
    } catch (error) {
      console.error('Failed to assign equipment to office:', error)
      toast.showError('Failed to assign equipment to office')
    } finally {
      setAssigning(false)
    }
  }

  const resetForm = () => {
    setFormData({
      category: '',
      equipmentTypeId: '',
      quantity: 1,
      purchaseTicket: '',
      requestTicket: '',
    })
  }

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetForm()
    }
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Assign Equipment to Office</DialogTitle>
          <DialogDescription>
            Create and assign equipment to {officeName}. Only equipment with OFFICE assignment type categories are available.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-6">
          {/* Category Selector */}
          <div className="space-y-2">
            <Label>Category *</Label>
            <Select
              value={formData.category}
              onChange={(e) => {
                setFormData({
                  ...formData,
                  category: e.target.value,
                  equipmentTypeId: '', // Reset equipment type when category changes
                })
              }}
            >
              <option value="">Select category</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>
          </div>

          {/* Equipment Type Selector */}
          {formData.category && (
            <div className="space-y-2">
              <Label>Equipment Type *</Label>
              <Select
                value={formData.equipmentTypeId}
                onChange={(e) => {
                  setFormData({
                    ...formData,
                    equipmentTypeId: e.target.value,
                  })
                }}
              >
                <option value="">Select equipment type</option>
                {filteredEquipmentTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {getEquipmentTypeDisplayName(type)}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {/* Quantity */}
          <div className="space-y-2">
            <Label>Quantity *</Label>
            <Input
              type="number"
              min="1"
              value={formData.quantity}
              onChange={(e) => {
                const quantity = Math.max(1, parseInt(e.target.value) || 1)
                setFormData({ ...formData, quantity })
              }}
            />
          </div>

          {/* Tickets */}
          {(showPurchaseTicket || showRequestTicket) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {showPurchaseTicket && (
                <div className="space-y-2">
                  <Label>Purchase Ticket</Label>
                  <Input
                    value={formData.purchaseTicket}
                    onChange={(e) => setFormData({ ...formData, purchaseTicket: formatTicketInputWithFormat(e.target.value, ticketSettings?.purchaseFormat || 'PUR-XXXX') })}
                    placeholder={ticketSettings?.purchaseFormat || 'PUR-XXXX'}
                  />
                </div>
              )}
              {showRequestTicket && (
                <div className="space-y-2">
                  <Label>Request Ticket</Label>
                  <Input
                    value={formData.requestTicket}
                    onChange={(e) => setFormData({ ...formData, requestTicket: formatTicketInputWithFormat(e.target.value, ticketSettings?.requestFormat || 'REQ-XXXX') })}
                    placeholder={ticketSettings?.requestFormat || 'REQ-XXXX'}
                  />
                </div>
              )}
            </div>
          )}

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
            <Button
              onClick={handleAssign}
              disabled={assigning || !formData.category || !formData.equipmentTypeId}
            >
              {assigning ? 'Creating and Assigning...' : 'Assign to Office'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function AssignEquipmentToOfficeDialog(props: AssignEquipmentToOfficeDialogProps) {
  return useAssignEquipmentToOfficeDialog(props)
}
