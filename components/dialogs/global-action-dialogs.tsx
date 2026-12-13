'use client'

import { useActionDialogs } from '@/components/providers/action-dialogs-provider'
import { RecoverEquipmentDialogGlobal } from './recover-equipment-dialog-global'
import { TransferEquipmentDialogGlobal } from './transfer-equipment-dialog-global'
import { AddEquipmentDialogGlobal } from './add-equipment-dialog-global'
import { AssignEquipmentDialogGlobal } from './assign-equipment-dialog-global'

/**
 * GlobalActionDialogs component that renders dialogs globally
 * These dialogs can be opened from anywhere without navigation
 */
export function GlobalActionDialogs() {
  const { 
    recoverDialogOpen, 
    transferDialogOpen,
    addEquipmentDialogOpen,
    assignEquipmentDialogOpen,
    setRecoverDialogOpen, 
    setTransferDialogOpen,
    setAddEquipmentDialogOpen,
    setAssignEquipmentDialogOpen,
    recoverDialogInitialData,
    transferDialogInitialData,
    addEquipmentDialogInitialData,
    assignEquipmentDialogInitialData,
    onRecoverSuccess,
    onTransferSuccess,
    onAddEquipmentSuccess,
    onAssignEquipmentSuccess,
  } = useActionDialogs()

  return (
    <>
      {addEquipmentDialogOpen && (
        <AddEquipmentDialogGlobal
          open={addEquipmentDialogOpen}
          onOpenChange={setAddEquipmentDialogOpen}
          initialData={addEquipmentDialogInitialData || undefined}
          onSuccess={onAddEquipmentSuccess}
        />
      )}
      {recoverDialogOpen && (
        <RecoverEquipmentDialogGlobal
          open={recoverDialogOpen}
          onOpenChange={setRecoverDialogOpen}
          initialData={recoverDialogInitialData || undefined}
          onSuccess={onRecoverSuccess}
        />
      )}
      {transferDialogOpen && (
        <TransferEquipmentDialogGlobal
          open={transferDialogOpen}
          onOpenChange={setTransferDialogOpen}
          initialData={transferDialogInitialData || undefined}
          onSuccess={onTransferSuccess}
        />
      )}
      {assignEquipmentDialogOpen && (
        <AssignEquipmentDialogGlobal
          open={assignEquipmentDialogOpen}
          onOpenChange={setAssignEquipmentDialogOpen}
          initialData={assignEquipmentDialogInitialData || undefined}
          onSuccess={onAssignEquipmentSuccess}
        />
      )}
    </>
  )
}
