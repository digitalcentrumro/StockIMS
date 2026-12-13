'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { format } from 'date-fns'
import {
  ArrowCounterClockwise,
  Plus,
  PencilSimple,
  Trash,
  UserPlus,
  UserMinus,
  ArrowsLeftRight,
  SignIn,
  SignOut,
  Package,
  Users,
  Briefcase,
  Buildings,
  FileText,
  Eye,
  Pulse,
  ArrowSquareOut,
  Key
} from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { EquipmentIdentityTooltip } from '@/components/history/equipment-identity-tooltip'
import { getEquipmentIdentifiers } from '@/lib/equipment-identity-tooltip-data'
import { stripEquipmentIdentifiersFromText } from '@/lib/audit-equipment-details'

const Activity = Pulse
const ArrowRightLeft = ArrowsLeftRight
const Building2 = Buildings
const Edit = PencilSimple
const ExternalLink = ArrowSquareOut
const LogIn = SignIn
const LogOut = SignOut
const RotateCcw = ArrowCounterClockwise
const Trash2 = Trash

interface EnrichedAuditLog {
  id: string
  actorType: 'USER' | 'SYSTEM'
  user: {
    id?: string
    name: string | null
    username: string
  } | null
  action: string
  entity: string
  entityId: string | null
  details: string | null
  createdAt: string
  enrichedDetails?: any
  humanReadableDetails?: string
}

const DASHBOARD_ACTIVITY_DISPLAY_LIMIT = 50
const DASHBOARD_ACTIVITY_COMPACT_LIMIT = 10
const DASHBOARD_ACTIVITY_FETCH_LIMIT = 150

const actionIcons: Record<string, any> = {
  CREATE: Plus,
  UPDATE: Edit,
  DELETE: Trash2,
  ASSIGN: UserPlus,
  UNASSIGN: UserMinus,
  TRANSFER: ArrowRightLeft,
  RECOVER: RotateCcw,
  RETURN: RotateCcw,
  RETIRE: Trash2,
  INSTALL: Plus,
  ADD: Plus,
  CONSUME: UserMinus,
  ADJUST: Edit,
  LOGIN: LogIn,
  LOGIN_FAILED: LogOut,
  LOGOUT: LogOut,
  CONNECT: ArrowRightLeft,
  DISCONNECT: ArrowRightLeft,
}

const entityIcons: Record<string, any> = {
  Equipment: Package,
  Employee: Users,
  Assignment: Briefcase,
  Transfer: ArrowRightLeft,
  Office: Building2,
  License: Key,
  Document: FileText,
  InventoryAccessory: Package,
  InventoryConsumable: Package,
  InventoryComponent: Package,
  NetworkingConnection: ArrowRightLeft,
  NetworkingEquipmentType: Package,
}

const actionLabels: Record<string, string> = {
  CREATE: 'Created',
  UPDATE: 'Updated',
  DELETE: 'Deleted',
  ASSIGN: 'Assigned',
  UNASSIGN: 'Unassigned',
  TRANSFER: 'Transferred',
  RECOVER: 'Recovered',
  RETURN: 'Returned',
  RETIRE: 'Retired',
  INSTALL: 'Installed',
  ADD: 'Stock Added',
  CONSUME: 'Consumed',
  ADJUST: 'Adjusted',
  LOGIN: 'Logged In',
  LOGIN_FAILED: 'Login Failed',
  LOGOUT: 'Logged Out',
  VERIFY: 'Verified',
  RESTORE: 'Restored',
  MOVE: 'Moved',
  TRACK: 'Started Tracking',
  UNTRACK: 'Stopped Tracking',
  SECURITY_UPDATE: 'Security Updated',
  BULK_RECLAIM: 'Licenses Reclaim',
  CONNECT: 'Connected',
  DISCONNECT: 'Disconnected',
}

const actionColors: Record<string, string> = {
  CREATE: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  UPDATE: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  DELETE: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  ASSIGN: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
  UNASSIGN: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
  TRANSFER: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400',
  RECOVER: 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400',
  RETURN: 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400',
  RETIRE: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  INSTALL: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  ADD: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
  CONSUME: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
  ADJUST: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  LOGIN: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  LOGIN_FAILED: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  LOGOUT: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  BULK_RECLAIM: 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400',
  CONNECT: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  DISCONNECT: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
}

function parseAuditDetails(details: string | null): any {
  if (!details) return {}
  try {
    return JSON.parse(details)
  } catch {
    return {}
  }
}

function isFailedLoginLog(log: EnrichedAuditLog): boolean {
  const details = parseAuditDetails(log.details)
  return log.action === 'LOGIN_FAILED' || (log.action === 'LOGIN' && details.success === false)
}

function useDashboardActivityDisplayLimit() {
  const [displayLimit, setDisplayLimit] = useState(DASHBOARD_ACTIVITY_DISPLAY_LIMIT)

  useEffect(() => {
    const query = window.matchMedia('(max-width: 1023px)')
    const syncLimit = () => {
      setDisplayLimit(query.matches ? DASHBOARD_ACTIVITY_COMPACT_LIMIT : DASHBOARD_ACTIVITY_DISPLAY_LIMIT)
    }

    syncLimit()
    query.addEventListener('change', syncLimit)
    return () => query.removeEventListener('change', syncLimit)
  }, [])

  return displayLimit
}

type ActivityCandidate = {
  id?: string
  name: string
  key: string
  identifiers?: ReturnType<typeof getEquipmentIdentifiers>
}

function renderHumanReadableDetails(log: EnrichedAuditLog): React.ReactNode {
  const text = log.humanReadableDetails || ''
  const enriched = log.enrichedDetails || {}
  const employeeCandidates: ActivityCandidate[] = [
    { id: enriched.employeeId, name: enriched.employeeName, key: 'employee' },
    { id: enriched.fromEmployeeId, name: enriched.fromEmployeeName, key: 'fromEmployee' },
    { id: enriched.toEmployeeId, name: enriched.toEmployeeName, key: 'toEmployee' },
    { id: enriched.employee?.id, name: enriched.employee?.name, key: 'nestedEmployee' },
    { id: enriched.fromEmployee?.id, name: enriched.fromEmployee?.name, key: 'nestedFromEmployee' },
    { id: enriched.toEmployee?.id, name: enriched.toEmployee?.name, key: 'nestedToEmployee' },
    { id: enriched.assignedEmployee?.id, name: enriched.assignedEmployee?.name, key: 'assignedEmployee' },
  ].filter((candidate) => Boolean(candidate.id && candidate.name && text.includes(candidate.name))) as ActivityCandidate[]
  const equipmentEntities = new Set([
    'Equipment',
    'Transfer',
    'Assignment',
    'OfficeEquipmentAssignment',
    'EquipmentNote',
    'EquipmentStatusHistory',
    'InventoryComponent',
    'Component',
    'EquipmentAssignment',
    'NetworkingEquipment',
    'NetworkingConnection',
  ])
  const equipmentIdentifiers = getEquipmentIdentifiers(enriched)
  const equipmentName = equipmentEntities.has(log.entity)
    ? stripEquipmentIdentifiersFromText(
        enriched.equipmentDisplayName || enriched.recoveredEquipmentName || enriched.recoveryEquipmentName || enriched.equipmentTypeName || enriched.equipmentName || enriched.equipment?.name || enriched.equipment?.equipmentTypeName || enriched.equipment?.equipmentType?.name || '',
        equipmentIdentifiers,
      )
    : null
  const componentName = ['InventoryComponent', 'Component'].includes(log.entity)
    ? enriched.componentName || enriched.name
    : null
  const accessoryName = log.entity === 'InventoryAccessory'
    ? enriched.accessoryName || enriched.name
    : null
  const networkingCandidates: ActivityCandidate[] = log.entity === 'NetworkingConnection'
    ? [
        { name: enriched.fromEquipmentName, key: 'fromEquipment', identifiers: getEquipmentIdentifiers(enriched, 'fromEquipment') },
        { name: enriched.toEquipmentName, key: 'toEquipment', identifiers: getEquipmentIdentifiers(enriched, 'toEquipment') },
      ].filter((candidate) => Boolean(candidate.name && text.includes(candidate.name))) as ActivityCandidate[]
    : []
  const identityCandidates: ActivityCandidate[] = [
    equipmentName && text.includes(equipmentName)
      ? { name: equipmentName, key: 'equipment', identifiers: equipmentIdentifiers }
      : null,
    componentName && text.includes(componentName)
      ? { name: componentName, key: 'component', identifiers: getEquipmentIdentifiers(enriched, 'component') }
      : null,
    accessoryName && text.includes(accessoryName)
      ? { name: accessoryName, key: 'accessory', identifiers: getEquipmentIdentifiers(enriched, 'accessory') }
      : null,
    ...networkingCandidates,
  ].filter((candidate): candidate is ActivityCandidate => candidate !== null)
  const displayText = identityCandidates.reduce(
    (value, candidate) => stripEquipmentIdentifiersFromText(value, candidate.identifiers || {}),
    text,
  )
  const candidates: ActivityCandidate[] = [
    ...employeeCandidates,
    ...identityCandidates.filter((candidate) => displayText.includes(candidate.name)),
  ].filter((candidate): candidate is ActivityCandidate => candidate !== null)

  if (candidates.length === 0) return <span>{displayText}</span>

  const nodes: React.ReactNode[] = [displayText]
  candidates.forEach((candidate) => {
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index]
      if (typeof node !== 'string' || !node.includes(candidate.name)) continue
      const parts = node.split(candidate.name)
      nodes.splice(
        index,
        1,
        parts[0],
        candidate.key === 'equipment' || candidate.key === 'component' || candidate.key === 'accessory' || candidate.key === 'fromEquipment' || candidate.key === 'toEquipment' ? (
          <EquipmentIdentityTooltip key={`${candidate.key}-${candidate.name}`} name={candidate.name} identifiers={candidate.identifiers} />
        ) : (
          <a key={`${candidate.id}-${candidate.key}`} href={`/employees/${candidate.id}`} className="font-medium text-primary hover:underline">
            {candidate.name}
          </a>
        ),
        parts.slice(1).join(candidate.name),
      )
    }
  })

  return <>{nodes}</>
}

function useActivityHistory() {
  const router = useRouter()
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false)
  const [selectedBatchItems, setSelectedBatchItems] = useState<any[] | null>(null)
  const [selectedOfficeName, setSelectedOfficeName] = useState<string | null>(null)
  const displayLimit = useDashboardActivityDisplayLimit()

  const { data: activityData = { logs: [], total: 0 }, isLoading: loading } = useQuery<{
    logs: EnrichedAuditLog[]
    total: number
  }>({
    queryKey: ['dashboard', 'activity-history', DASHBOARD_ACTIVITY_DISPLAY_LIMIT],
    queryFn: async () => {
      const params = new URLSearchParams()
      params.append('limit', DASHBOARD_ACTIVITY_FETCH_LIMIT.toString())
      params.append('offset', '0')
      params.append('enriched', 'true')
      params.append('_t', Date.now().toString())

      const res = await fetch(`/api/audit?${params.toString()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      })
      if (!res.ok) {
        throw new Error('Failed to fetch audit logs')
      }
      const data = await res.json()
      const logsData = data.logs || []
      
      // Filter out batch items that are not the representative entry
      const groupedLogs = logsData.filter((log: EnrichedAuditLog) => {
        const enriched = log.enrichedDetails || {}
        
        // Skip batch items that are not the representative (first item)
        if (log.entity === 'Equipment' && log.action === 'CREATE' && enriched.isBatch) {
          return enriched.isBatchRepresentative === true && enriched.batchItems && enriched.batchItems.length > 0
        }
        
        return true
      })
      
      return {
        logs: groupedLogs.slice(0, DASHBOARD_ACTIVITY_DISPLAY_LIMIT),
        total: Math.min(groupedLogs.length, DASHBOARD_ACTIVITY_DISPLAY_LIMIT),
      }
    },
  })
  const logs = activityData.logs.slice(0, displayLimit)

  const formatDetails = (log: EnrichedAuditLog): React.ReactNode => {
    if (log.humanReadableDetails) {
      const enriched = log.enrichedDetails || {}
      
      // Equipment CREATE with batch items
      if (log.entity === 'Equipment' && log.action === 'CREATE' && enriched.batchItems && enriched.batchItems.length > 0) {
        return (
          <div className="flex items-center gap-2">
            <span>{log.humanReadableDetails}</span>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => {
                setSelectedBatchItems(enriched.batchItems)
                setSelectedOfficeName(enriched.officeName)
                setDetailsDialogOpen(true)
              }}
            >
              <Eye className="h-3 w-3 mr-1" />
              See details
            </Button>
          </div>
        )
      }

      // Transfer with employee names
      if (log.entity === 'Transfer') {
        return renderHumanReadableDetails(log)
      }

      // Assignment with employee and equipment info
      if (log.entity === 'Assignment') {
        if (log.humanReadableDetails) {
          return renderHumanReadableDetails(log)
        }
        const enriched = log.enrichedDetails || {}
        if (enriched.employeeId && enriched.equipmentTypeName) {
          return (
            <div className="flex items-center gap-2 flex-wrap">
              <span>{log.action === 'UNASSIGN' || log.action === 'DELETE' ? 'Unassigned' : 'Assigned'}</span>
              <span className="font-medium">{enriched.equipmentTypeName}</span>
              <span>{log.action === 'UNASSIGN' || log.action === 'DELETE' ? 'from' : 'to'}</span>
              <a
                href={`/employees/${enriched.employeeId}`}
                className="text-primary hover:underline font-medium"
              >
                {enriched.employeeName || 'Unknown'}
              </a>
            </div>
          )
        }
      }

      return renderHumanReadableDetails(log)
    }

    if (isFailedLoginLog(log)) {
      const details = parseAuditDetails(log.details)
      return <span>Failed login for {details.username || 'unknown user'}{details.reason ? `: ${details.reason}` : ''}</span>
    }
    if (log.action === 'LOGIN') {
      return <span>Logged in</span>
    }
    if (log.action === 'LOGOUT') {
      return <span>Logged out</span>
    }

    const details = parseAuditDetails(log.details)
    if (typeof details.summary === 'string') {
      return <span>{details.summary}</span>
    }

    // Fallback to basic details
    const fallback = `${log.action || 'Action'} ${log.entity || 'entity'}`
    return <span className="text-muted-foreground">{fallback}</span>
  }

  return (
    <>
      <Card className="flex h-[20rem] max-h-full w-full flex-col overflow-hidden sm:h-[22.5rem] lg:h-[26.875rem] xl:h-full xl:min-h-0 xl:flex-1" data-dashboard-card>
        <CardHeader className="flex-shrink-0 border-b border-border/60 px-3 py-2 sm:px-4 sm:py-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <div className="hidden rounded-[4px] border border-border/60 bg-muted/45 p-1.5 text-muted-foreground min-[420px]:block">
                <Activity className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <CardTitle className="truncate text-[0.8125rem] font-semibold sm:text-sm">Activity History</CardTitle>
                <CardDescription className="hidden text-xs sm:block">Latest {displayLimit} system activities and changes</CardDescription>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push('/audit')}
              className="h-7 shrink-0 px-2 text-[0.6875rem] sm:text-xs"
            >
              View All
              <ExternalLink className="h-3 w-3 ml-1" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex min-h-0 flex-1 flex-col p-0">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <div className="text-sm text-muted-foreground">Loading...</div>
            </div>
          ) : logs.length === 0 ? (
            <div className="flex items-center justify-center py-8">
              <div className="text-sm text-muted-foreground">No activity found</div>
            </div>
          ) : (
            <>
              <div className="min-h-0 flex-1 overflow-hidden p-0">
                <div className="h-full overflow-y-auto rounded-[6px] border border-border/35 bg-card/20">
                  <table className="w-full table-fixed text-[0.6875rem] sm:text-[0.71875rem]">
                    <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
                      <tr className="border-b border-border/45">
                        <th className="h-5 w-[6.5rem] px-2 text-left font-medium sm:w-[7.875rem]">Actor</th>
                        <th className="h-5 px-2.5 text-left font-medium">Details</th>
                        <th className="h-5 w-[5.375rem] px-2 text-right font-medium sm:w-[6.75rem]">Time</th>
                      </tr>
                    </thead>
                    <tbody className="[&_tr:last-child]:border-0">
                    {logs.map((log) => {
                      return (
                        <tr key={log.id} className="border-b border-border/35 transition-colors hover:bg-muted/25">
                          <td className="h-5 px-2 py-0 align-middle">
                            <div className="flex flex-col">
                              {log.actorType === 'SYSTEM' || !log.user ? (
                                <div className="flex items-center gap-1.5 whitespace-nowrap font-medium text-foreground">
                                  <Users className="h-3 w-3 flex-shrink-0 text-muted-foreground" />
                                  <span className="truncate">System</span>
                                </div>
                              ) : (
                                <a
                                  href={log.user.id ? `/profile?userId=${encodeURIComponent(log.user.id)}` : `/profile?username=${encodeURIComponent(log.user.username)}`}
                                  className="flex items-center gap-1.5 whitespace-nowrap font-medium text-foreground transition-colors hover:text-primary hover:underline"
                                >
                                <Users className="h-3 w-3 flex-shrink-0 text-muted-foreground" />
                                <span className="truncate">{log.user.name || log.user.username}</span>
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="h-5 px-2.5 py-0 align-middle">
                            <div className="line-clamp-1 leading-[0.8125rem] text-muted-foreground">
                              {formatDetails(log)}
                            </div>
                          </td>
                          <td className="h-5 px-2 py-0 text-right align-middle text-[0.6875rem] leading-3 text-muted-foreground tabular-nums sm:text-[0.71875rem]">
                            <div>{format(new Date(log.createdAt), 'MMM dd, HH:mm')}</div>
                          </td>
                        </tr>
                      )
                    })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Equipment Batch Details Dialog */}
      <Dialog open={detailsDialogOpen} onOpenChange={setDetailsDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Equipment Details</DialogTitle>
            <DialogDescription>
              Items added to {selectedOfficeName || 'Unknown Office'} Inventory
            </DialogDescription>
          </DialogHeader>
          {selectedBatchItems && selectedBatchItems.length > 0 && (
            <div className="space-y-2">
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Equipment Type</TableHead>
                      <TableHead>Serial Number</TableHead>
                      <TableHead>IMEI</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedBatchItems.map((item: any) => (
                      <TableRow key={`${item.equipmentType}-${item.serialNumber || item.imei || JSON.stringify(item)}`}>
                        <TableCell className="font-medium">{item.equipmentType}</TableCell>
                        <TableCell className="font-mono text-sm">{item.serialNumber || '-'}</TableCell>
                        <TableCell className="font-mono text-sm">{item.imei || '-'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="text-sm text-muted-foreground text-center pt-2">
                Total: {selectedBatchItems.length} item{selectedBatchItems.length !== 1 ? 's' : ''}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

export default function ActivityHistory() {
  return useActivityHistory()
}
