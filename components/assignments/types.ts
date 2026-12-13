export interface Assignment {
  id: string
  equipment: {
    id: string
    equipmentType: { name: string }
    assetTag: string | null
    serialNumber: string | null
    imei: string | null
  }
  employee: {
    id: string
    name: string
    office: { name: string }
  }
  assignedDate: string
  purchaseTicket: string | null
  requestTicket: string | null
  assignedBy?: {
    name: string
    username: string
  }
}

export interface GroupedAssignment {
  employeeId: string
  employee: {
    id: string
    name: string
    office: { name: string }
  }
  assignments: Assignment[]
  equipmentCount: number
}

export interface AssignmentFilters {
  officeIds: string[]
  dateFrom: string
  dateTo: string
}
