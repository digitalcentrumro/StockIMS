'use client'

import { createContext, useCallback, useContext, useMemo, useState, ReactNode } from 'react'

interface RecoverDialogInitialData {
  employeeId?: string
  equipmentIds?: string[]
}

interface TransferDialogInitialData {
  fromEmployeeId?: string
  equipmentIds?: string[]
}

interface AddEquipmentDialogInitialData {
  officeId?: string
  equipmentTypeId?: string
}

interface AssignEquipmentDialogInitialData {
  equipmentId?: string
  employeeId?: string
}

interface ActionDialogsContextType {
  openRecoverDialog: (initialData?: RecoverDialogInitialData) => void
  openTransferDialog: (initialData?: TransferDialogInitialData) => void
  openAddEquipmentDialog: (initialData?: AddEquipmentDialogInitialData) => void
  openAssignEquipmentDialog: (initialData?: AssignEquipmentDialogInitialData) => void
  recoverDialogOpen: boolean
  transferDialogOpen: boolean
  addEquipmentDialogOpen: boolean
  assignEquipmentDialogOpen: boolean
  recoverDialogInitialData: RecoverDialogInitialData | null
  transferDialogInitialData: TransferDialogInitialData | null
  addEquipmentDialogInitialData: AddEquipmentDialogInitialData | null
  assignEquipmentDialogInitialData: AssignEquipmentDialogInitialData | null
  setRecoverDialogOpen: (open: boolean) => void
  setTransferDialogOpen: (open: boolean) => void
  setAddEquipmentDialogOpen: (open: boolean) => void
  setAssignEquipmentDialogOpen: (open: boolean) => void
  onRecoverSuccess?: () => void
  onTransferSuccess?: () => void
  onAddEquipmentSuccess?: () => void
  onAssignEquipmentSuccess?: () => void
  setOnRecoverSuccess?: (callback: (() => void) | undefined) => void
  setOnTransferSuccess?: (callback: (() => void) | undefined) => void
  setOnAddEquipmentSuccess?: (callback: (() => void) | undefined) => void
  setOnAssignEquipmentSuccess?: (callback: (() => void) | undefined) => void
}

interface ActionDialogsProviderProps {
  children: ReactNode
}

const ActionDialogsContext = createContext<ActionDialogsContextType | undefined>(undefined)

function useActionDialogsProvider({ children }: ActionDialogsProviderProps) {
  const [recoverDialogOpen, setRecoverDialogOpen] = useState(false)
  const [transferDialogOpen, setTransferDialogOpen] = useState(false)
  const [addEquipmentDialogOpen, setAddEquipmentDialogOpen] = useState(false)
  const [assignEquipmentDialogOpen, setAssignEquipmentDialogOpen] = useState(false)
  const [recoverDialogInitialData, setRecoverDialogInitialData] = useState<RecoverDialogInitialData | null>(null)
  const [transferDialogInitialData, setTransferDialogInitialData] = useState<TransferDialogInitialData | null>(null)
  const [addEquipmentDialogInitialData, setAddEquipmentDialogInitialData] = useState<AddEquipmentDialogInitialData | null>(null)
  const [assignEquipmentDialogInitialData, setAssignEquipmentDialogInitialData] = useState<AssignEquipmentDialogInitialData | null>(null)
  const [onRecoverSuccess, setOnRecoverSuccess] = useState<(() => void) | undefined>(undefined)
  const [onTransferSuccess, setOnTransferSuccess] = useState<(() => void) | undefined>(undefined)
  const [onAddEquipmentSuccess, setOnAddEquipmentSuccess] = useState<(() => void) | undefined>(undefined)
  const [onAssignEquipmentSuccess, setOnAssignEquipmentSuccess] = useState<(() => void) | undefined>(undefined)

  const openRecoverDialog = useCallback((initialData?: RecoverDialogInitialData) => {
    setRecoverDialogInitialData(initialData || null)
    setRecoverDialogOpen(true)
  }, [])
  
  const openTransferDialog = useCallback((initialData?: TransferDialogInitialData) => {
    setTransferDialogInitialData(initialData || null)
    setTransferDialogOpen(true)
  }, [])

  const openAddEquipmentDialog = useCallback((initialData?: AddEquipmentDialogInitialData) => {
    setAddEquipmentDialogInitialData(initialData || null)
    setAddEquipmentDialogOpen(true)
  }, [])

  const openAssignEquipmentDialog = useCallback((initialData?: AssignEquipmentDialogInitialData) => {
    setAssignEquipmentDialogInitialData(initialData || null)
    setAssignEquipmentDialogOpen(true)
  }, [])

  const value = useMemo(() => ({
    openRecoverDialog,
    openTransferDialog,
    openAddEquipmentDialog,
    openAssignEquipmentDialog,
    recoverDialogOpen,
    transferDialogOpen,
    addEquipmentDialogOpen,
    assignEquipmentDialogOpen,
    recoverDialogInitialData,
    transferDialogInitialData,
    addEquipmentDialogInitialData,
    assignEquipmentDialogInitialData,
    setRecoverDialogOpen,
    setTransferDialogOpen,
    setAddEquipmentDialogOpen,
    setAssignEquipmentDialogOpen,
    onRecoverSuccess,
    onTransferSuccess,
    onAddEquipmentSuccess,
    onAssignEquipmentSuccess,
    setOnRecoverSuccess,
    setOnTransferSuccess,
    setOnAddEquipmentSuccess,
    setOnAssignEquipmentSuccess,
  }), [
    openRecoverDialog,
    openTransferDialog,
    openAddEquipmentDialog,
    openAssignEquipmentDialog,
    recoverDialogOpen,
    transferDialogOpen,
    addEquipmentDialogOpen,
    assignEquipmentDialogOpen,
    recoverDialogInitialData,
    transferDialogInitialData,
    addEquipmentDialogInitialData,
    assignEquipmentDialogInitialData,
    onRecoverSuccess,
    onTransferSuccess,
    onAddEquipmentSuccess,
    onAssignEquipmentSuccess,
  ])

  return (
    <ActionDialogsContext.Provider value={value}>
      {children}
    </ActionDialogsContext.Provider>
  )
}

export function ActionDialogsProvider(props: ActionDialogsProviderProps) {
  return useActionDialogsProvider(props)
}


export function useActionDialogs() {
  const context = useContext(ActionDialogsContext)
  if (context === undefined) {
    throw new Error('useActionDialogs must be used within ActionDialogsProvider')
  }
  return context
}
