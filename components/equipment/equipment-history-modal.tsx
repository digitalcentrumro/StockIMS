'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import {
  ClockCounterClockwise,
  MagnifyingGlass,
  FunnelSimple,
  DownloadSimple,
  User,
  ArrowRight,
  FileText,
  ArrowClockwise,
  Package,
  Wrench,
} from '@phosphor-icons/react'
import { format, formatDistanceToNow } from 'date-fns'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { useToast } from '@/components/providers/toast-context'
import { exportAssetHistoryWorkbook } from '@/lib/client-history-export'
import { searchPlaceholder } from '@/lib/search-contracts'

const Download = DownloadSimple
const Filter = FunnelSimple
const History = ClockCounterClockwise
const RefreshCw = ArrowClockwise
const Search = MagnifyingGlass

interface TimelineEvent {
  id: string
  type: 'audit' | 'assignment' | 'transfer' | 'note' | 'status_change' | 'maintenance'
  action: string
  entity?: string
  createdAt: string
  user?: {
    id: string
    name?: string
    username?: string
  }
  employee?: {
    id: string
    name: string
    office?: {
      id?: string
      name: string
    }
  }
  fromEmployee?: {
    id: string
    name: string
  }
  toEmployee?: {
    id: string
    name: string
  }
  fromOffice?: {
    id: string
    name: string
  }
  toOffice?: {
    id: string
    name: string
  }
  details?: string
  humanReadableDetails?: string
  enrichedDetails?: any
  note?: string
  fromStatus?: string
  toStatus?: string
  reason?: string
  purchaseTicket?: string
  requestTicket?: string
  notes?: string
  maintenanceRecordId?: string
  issue?: string | null
  provider?: string | null
  rmaTicket?: string | null
  resolution?: string | null
  attachmentName?: string | null
  attachmentCount?: number
  changedFields?: string[]
  status?: string
}

interface EquipmentHistoryModalProps {
  equipmentId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface EquipmentHistoryResponse {
  events: TimelineEvent[]
  equipment: {
    id: string
    name: string
    assetTag: string | null
    serialNumber: string | null
  }
}

const getEventIcon = (event: TimelineEvent) => {
  switch (event.type) {
    case 'assignment':
      return <User className="h-4 w-4" />
    case 'transfer':
      return <ArrowRight className="h-4 w-4" />
    case 'note':
      return <FileText className="h-4 w-4" />
    case 'status_change':
      return <RefreshCw className="h-4 w-4" />
    case 'maintenance':
      return <Wrench className="h-4 w-4" />
    default:
      return <Package className="h-4 w-4" />
  }
}

const getEventColor = (event: TimelineEvent) => {
  switch (event.type) {
    case 'assignment':
      return 'bg-blue-500'
    case 'transfer':
      return 'bg-purple-500'
    case 'note':
      return 'bg-green-500'
    case 'status_change':
      return 'bg-orange-500'
    case 'maintenance':
      return 'bg-amber-500'
    default:
      return 'bg-gray-500'
  }
}

const formatStatus = (status: string): string => {
  const labels: Record<string, string> = {
    IN_STOCK: 'In Stock',
    ASSIGNED: 'Assigned',
    TRANSFERRED: 'Needs Retrieval',
    NEEDS_RETRIEVAL: 'Needs Retrieval',
    IN_REPAIR: 'In Repair',
    RECOVERED: 'Recovered',
    RETIRED: 'Retired',
    OFFICE_EQUIPMENT: 'Office Equipment',
  }
  return labels[status] || status.split('_').map(word => word.charAt(0) + word.slice(1).toLowerCase()).join(' ')
}

const getEventDescription = (event: TimelineEvent, allEvents: TimelineEvent[]): string | null => {
  switch (event.type) {
    case 'assignment':
      if (event.employee) {
        const officeText = event.employee.office ? ` (${event.employee.office.name})` : ''
        return `Assigned to ${event.employee.name}${officeText}`
      }
      return 'Assigned to employee'

    case 'transfer':
      if (event.fromEmployee && event.toEmployee) {
        return `Transferred from ${event.fromEmployee.name} to ${event.toEmployee.name}`
      }
      if (event.fromOffice && event.toOffice) {
        return `Transferred from ${event.fromOffice.name} to ${event.toOffice.name}`
      }
      return 'Equipment transferred'

    case 'note': {
      const noteText = event.note || ''
      const preview = noteText.length > 100 ? noteText.substring(0, 100) + '...' : noteText
      return preview || 'Note added'
    }

    case 'status_change':
      if (event.fromStatus && event.toStatus) {
        const fromStatusText = formatStatus(event.fromStatus)
        const toStatusText = formatStatus(event.toStatus)
        return `Status changed from ${fromStatusText} to ${toStatusText}`
      }
      return 'Status changed'

    case 'maintenance':
      if (event.action === 'SEND_TO_REPAIR') return `Maintenance report: sent to repair${event.issue ? ` — ${event.issue}` : ''}${event.provider ? ` (${event.provider})` : ''}`
      if (event.action === 'RETURN_FROM_REPAIR') return `Maintenance report: returned from repair${event.resolution ? ` — ${event.resolution}` : ''}`
      if (event.action === 'DELETE') return `Maintenance report deleted${event.issue ? ` — ${event.issue}` : ''}`
      if (event.action === 'EDIT') return `Maintenance report edited${event.changedFields?.length ? ` (${event.changedFields.join(', ')})` : ''}`
      if (event.action === 'ATTACHMENT_DELETED') return `Maintenance attachment deleted: ${event.attachmentName || 'Attachment'}`
      if (event.action === 'ATTACHMENT_ADDED') return `Maintenance attachment added: ${event.attachmentName || 'Attachment'}`
      return 'Maintenance report updated'

    case 'audit':
      if (event.action === 'UPDATE' && event.entity === 'Equipment') {
        try {
          const details = event.details ? JSON.parse(event.details) : {}

          if (details.oldStatus && details.newStatus) {
            return null
          }

          const changes: string[] = []

          if (details.oldSerialNumber !== undefined && details.serialNumber !== details.oldSerialNumber) {
            changes.push(`Serial number changed from "${details.oldSerialNumber || 'N/A'}" to "${details.serialNumber || 'N/A'}"`)
          }

          if (details.oldImei !== undefined && details.imei !== details.oldImei) {
            changes.push(`IMEI changed from "${details.oldImei || 'N/A'}" to "${details.imei || 'N/A'}"`)
          }

          if (details.oldCpu !== undefined && details.cpu !== details.oldCpu) {
            changes.push(`CPU changed from "${details.oldCpu || 'N/A'}" to "${details.cpu || 'N/A'}"`)
          }
          if (details.oldRam !== undefined && details.ram !== details.oldRam) {
            changes.push(`RAM changed from "${details.oldRam || 'N/A'}" to "${details.ram || 'N/A'}"`)
          }
          if (details.oldStorage !== undefined && details.storage !== details.oldStorage) {
            changes.push(`Storage changed from "${details.oldStorage || 'N/A'}" to "${details.storage || 'N/A'}"`)
          }
          if (details.oldGpu !== undefined && details.gpu !== details.oldGpu) {
            changes.push(`GPU changed from "${details.oldGpu || 'N/A'}" to "${details.gpu || 'N/A'}"`)
          }

          if (changes.length > 0) {
            return changes.join('. ')
          }

          if (event.humanReadableDetails) {
            return event.humanReadableDetails
          }

          return 'Equipment updated'
        } catch {
          if (event.humanReadableDetails) {
            return event.humanReadableDetails
          }
          return 'Equipment updated'
        }
      } else if (event.action === 'CREATE') {
        const enriched = (event as any).enrichedDetails
        if (enriched) {
          if (enriched.isOnboarding && enriched.assignedEmployee) {
            return `Equipment created and assigned to ${enriched.assignedEmployee.name} during onboarding process`
          } else if (enriched.office) {
            return `Equipment created and added to inventory for ${enriched.office.name} Office`
          }
        }
        return 'Equipment created and added to inventory'
      } else if (event.action === 'DELETE') {
        return 'Equipment removed from inventory'
      } else if (event.action === 'RECOVER' && event.entity === 'Equipment') {
        const enriched = (event as any).enrichedDetails
        if (enriched) {
          const fromEmployee = enriched.fromEmployee
          const toEmployee = enriched.toEmployee
          const toOffice = enriched.toOffice

          if (fromEmployee) {
            let message = `Recover Equipment from ${fromEmployee.name}`
            if (fromEmployee.office) {
              message += ` under ${fromEmployee.office.name}`
            }

            if (toOffice) {
              message += ` - Recovered to ${toOffice.name}`
            } else if (toEmployee) {
              message += ` - Recovered to ${toEmployee.name}`
            } else {
              message += ` - Recovered`
            }

            return message
          }
        }
        return 'Recover Equipment'
      } else if (event.action === 'ASSIGN' && event.entity === 'Assignment') {
        const enriched = (event as any).enrichedDetails
        if (enriched) {
          const employee = enriched.employee
          if (employee) {
            return `Assign Equipment to ${employee.name}`
          }
        }
        const relatedAssignment = allEvents.find(e =>
          e.type === 'assignment' &&
          Math.abs(new Date(e.createdAt).getTime() - new Date(event.createdAt).getTime()) < 10000
        )
        if (relatedAssignment?.employee) {
          return `Assign Equipment to ${relatedAssignment.employee.name}`
        }
        return 'Assign Equipment'
      }

      if (event.entity === 'InventoryComponent' && event.humanReadableDetails) {
        return event.humanReadableDetails
      }

      if (event.humanReadableDetails) {
        return event.humanReadableDetails
      }

      return `${event.action} - ${event.entity || 'Equipment'}`

    default:
      return 'Unknown event'
  }
}

function useEquipmentHistoryModal({ equipmentId, open, onOpenChange}: EquipmentHistoryModalProps) {
  const router = useRouter()
  const toast = useToast()
  const { data: historyData, isLoading: loading } = useQuery<EquipmentHistoryResponse>({
    queryKey: ['equipment', equipmentId, 'history'],
    queryFn: async () => {
      const res = await fetch(`/api/equipment/${equipmentId}/history`)
      if (!res.ok) {
        throw new Error('Failed to fetch equipment history')
      }
      const data = await res.json()
      return { events: data.events || [], equipment: data.equipment }
    },
    enabled: open && Boolean(equipmentId),
  })
  const events = historyData?.events || []
  const equipment = historyData?.equipment
  const [filterType, setFilterType] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [exporting, setExporting] = useState(false)

  const handleModalOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setFilterType('all')
      setSearchQuery('')
    }
    onOpenChange(nextOpen)
  }

  // The history endpoint returns the canonical merged lifecycle timeline.
  const combinedEvents = [...events]
  
  // Remove duplicates: if we have both an audit log UPDATE with status change and a status history entry
  // for the same time, prefer the status history entry (it has more details)
  // Also remove duplicate status change events
  const seenStatusChanges = new Set<string>()
  const deduplicatedEvents = combinedEvents.filter((event, index, self) => {
    // Skip audit log UPDATE events that are status changes if we have a status history entry
    if (event.type === 'audit' && event.action === 'UPDATE' && event.entity === 'Equipment') {
      try {
        const details = event.details ? JSON.parse(event.details) : {}
        if (details.oldStatus && details.newStatus) {
          // Check if there's a status history entry for the same time (within 2 seconds)
          const hasStatusHistoryEntry = self.some(e => 
            e.type === 'status_change' &&
            e.fromStatus === details.oldStatus &&
            e.toStatus === details.newStatus &&
            Math.abs(new Date(e.createdAt).getTime() - new Date(event.createdAt).getTime()) < 2000
          )
          if (hasStatusHistoryEntry) {
            return false // Skip this audit log, we have the status history entry
          }
        }
      } catch {
        // If parsing fails, keep the event
      }
    }
    
    // Deduplicate status change events
    if (event.type === 'status_change') {
      const statusChangeKey = `${event.fromStatus}-${event.toStatus}-${Math.floor(new Date(event.createdAt).getTime() / 1000)}-${event.user?.id || ''}`
      if (seenStatusChanges.has(statusChangeKey)) {
        return false // Skip duplicate status change
      }
      seenStatusChanges.add(statusChangeKey)
    }
    
    return true
  })

  // Sort by date (oldest first for timeline, then reverse for display)
  const sortedEvents = deduplicatedEvents.sort((a, b) => 
    new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  )

  // Filter out events with null descriptions (skipped duplicates)
  let allEvents = sortedEvents.filter(event => {
    const description = getEventDescription(event, sortedEvents)
    return description !== null
  })

  // Hide assignment events that are already represented in a status change message
  // (when status changes to ASSIGNED and there's an assignment event at the same time)
  allEvents = allEvents.filter(event => {
    if (event.type === 'assignment') {
      // Check if there's a status change event that already includes this assignment
      const relatedStatusChange = sortedEvents.find(e => 
        e.type === 'status_change' &&
        e.toStatus === 'ASSIGNED' &&
        Math.abs(new Date(e.createdAt).getTime() - new Date(event.createdAt).getTime()) < 10000
      )
      if (relatedStatusChange) {
        // Check if the status change message will include the assignment details
        const statusChangeDesc = getEventDescription(relatedStatusChange, sortedEvents)
        if (statusChangeDesc && event.employee && statusChangeDesc.includes(event.employee.name)) {
          return false // Hide this assignment, it's already in the status change message
        }
      }
    }
    return true
  })

  // Reverse to show newest first for display
  allEvents = allEvents.reverse()

  const filteredEvents = allEvents.filter(event => {
    if (filterType !== 'all' && event.type !== filterType) {
      return false
    }
    if (searchQuery) {
      const description = getEventDescription(event, allEvents)
      if (!description) return false
      const user = event.user?.name?.toLowerCase() || event.user?.username?.toLowerCase() || ''
      return description.toLowerCase().includes(searchQuery.toLowerCase()) || user.includes(searchQuery.toLowerCase())
    }
    return true
  })

  // Get first and last events for display
  const firstEvent = filteredEvents.length > 0 ? filteredEvents[filteredEvents.length - 1] : null
  const lastEvent = filteredEvents.length > 0 ? filteredEvents[0] : null

  const handleExport = async () => {
    if (!equipment || exporting) return
    setExporting(true)
    try {
      await exportAssetHistoryWorkbook({
        assetKind: 'Equipment',
        assetName: equipment.name,
        assetTag: equipment.assetTag,
        serialNumber: equipment.serialNumber,
        events: filteredEvents.map((event) => ({
          date: event.createdAt,
          eventType: event.type.replaceAll('_', ' '),
          action: event.action.replaceAll('_', ' '),
          actor: event.user?.name || event.user?.username || 'Unknown',
          description: getEventDescription(event, allEvents) || 'Unknown event',
        })),
      })
      toast.showSuccess('Equipment history exported successfully')
    } catch (error) {
      console.error('Failed to export equipment history:', error)
      toast.showError('Failed to export equipment history')
    } finally {
      setExporting(false)
    }
  }

  return (
    <DetailSidePanel
      size="wide"
      open={open}
      onOpenChange={handleModalOpenChange}
      title="Equipment history"
      description={equipment ? `Timeline and status events for ${equipment.assetTag || equipment.serialNumber || equipment.name}` : undefined}
      contentClassName="space-y-4 p-4"
    >
          {/* Filters */}
          <Card className="border-border/80 bg-card shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2 flex-1">
                  <Search className="h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder={searchPlaceholder('equipmentHistory')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="max-w-sm"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Filter className="h-4 w-4 text-muted-foreground" />
                  <Select
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value)}
                  >
                    <option value="all">All Events</option>
                    <option value="audit">Audit Logs</option>
                    <option value="assignment">Assignments</option>
                    <option value="transfer">Transfers</option>
                    <option value="note">Notes</option>
                    <option value="status_change">Status Changes</option>
                    <option value="maintenance">Maintenance</option>
                  </Select>
                </div>
                <Button onClick={() => void handleExport()} variant="outline" size="sm" disabled={!equipment || exporting}>
                  <Download className="h-4 w-4 mr-2" />
                  {exporting ? 'Exporting...' : 'Export Excel'}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Timeline */}
          <Card className="border-border/80 bg-card shadow-sm">
            <CardHeader>
              <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-[0.7em]">
                <History className="h-4 w-4" />
                Timeline ({filteredEvents.length} events)
              </CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="text-center py-12 text-muted-foreground">
                  <History className="h-12 w-12 mx-auto mb-4 opacity-50 animate-pulse" />
                  <p className="text-lg font-medium">Loading equipment history...</p>
                </div>
              ) : filteredEvents.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <History className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p className="text-lg font-medium">No events found</p>
                  <p className="text-sm mt-1">
                    {searchQuery || filterType !== 'all' 
                      ? 'Try adjusting your filters' 
                      : 'This equipment has no history yet'}
                  </p>
                </div>
              ) : (
                <div className="relative">
                  {/* Timeline line */}
                  <div className="absolute left-6 top-0 bottom-0 w-0.5 bg-border"></div>
                  
                  <div className="space-y-6">
                    {filteredEvents.map((event) => (
                      <div key={event.id} className="relative flex items-start gap-4">
                        {/* Timeline dot */}
                        <div className={`relative z-10 ${getEventColor(event)} rounded-full p-2 text-white`}>
                          {getEventIcon(event)}
                        </div>
                        
                        {/* Event content */}
                        <div className="flex-1 bg-muted/30 rounded-lg p-4 border">
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <span className="text-sm font-semibold capitalize">
                                  {event.type.replace('_', ' ')}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  {formatDistanceToNow(new Date(event.createdAt), { addSuffix: true })}
                                </span>
                              </div>
                              <div className="text-sm text-foreground mb-2">
                                {(() => {
                                  const description = getEventDescription(event, allEvents)
                                  if (!description) return null

                                  if (event.type === 'assignment' && event.employee) {
                                    return (
                                      <>
                                        Assigned to{' '}
                                        <Link
                                          href={`/employees/${event.employee.id}`}
                                          className="font-medium text-primary hover:underline"
                                          onClick={() => handleModalOpenChange(false)}
                                        >
                                          {event.employee.name}
                                        </Link>
                                        {event.employee.office ? ` (${event.employee.office.name})` : ''}
                                      </>
                                    )
                                  }

                                  if (event.type === 'transfer' && event.fromEmployee?.id && event.toEmployee?.id) {
                                    return (
                                      <>
                                        Transferred from{' '}
                                        <Link
                                          href={`/employees/${event.fromEmployee.id}`}
                                          className="font-medium text-primary hover:underline"
                                          onClick={() => handleModalOpenChange(false)}
                                        >
                                          {event.fromEmployee.name}
                                        </Link>
                                        {' '}to{' '}
                                        <Link
                                          href={`/employees/${event.toEmployee.id}`}
                                          className="font-medium text-primary hover:underline"
                                          onClick={() => handleModalOpenChange(false)}
                                        >
                                          {event.toEmployee.name}
                                        </Link>
                                      </>
                                    )
                                  }

                                  const enrichedEmployee = event.enrichedDetails?.employee || event.enrichedDetails?.fromEmployee
                                  if (enrichedEmployee?.id && enrichedEmployee?.name && description.includes(enrichedEmployee.name)) {
                                    const parts = description.split(enrichedEmployee.name)
                                    return (
                                      <>
                                        {parts[0]}
                                        <Link
                                          href={`/employees/${enrichedEmployee.id}`}
                                          className="font-medium text-primary hover:underline"
                                          onClick={() => handleModalOpenChange(false)}
                                        >
                                          {enrichedEmployee.name}
                                        </Link>
                                        {parts.slice(1).join(enrichedEmployee.name)}
                                      </>
                                    )
                                  }
                                  
                                  // Check if description contains employee name that should be clickable
                                  if (event.type === 'status_change' && event.employee) {
                                    const employeeName = event.employee.name
                                    const parts = description.split(`"${employeeName}"`)
                                    if (parts.length === 2) {
                                      return (
                                        <>
                                          {parts[0]}
                                          <Link
                                            href={`/employees/${event.employee.id}`}
                                            className="text-primary hover:underline font-medium"
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              router.push(`/employees/${event.employee!.id}`)
                                              handleModalOpenChange(false)
                                            }}
                                          >
                                            {employeeName}
                                          </Link>
                                          {parts[1]}
                                        </>
                                      )
                                    }
                                  }
                                  
                                  return <span>{description}</span>
                                })()}
                              </div>
                              {event.user && (
                                <div className="text-xs text-muted-foreground">
                                  by{' '}
                                  <Link
                                    href={`/profile?userId=${encodeURIComponent(event.user.id)}`}
                                    className="font-medium text-primary hover:underline"
                                    onClick={() => handleModalOpenChange(false)}
                                  >
                                    {event.user.name || event.user.username}
                                  </Link>
                                </div>
                              )}
                              {(() => {
                                // Build reason text from enriched event data, enhancing old database reasons
                                let reasonText: string | null = null
                                let employeeForLink: { id: string; name: string } | null = null
                                
                                // For status changes, build reason from event data
                                if (event.type === 'status_change') {
                                  if (event.toStatus === 'ASSIGNED') {
                                    // Find employee from event or related assignment
                                    const employee = event.employee || (allEvents.find(e => 
                                      e.type === 'assignment' && 
                                      Math.abs(new Date(e.createdAt).getTime() - new Date(event.createdAt).getTime()) < 10000
                                    )?.employee)
                                    
                                    if (employee) {
                                      employeeForLink = { id: employee.id, name: employee.name }
                                      reasonText = `Equipment Assigned to ${employee.name}`
                                      if (employee.office) {
                                        reasonText += ` under ${employee.office.name} office`
                                      }
                                    } else if (event.reason) {
                                      // Parse old reason text like "Equipment assigned to employee" or "Assigned to employee"
                                      const oldReason = event.reason.toLowerCase()
                                      if (oldReason.includes('assigned to employee') && !oldReason.match(/assigned to employee [a-z]/i)) {
                                        // Old format without name - try to find employee from assignment
                                        const assignment = allEvents.find(e => 
                                          e.type === 'assignment' && 
                                          Math.abs(new Date(e.createdAt).getTime() - new Date(event.createdAt).getTime()) < 10000
                                        )
                                        if (assignment?.employee) {
                                          employeeForLink = { id: assignment.employee.id, name: assignment.employee.name }
                                          reasonText = `Equipment Assigned to ${assignment.employee.name}`
                                          if (assignment.employee.office) {
                                            reasonText += ` under ${assignment.employee.office.name} office`
                                          }
                                        } else {
                                          reasonText = event.reason // Use as-is if we can't enhance
                                        }
                                      } else {
                                        reasonText = event.reason // Already has name or different format
                                      }
                                    }
                                  } else if (event.toStatus === 'IN_STOCK' && event.fromStatus === 'ASSIGNED') {
                                    // Recovery - find recovery info from audit logs
                                    const recoveryEvent = allEvents.find(e => 
                                      e.type === 'audit' && 
                                      e.action === 'RECOVER' &&
                                      Math.abs(new Date(e.createdAt).getTime() - new Date(event.createdAt).getTime()) < 10000
                                    )
                                    
                                    if (recoveryEvent) {
                                      const enriched = (recoveryEvent as any).enrichedDetails
                                      if (enriched?.fromEmployee) {
                                        const fromEmp = enriched.fromEmployee
                                        const toOffice = enriched.toOffice
                                        const toEmp = enriched.toEmployee
                                        
                                        employeeForLink = { id: fromEmp.id, name: fromEmp.name }
                                        
                                        // Determine destination office
                                        const destinationOffice = toOffice || fromEmp.office
                                        
                                        if (destinationOffice) {
                                          reasonText = `Equipment recovered from ${fromEmp.name} under ${fromEmp.office?.name || 'Unknown'} office to ${destinationOffice.name} Office Stock`
                                        } else if (toEmp) {
                                          reasonText = `Equipment recovered from ${fromEmp.name} under ${fromEmp.office?.name || 'Unknown'} office to ${toEmp.name}`
                                        } else {
                                          reasonText = `Equipment recovered from ${fromEmp.name} under ${fromEmp.office?.name || 'Unknown'} office to Office Stock`
                                        }
                                      }
                                    }
                                    
                                    // If no recovery event found, try to parse database reason
                                    if (!reasonText && event.reason) {
                                      // Check if reason contains "to office stock" and try to enhance it
                                      if (event.reason.includes('to office stock')) {
                                        // Try to get office from recovery event
                                        const recoveryEvent = allEvents.find(e => 
                                          e.type === 'audit' && 
                                          e.action === 'RECOVER' &&
                                          Math.abs(new Date(e.createdAt).getTime() - new Date(event.createdAt).getTime()) < 10000
                                        )
                                        
                                        if (recoveryEvent) {
                                          const enriched = (recoveryEvent as any).enrichedDetails
                                          const toOffice = enriched?.toOffice || enriched?.fromEmployee?.office
                                          const fromEmp = enriched?.fromEmployee
                                          if (toOffice && fromEmp) {
                                            // Enhance the reason with proper format
                                            reasonText = `Equipment recovered from ${fromEmp.name} under ${fromEmp.office?.name || 'Unknown'} office to ${toOffice.name} Office Stock`
                                          } else if (fromEmp) {
                                            reasonText = `Equipment recovered from ${fromEmp.name} under ${fromEmp.office?.name || 'Unknown'} office to Office Stock`
                                          } else {
                                            reasonText = event.reason.replace(/to office stock/i, 'to Office Stock')
                                          }
                                        } else {
                                          reasonText = event.reason
                                        }
                                      } else {
                                        reasonText = event.reason
                                      }
                                    }
                                  } else {
                                    // Other status changes - use database reason
                                    reasonText = event.reason || null
                                  }
                                } else {
                                  // Non-status-change events - use database reason
                                  reasonText = event.reason || null
                                }
                                
                                if (!reasonText) return null
                                
                                // Check if reason contains employee name that should be clickable
                                if (employeeForLink && reasonText.includes(employeeForLink.name)) {
                                  const parts = reasonText.split(employeeForLink.name)
                                  if (parts.length === 2) {
                                    return (
                                      <div className="mt-2 text-xs text-muted-foreground italic">
                                        Reason:{' '}
                                        {parts[0]}
                                        <Link
                                          href={`/employees/${employeeForLink.id}`}
                                          className="text-primary hover:underline font-medium"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            router.push(`/employees/${employeeForLink!.id}`)
                                            handleModalOpenChange(false)
                                          }}
                                        >
                                          {employeeForLink.name}
                                        </Link>
                                        {parts[1]}
                                      </div>
                                    )
                                  }
                                }
                                
                                return (
                                  <div className="mt-2 text-xs text-muted-foreground italic">
                                    Reason: {reasonText}
                                  </div>
                                )
                              })()}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {format(new Date(event.createdAt), 'MMM dd, yyyy HH:mm')}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
    </DetailSidePanel>
  )
}

export function EquipmentHistoryModal(props: EquipmentHistoryModalProps) {
  return useEquipmentHistoryModal(props)
}
