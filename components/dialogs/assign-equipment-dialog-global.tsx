'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { SmartEmployeeLookup } from '@/components/ui/smart-employee-lookup'
import { useToast } from '@/components/providers/toast-context'
import { useSmartDefaults } from '@/lib/hooks/use-smart-defaults'
import { useTicketSettings } from '@/lib/hooks/use-jira-config'
import { isTicketFieldEnabled } from '@/lib/ticket-settings'
import { formatTicketInputWithFormat } from '@/lib/utils/validation'

interface AssignEquipmentDialogGlobalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialData?: {
    equipmentId?: string
    employeeId?: string
  }
  onSuccess?: () => void
}

function useAssignEquipmentDialogGlobal({
  open,
  onOpenChange,
  initialData,
  onSuccess,
}: AssignEquipmentDialogGlobalProps) {
  const toast = useToast()
  const router = useRouter()
  const { getDefaultOffice } = useSmartDefaults()
  const { settings: ticketSettings } = useTicketSettings()
  const [selectedEmployeeOverride, setSelectedEmployeeOverride] = useState<string | null>(null)
  const [purchaseTicket, setPurchaseTicket] = useState('')
  const [requestTicket, setRequestTicket] = useState('')
  const [notes, setNotes] = useState('')
  const [assigning, setAssigning] = useState(false)
  const selectedEmployeeId = selectedEmployeeOverride ?? initialData?.employeeId ?? ''

  const resetForm = () => {
    setSelectedEmployeeOverride(null)
    setPurchaseTicket('')
    setRequestTicket('')
    setNotes('')
  }
  const showPurchaseTicket = isTicketFieldEnabled(ticketSettings, 'purchase.assignEquipment')
  const showRequestTicket = isTicketFieldEnabled(ticketSettings, 'request.assignEquipment')

  const handleAssign = async () => {
    if (!selectedEmployeeId || !initialData?.equipmentId) {
      toast.showWarning('Please select an employee')
      return
    }

    setAssigning(true)
    try {
      const res = await fetch('/api/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          equipmentId: initialData.equipmentId,
          employeeId: selectedEmployeeId,
          purchaseTicket: purchaseTicket || null,
          requestTicket: requestTicket || null,
          notes: notes || null,
        }),
      })

      if (res.ok) {
        toast.showSuccess('Equipment assigned successfully')
        onOpenChange(false)
        if (onSuccess) {
          onSuccess()
        } else {
          router.refresh()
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

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetForm()
    }
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Assign Equipment</DialogTitle>
          <DialogDescription>Assign equipment to an employee</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Employee</Label>
            <SmartEmployeeLookup
              value={selectedEmployeeId}
              onChange={(employeeId) => setSelectedEmployeeOverride(employeeId)}
              context="assign-equipment"
              placeholder="Select or search active employees…"
            />
          </div>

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
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleAssign} disabled={assigning || !selectedEmployeeId}>
              {assigning ? 'Assigning...' : 'Assign Equipment'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function AssignEquipmentDialogGlobal(props: AssignEquipmentDialogGlobalProps) {
  return useAssignEquipmentDialogGlobal(props)
}










