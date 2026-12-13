'use client'

import React, { Suspense, useMemo, useState } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import {
  ClockCounterClockwise,
  ArrowLeft,
  Package,
  User,
  ArrowRight,
  FileText,
  ArrowClockwise,
  Wrench,
  MagnifyingGlass,
  FunnelSimple,
  DownloadSimple
} from '@phosphor-icons/react'
import { formatDistanceToNow, format } from 'date-fns'
import { useQuery } from '@tanstack/react-query'
import { useToast } from '@/components/providers/toast-context'
import { exportAssetHistoryWorkbook } from '@/lib/client-history-export'

const Download = DownloadSimple
const Filter = FunnelSimple
const History = ClockCounterClockwise
const RefreshCw = ArrowClockwise
const Search = MagnifyingGlass

interface TimelineEvent {
  type: 'audit' | 'assignment' | 'transfer' | 'note' | 'status_change' | 'maintenance'
  id: string
  action: string
  createdAt: string
  updatedAt?: string
  user?: {
    id: string
    username: string
    name: string | null
  }
  employee?: {
    id: string
    name: string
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
  fromStatus?: string
  toStatus?: string
  reason?: string | null
  note?: string
  details?: string
  humanReadableDetails?: string | null
  enrichedDetails?: any
  purchaseTicket?: string | null
  requestTicket?: string | null
  notes?: string | null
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

interface EquipmentHistoryResponse {
  events: TimelineEvent[]
  equipment: {
    id: string
    name: string
    assetTag: string | null
    serialNumber: string | null
  }
}

const EMPTY_TIMELINE_EVENTS: TimelineEvent[] = []

const formatStatus = (status?: string) => {
  if (!status) return 'Unknown'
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
  return labels[status] || status.replace(/_/g, ' ')
}

const getEventDescription = (event: TimelineEvent): string => {
  switch (event.type) {
    case 'assignment':
      return `Assigned to ${event.employee?.name || 'Unknown'}`
    case 'transfer':
      if (event.fromEmployee || event.toEmployee) {
        return `Transferred from ${event.fromEmployee?.name || 'Unknown employee'} to ${event.toEmployee?.name || 'Unknown employee'}`
      }
      if (event.fromOffice || event.toOffice) {
        return `Transferred from ${event.fromOffice?.name || 'Unknown office'} to ${event.toOffice?.name || 'Unknown office'}`
      }
      return 'Equipment transferred'
    case 'note':
      if (event.updatedAt && event.updatedAt !== event.createdAt) {
        try {
          const details = event.details ? JSON.parse(event.details) : {}
          if (details.oldNote && details.newNote) {
            return `Note "${details.oldNote.substring(0, 30)}${details.oldNote.length > 30 ? '...' : ''}" has been edited to "${details.newNote.substring(0, 30)}${details.newNote.length > 30 ? '...' : ''}"`
          }
        } catch {}
        return `Note edited: ${event.note?.substring(0, 50)}${event.note && event.note.length > 50 ? '...' : ''}`
      }
      return `Note added: ${event.note?.substring(0, 50)}${event.note && event.note.length > 50 ? '...' : ''}`
    case 'status_change':
      return `Status changed from ${formatStatus(event.fromStatus)} to ${formatStatus(event.toStatus)}${event.reason ? ` (${event.reason})` : ''}`
    case 'maintenance':
      if (event.action === 'SEND_TO_REPAIR') return `Maintenance report: sent to repair${event.issue ? ` — ${event.issue}` : ''}${event.provider ? ` (${event.provider})` : ''}`
      if (event.action === 'RETURN_FROM_REPAIR') return `Maintenance report: returned from repair${event.resolution ? ` — ${event.resolution}` : ''}`
      if (event.action === 'DELETE') return `Maintenance report deleted${event.issue ? ` — ${event.issue}` : ''}`
      if (event.action === 'EDIT') return `Maintenance report edited${event.changedFields?.length ? ` (${event.changedFields.join(', ')})` : ''}`
      if (event.action === 'ATTACHMENT_DELETED') return `Maintenance attachment deleted: ${event.attachmentName || 'Attachment'}`
      if (event.action === 'ATTACHMENT_ADDED') return `Maintenance attachment added: ${event.attachmentName || 'Attachment'}`
      return 'Maintenance report updated'
    case 'audit':
      if (event.humanReadableDetails) {
        return event.humanReadableDetails
      }

      try {
        const details = event.details ? JSON.parse(event.details) : {}

        if (event.action === 'CREATE') {
          return 'Equipment created'
        } else if (event.action === 'UPDATE') {
          const changes: string[] = []

          if (details.oldLifecycleStartDate !== undefined || details.lifecycleStartDate !== undefined) {
            if (details.lifecycleStartDate && (!details.oldLifecycleStartDate || details.lifecycleStartDate !== details.oldLifecycleStartDate)) {
              const date = new Date(details.lifecycleStartDate)
              changes.push(`Lifecycle start date has been set to ${format(date, 'dd/MM/yyyy')}`)
            } else if (!details.lifecycleStartDate && details.oldLifecycleStartDate) {
              changes.push('Lifecycle start date has been removed')
            }
          }

          if (details.oldStatus && details.newStatus && details.oldStatus !== details.newStatus) {
            changes.push(`Status changed from ${formatStatus(details.oldStatus)} to ${formatStatus(details.newStatus)}`)
          }

          if (details.statusReason !== undefined && details.statusReason) {
            changes.push(`Status reason: ${details.statusReason}`)
          }

          if (details.oldSerialNumber !== undefined && details.serialNumber !== details.oldSerialNumber) {
            changes.push(`Serial number changed from "${details.oldSerialNumber || 'N/A'}" to "${details.serialNumber || 'N/A'}"`)
          }

          if (details.oldImei !== undefined && details.imei !== details.oldImei) {
            changes.push(`IMEI changed from "${details.oldImei || 'N/A'}" to "${details.imei || 'N/A'}"`)
          }

          if (details.oldOfficeId && details.officeId && details.oldOfficeId !== details.officeId) {
            changes.push('Office changed')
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
            return changes.join(', ')
          }

          return 'Equipment updated'
        } else if (event.action === 'DELETE') {
          return 'Equipment deleted'
        }
        return event.action
      } catch {
        return event.action
      }
    default:
      return 'Unknown event'
  }
}

function EquipmentHistoryPageContent() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const equipmentId = params.id as string
  const officeId = searchParams.get('officeId') || ''
  const status = searchParams.get('status') || ''
  const groupTypeId = searchParams.get('groupTypeId') || ''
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
    enabled: Boolean(equipmentId),
  })
  const events = historyData?.events || EMPTY_TIMELINE_EVENTS
  const equipment = historyData?.equipment
  const [filterType, setFilterType] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [exporting, setExporting] = useState(false)

  const filteredEvents = useMemo(() => {
    const query = searchQuery.toLowerCase()
    return events.filter(event => {
      if (filterType !== 'all' && event.type !== filterType) {
        return false
      }
      if (query) {
        const description = getEventDescription(event).toLowerCase()
        const user = event.user?.name?.toLowerCase() || event.user?.username?.toLowerCase() || ''
        return description.includes(query) || user.includes(query)
      }
      return true
    })
  }, [events, filterType, searchQuery])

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
          description: getEventDescription(event),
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

  if (loading) {
    return (
      <div className="container mx-auto py-6 space-y-6">
        <Card>
          <CardContent className="py-12">
            <div className="text-center text-muted-foreground">
              <History className="h-12 w-12 mx-auto mb-4 opacity-50 animate-pulse" />
              <p className="text-lg font-medium">Loading equipment history...</p>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="container mx-auto py-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            onClick={() => {
              const params = new URLSearchParams()
              if (officeId) params.set('officeId', officeId)
              if (status) params.set('status', status)
              if (groupTypeId) params.set('groupTypeId', groupTypeId)
              const queryString = params.toString()
              const url = `/inventory/equipment${queryString ? `?${queryString}` : ''}`
              router.push(url)
            }}
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back
          </Button>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Equipment History</h1>
            <p className="text-muted-foreground mt-1">
              Complete timeline of all events for this equipment
            </p>
          </div>
        </div>
        <Button onClick={() => void handleExport()} variant="outline" disabled={!equipment || exporting}>
          <Download className="h-4 w-4 mr-2" />
          {exporting ? 'Exporting...' : 'Export Excel'}
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 flex-1">
              <Search className="h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search history..."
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
          </div>
        </CardContent>
      </Card>

      {/* Timeline */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5" />
            Timeline ({filteredEvents.length} events)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {filteredEvents.length === 0 ? (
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
                {filteredEvents.map((event, index) => (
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
                          <p className="text-sm text-foreground mb-2">
                            {getEventDescription(event)}
                          </p>
                          {event.user && (
                            <div className="text-xs text-muted-foreground">
                              by {event.user.name || event.user.username}
                            </div>
                          )}
                          {event.reason && (
                            <div className="mt-2 text-xs text-muted-foreground italic">
                              Reason: {event.reason}
                            </div>
                          )}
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
    </div>
  )
}

export default function EquipmentHistoryPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <EquipmentHistoryPageContent />
    </Suspense>
  )
}
