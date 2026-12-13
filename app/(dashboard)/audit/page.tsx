'use client'

import { useEffect, useState } from 'react'
import { useUrlParams } from '@/lib/url-params'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DetailPill, type DetailPillVariant } from '@/components/ui/detail-pill'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { format } from 'date-fns'
import {
  ArrowCounterClockwise,
  ArrowsLeftRight,
  Briefcase,
  Buildings,
  CaretLeft,
  CaretRight,
  Eye,
  FileText,
  MagnifyingGlass,
  Package,
  Plus,
  PencilSimple,
  SignIn,
  SignOut,
  Trash,
  UserPlus,
  UserMinus,
  Users,
  Wrench,
  X,
} from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { ActiveFilterChips } from '@/components/history/active-filter-chips'
import { DateRangePresets } from '@/components/history/date-range-presets'
import { HistoryPageLoading } from '@/components/history/history-page-loading'
import { EquipmentIdentityTooltip } from '@/components/history/equipment-identity-tooltip'
import { getEquipmentIdentifiers, type EquipmentIdentifierValues } from '@/lib/equipment-identity-tooltip-data'
import { stripEquipmentIdentifiersFromText } from '@/lib/audit-equipment-details'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import { searchPlaceholder } from '@/lib/search-contracts'
import { humanizeIsoDatesInAuditText } from '@/lib/audit-formatters'

const ArrowRightLeft = ArrowsLeftRight
const Building2 = Buildings
const ChevronLeft = CaretLeft
const ChevronRight = CaretRight
const Edit = PencilSimple
const LogIn = SignIn
const LogOut = SignOut
const RotateCcw = ArrowCounterClockwise
const Search = MagnifyingGlass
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

const ITEMS_PER_PAGE = DEFAULT_PAGE_SIZE

const actionIcons: Record<string, any> = {
  CREATE: Plus,
  UPDATE: Edit,
  DELETE: Trash2,
  ASSIGN: UserPlus,
  UNASSIGN: UserMinus,
  TRANSFER: ArrowRightLeft,
  RECOVER: RotateCcw,
  LOGIN: LogIn,
  LOGIN_FAILED: LogOut,
  LOGOUT: LogOut,
  INSTALL: Wrench,
  RETIRE: Trash,
  CONNECT: ArrowRightLeft,
  DISCONNECT: ArrowRightLeft,
  COMPLETE: Wrench,
  REOPEN: RotateCcw,
  ARCHIVE: Trash,
  RESTORE: RotateCcw,
  COMMENT: FileText,
  MOVE: ArrowRightLeft,
}

const actionLabels: Record<string, string> = {
  CREATE: 'Created',
  UPDATE: 'Updated',
  DELETE: 'Deleted',
  ASSIGN: 'Assigned',
  UNASSIGN: 'Unassigned',
  TRANSFER: 'Transferred',
  RECOVER: 'Recovered',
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
  ADD: 'Added',
  CONSUME: 'Consumed',
  RETURN: 'Returned',
  INSTALL: 'Installed',
  RETIRE: 'Retired',
  CONNECT: 'Connected',
  DISCONNECT: 'Disconnected',
  COMPLETE: 'Completed',
  REOPEN: 'Reopened',
  ARCHIVE: 'Archived',
  COMMENT: 'Commented',
}

const entityIcons: Record<string, any> = {
  User: Users,
  Employee: Users,
  Equipment: Package,
  EquipmentSpecs: Package,
  Assignment: Briefcase,
  Transfer: ArrowRightLeft,
  Office: Building2,
  OfficeEquipmentAssignment: Building2,
  NetworkingConnection: ArrowRightLeft,
  NetworkingEquipmentType: Package,
}

const entityLabels: Record<string, string> = {
  InventoryAccessory: 'Accessory',
  InventoryConsumable: 'Consumable',
  ConsumableTransaction: 'Consumable',
  InventoryComponent: 'Component',
  EquipmentNote: 'Equipment Note',
  ComponentCategory: 'Component Category',
  EmployeeDocument: 'Employee Document',
  License: 'License',
  LicenseAssignment: 'License Assignment',
  Integration: 'Integration',
  NetworkingConnection: 'Network Connection',
  NetworkingEquipmentType: 'Network Equipment Type',
  BoardItem: 'Board Item',
  EquipmentSpecs: 'Equipment Specs',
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

function getDisplayAction(log: EnrichedAuditLog): string {
  return isFailedLoginLog(log) ? 'LOGIN_FAILED' : log.action
}

function getActionPillVariant(action: string): DetailPillVariant {
  switch (action) {
    case 'CREATE':
    case 'LOGIN':
    case 'CONNECT':
    case 'COMPLETE':
    case 'RESTORE':
      return 'success'
    case 'UPDATE':
    case 'TRANSFER':
    case 'INSTALL':
    case 'MOVE':
    case 'REOPEN':
      return 'info'
    case 'DELETE':
    case 'LOGIN_FAILED':
    case 'RETIRE':
    case 'DISCONNECT':
    case 'ARCHIVE':
      return 'danger'
    case 'RECOVER':
    case 'UNASSIGN':
    case 'BULK_RECLAIM':
    case 'RETURN':
    case 'CONSUME':
    case 'COMMENT':
      return 'warning'
    case 'ASSIGN':
    case 'ADD':
      return 'emphasis'
    default:
      return 'neutral'
  }
}

function getActorName(log: EnrichedAuditLog): string {
  if (log.actorType === 'SYSTEM' || !log.user) return 'System'
  return log.user.name || log.user.username
}

function firstDisplayString(...values: unknown[]): string | null {
  return values.find((value): value is string => typeof value === 'string' && value.trim().length > 0) || null
}

interface AuditHighlightCandidate {
  id?: string
  name: string
  key: string
  href?: string
  identifiers?: EquipmentIdentifierValues
}

function renderHumanReadableDetails(log: EnrichedAuditLog): React.ReactNode {
  const text = humanizeIsoDatesInAuditText(log.humanReadableDetails || '')
  const enriched = log.enrichedDetails || {}
  const employeeCandidates: AuditHighlightCandidate[] = [
    {
      id: enriched.employeeId || (log.entity === 'Employee' ? log.entityId : undefined),
      name: enriched.employeeName,
      key: 'employee',
    },
    { id: enriched.fromEmployeeId, name: enriched.fromEmployeeName, key: 'fromEmployee' },
    { id: enriched.toEmployeeId, name: enriched.toEmployeeName, key: 'toEmployee' },
    { id: enriched.employee?.id, name: enriched.employee?.name, key: 'nestedEmployee' },
    { id: enriched.fromEmployee?.id, name: enriched.fromEmployee?.name, key: 'nestedFromEmployee' },
    { id: enriched.toEmployee?.id, name: enriched.toEmployee?.name, key: 'nestedToEmployee' },
    { id: enriched.assignedEmployee?.id, name: enriched.assignedEmployee?.name, key: 'assignedEmployee' },
  ].filter((candidate): candidate is { id: string; name: string; key: string } => Boolean(candidate.id && typeof candidate.name === 'string' && text.includes(candidate.name))).map((candidate) => ({
    ...candidate,
    href: `/employees/${candidate.id}`,
  }))
  const boardUserCandidates: AuditHighlightCandidate[] = log.entity === 'BoardItem'
    ? [
        { id: enriched.creatorId, name: enriched.creatorName, key: 'boardCreator' },
        { id: enriched.assigneeId, name: enriched.assigneeName, key: 'boardAssignee' },
      ].filter((candidate): candidate is { id: string; name: string; key: string } => Boolean(
        candidate.id && typeof candidate.name === 'string' && text.includes(candidate.name),
      )).map((candidate) => ({
        ...candidate,
        href: `/profile?userId=${encodeURIComponent(candidate.id)}`,
      }))
    : []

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
    ? firstDisplayString(
        enriched.equipmentDisplayName,
        enriched.recoveredEquipmentName,
        enriched.recoveryEquipmentName,
        enriched.equipmentTypeName,
        enriched.equipmentName,
        enriched.equipment?.name,
        enriched.equipment?.equipmentTypeName,
        enriched.equipment?.equipmentType?.name,
      )
    : null
  const normalizedEquipmentName = equipmentName
    ? stripEquipmentIdentifiersFromText(equipmentName, equipmentIdentifiers)
    : null
  const componentName = ['InventoryComponent', 'Component'].includes(log.entity)
    ? firstDisplayString(enriched.componentName, enriched.name)
    : null
  const accessoryName = log.entity === 'InventoryAccessory'
    ? firstDisplayString(enriched.accessoryName, enriched.name)
    : null
  const networkingCandidates: AuditHighlightCandidate[] = log.entity === 'NetworkingConnection'
    ? [
        { name: enriched.fromEquipmentName, key: 'fromEquipment', identifiers: getEquipmentIdentifiers(enriched, 'fromEquipment') },
        { name: enriched.toEquipmentName, key: 'toEquipment', identifiers: getEquipmentIdentifiers(enriched, 'toEquipment') },
      ].filter((candidate) => Boolean(candidate.name && text.includes(candidate.name))) as AuditHighlightCandidate[]
    : []
  const identityCandidates: AuditHighlightCandidate[] = [
    normalizedEquipmentName && text.includes(normalizedEquipmentName)
      ? { id: undefined, name: normalizedEquipmentName, key: 'equipment', href: undefined, identifiers: equipmentIdentifiers }
      : null,
    componentName && text.includes(componentName)
      ? { id: undefined, name: componentName, key: 'component', href: undefined, identifiers: getEquipmentIdentifiers(enriched, 'component') }
      : null,
    accessoryName && text.includes(accessoryName)
      ? { id: undefined, name: accessoryName, key: 'accessory', href: undefined, identifiers: getEquipmentIdentifiers(enriched, 'accessory') }
      : null,
    ...networkingCandidates,
  ].filter((candidate): candidate is AuditHighlightCandidate => candidate !== null)
  const displayText = identityCandidates.reduce(
    (value, candidate) => stripEquipmentIdentifiersFromText(value, candidate.identifiers || {}),
    text,
  )
  const candidates: AuditHighlightCandidate[] = [
    ...employeeCandidates,
    ...boardUserCandidates,
    ...identityCandidates.filter((candidate) => displayText.includes(candidate.name)),
  ].filter((candidate): candidate is AuditHighlightCandidate => candidate !== null)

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
          <EquipmentIdentityTooltip
            name={candidate.name}
            identifiers={candidate.identifiers}
          />
        ) : candidate.href ? (
          <a key={`${candidate.id}-${candidate.key}`} href={candidate.href} className="font-medium text-primary hover:underline">
            {candidate.name}
          </a>
        ) : (
          <span key={`${candidate.key}-${candidate.name}`} className="font-medium text-foreground">
            {candidate.name}
          </span>
        ),
        parts.slice(1).join(candidate.name),
      )
    }
  })

  return <>{nodes}</>
}

function useAuditPage() {
  const urlParams = useUrlParams()
  const [filter, setFilter] = useState(() => ({
    entity: urlParams.getParam('entity', ''),
    action: urlParams.getParam('action', ''),
    search: urlParams.getParam('search', ''),
    dateFrom: urlParams.getParam('dateFrom', ''),
    dateTo: urlParams.getParam('dateTo', ''),
  }))
  const [currentPage, setCurrentPage] = useState(() => {
    const pageFromUrl = parseInt(urlParams.getParam('page', '1'), 10)
    return pageFromUrl > 0 ? pageFromUrl : 1
  })
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false)
  const [selectedBatchItems, setSelectedBatchItems] = useState<any[] | null>(null)
  const [selectedOfficeName, setSelectedOfficeName] = useState<string | null>(null)

  // Update URL when filters change
  useEffect(() => {
    urlParams.updateUrl({
      entity: filter.entity || null,
      action: filter.action || null,
      search: filter.search || null,
      dateFrom: filter.dateFrom || null,
      dateTo: filter.dateTo || null,
      page: currentPage !== 1 ? String(currentPage) : null,
    }, { mode: 'history' })
  }, [filter.entity, filter.action, filter.search, filter.dateFrom, filter.dateTo, currentPage]) // eslint-disable-line react-doctor/exhaustive-deps

  const auditQueryKey = ['audit-logs', filter.entity, filter.action, filter.search, filter.dateFrom, filter.dateTo, currentPage] as const
  const auditQuery = useQuery({
    queryKey: auditQueryKey,
    queryFn: async ({ signal }): Promise<{ logs: EnrichedAuditLog[]; total: number; page: number }> => {
      const params = new URLSearchParams()
        if (filter.entity) params.append('entity', filter.entity)
        if (filter.action) params.append('action', filter.action)
        if (filter.search) params.append('search', filter.search)
        if (filter.dateFrom) params.append('dateFrom', filter.dateFrom)
        if (filter.dateTo) params.append('dateTo', filter.dateTo)
        if (filter.dateFrom || filter.dateTo) params.append('timezoneOffset', String(new Date().getTimezoneOffset()))
        params.append('limit', ITEMS_PER_PAGE.toString())
        params.append('offset', ((currentPage - 1) * ITEMS_PER_PAGE).toString())
        params.append('enriched', 'true')

        const res = await fetch(`/api/audit?${params.toString()}`, {
          cache: 'no-store',
          signal,
          headers: {
            'Cache-Control': 'no-cache',
          },
        })
        if (!res.ok) throw new Error('Audit history could not be loaded.')
        const data = await res.json()
        const logsData = data.logs || []
        const totalCount = data.total || logsData.length

        const groupedLogs = logsData.filter((log: EnrichedAuditLog) => {
          const enriched = log.enrichedDetails || {}
          if (log.entity === 'Equipment' && log.action === 'CREATE' && enriched.isBatch) {
            return enriched.isBatchRepresentative === true && enriched.batchItems && enriched.batchItems.length > 0
          }
          return true
        })

        return { logs: groupedLogs, total: totalCount, page: currentPage }
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      auditQueryKey,
      -1,
    ),
  })
  const logs = auditQuery.data?.logs ?? []
  const total = auditQuery.data?.total ?? 0
  const loading = auditQuery.isLoading
  const logsLoaded = auditQuery.isSuccess || auditQuery.isError

  const totalPages = Math.ceil(total / ITEMS_PER_PAGE)
  const responsePage = auditQuery.data?.page ?? currentPage
  const effectivePage = totalPages > 0 ? Math.min(responsePage, totalPages) : 1
  const paginationPending = auditQuery.isFetching && auditQuery.isPlaceholderData

  // react-doctor-disable-next-line react-doctor/no-set-state-in-effect -- normalize stale bookmarked pagination after the server reports its total.
  useEffect(() => {
    if (!auditQuery.data || auditQuery.isPlaceholderData) return
    if (currentPage > Math.max(totalPages, 1)) setCurrentPage(Math.max(totalPages, 1))
  }, [auditQuery.data, auditQuery.isPlaceholderData, currentPage, totalPages])

  const updateFilter = (nextFilter: typeof filter) => {
    setFilter(nextFilter)
    setCurrentPage(1)
  }

  const formatDetails = (log: EnrichedAuditLog): React.ReactNode => {
    // Use human-readable details if available
    if (log.humanReadableDetails) {
      const enriched = log.enrichedDetails || {}
      
      // Equipment CREATE with batch items
      if (log.entity === 'Equipment' && log.action === 'CREATE' && enriched.batchItems && enriched.batchItems.length > 0) {
        return (
          <div className="flex items-center gap-2">
            <span>{renderHumanReadableDetails(log)}</span>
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
          // Use human-readable details from API if available
          return renderHumanReadableDetails(log)
        }
        // Fallback formatting
        if (enriched.employeeId && enriched.equipmentTypeName) {
          return (
            <div className="flex items-center gap-2 flex-wrap">
              <span>{log.action === 'UNASSIGN' || log.action === 'DELETE' ? 'Unassigned' : 'Assigned'}</span>
              <EquipmentIdentityTooltip
                name={enriched.equipmentTypeName}
                identifiers={getEquipmentIdentifiers(enriched)}
              />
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

      // Employee UPDATE - make name clickable
      if (log.entity === 'Employee' && log.action === 'UPDATE') {
        if (log.humanReadableDetails) {
          return renderHumanReadableDetails(log)
        }
        if (enriched.employeeId) {
          return (
            <div className="flex items-center gap-2 flex-wrap">
              <span>Updated employee:</span>
              <a
                href={`/employees/${enriched.employeeId}`}
                className="text-primary hover:underline font-medium"
              >
                {enriched.employeeName || 'Unknown'}
              </a>
            </div>
          )
        }
        if (log.humanReadableDetails) {
          return renderHumanReadableDetails(log)
        }
        return <span>Updated employee</span>
      }

      // User UPDATE - show what changed with better formatting
      if (log.entity === 'User' && log.action === 'UPDATE') {
        if (log.humanReadableDetails) {
          return renderHumanReadableDetails(log)
        }
        // Fallback if human-readable not available
        const enriched = log.enrichedDetails || {}
        if (enriched.userName || enriched.userUsername) {
          return <span>Updated user: {enriched.userName || enriched.userUsername}</span>
        }
        return <span>Updated user</span>
      }

      // Office UPDATE - show human-readable details
      if (log.entity === 'Office' && log.action === 'UPDATE') {
        // Always use human-readable details if available
        if (log.humanReadableDetails && log.humanReadableDetails.trim() !== '') {
          return renderHumanReadableDetails(log)
        }
        // Fallback if human-readable not available - parse from details
        try {
          const parsed = log.details ? JSON.parse(log.details) : {}
          const officeName = parsed.newName || parsed.name || 'Unknown Office'
          const changes: string[] = []
          
          // Check for name change
          if (parsed.oldName && (parsed.newName || parsed.name) && parsed.oldName !== (parsed.newName || parsed.name)) {
            changes.push(`name from "${parsed.oldName}" to "${parsed.newName || parsed.name}"`)
          }
          
          // Check for country change
          if (parsed.oldCountry !== undefined && parsed.country !== undefined && parsed.oldCountry !== parsed.country) {
            const oldCountry = parsed.oldCountry || 'Not specified'
            const newCountry = parsed.country || 'Not specified'
            changes.push(`country from "${oldCountry}" to "${newCountry}"`)
          } else if (parsed.country !== undefined && parsed.oldCountry === undefined && parsed.country !== null) {
            // Country was added
            changes.push(`country set to "${parsed.country}"`)
          }
          
          if (changes.length > 0) {
            return <span>Updated office &quot;{officeName}&quot;: {changes.join(', ')}</span>
          }
          return <span>Updated office &quot;{officeName}&quot;</span>
        } catch {
          // If JSON parsing fails, show a generic message instead of raw JSON
          return <span>Updated office</span>
        }
      }

      // Equipment UPDATE - show human-readable details
      if (log.entity === 'Equipment' && log.action === 'UPDATE') {
        if (log.humanReadableDetails) {
          return renderHumanReadableDetails(log)
        }
        // Fallback if human-readable not available
        return <span>Updated equipment</span>
      }

      // Equipment DELETE - show human-readable details
      if (log.entity === 'Equipment' && log.action === 'DELETE') {
        return log.humanReadableDetails ? renderHumanReadableDetails(log) : <span>Equipment removed</span>
      }

      // Recovery with clickable employee names
      if (log.action === 'RECOVER' && log.entity === 'Equipment') {
        const fromEmpId = enriched.fromEmployeeId
        const toEmpId = enriched.toEmployeeId
        const toOfficeId = enriched.toOfficeId
        const recoveryType = enriched.recoveryType
        const rawEquipmentName = firstDisplayString(
          enriched.equipmentDisplayName,
          enriched.equipmentTypeName,
          enriched.recoveredEquipmentName,
          enriched.equipmentName,
        ) || 'Unknown Equipment'
        const equipmentName = stripEquipmentIdentifiersFromText(rawEquipmentName, getEquipmentIdentifiers(enriched))
        
        return (
          <div className="flex items-center gap-2 flex-wrap">
            <span>Recovered</span>
            <EquipmentIdentityTooltip
              name={equipmentName}
              identifiers={getEquipmentIdentifiers(enriched)}
            />
            <span>from</span>
            {fromEmpId ? (
              <a
                href={`/employees/${fromEmpId}`}
                className="text-primary hover:underline font-medium"
              >
                {enriched.employeeName || 'Unknown'}
              </a>
            ) : (
              <span>{enriched.employeeName || 'Unknown'}</span>
            )}
            <span>and sent to</span>
            {recoveryType === 'employee' && toEmpId ? (
              <a
                href={`/employees/${toEmpId}`}
                className="text-primary hover:underline font-medium"
              >
                {enriched.destinationName || 'Unknown'}
              </a>
            ) : (
              <span>{enriched.destinationName || 'Unknown'}</span>
            )}
          </div>
        )
      }

      // Default human-readable
      return renderHumanReadableDetails(log)
    }

    // Fallback to basic formatting - should not happen if API is working correctly
    if (!log.details) return '-'
    
    try {
      const parsed = parseAuditDetails(log.details)

      if (isFailedLoginLog(log)) {
        return `Failed login for ${parsed.username || 'unknown user'}${parsed.reason ? `: ${parsed.reason}` : ''}`
      }
      
      // Handle Equipment DELETE with better formatting in fallback
      if (log.entity === 'Equipment' && log.action === 'DELETE') {
        const equipmentTypeName = parsed.equipmentType?.name || parsed.equipmentTypeName || 'Equipment'
        const officeName = parsed.office?.name || parsed.officeName || 'Unknown Office'
        const serialNumber = parsed.serialNumber || null
        
        if (serialNumber) {
          return `Removed ${equipmentTypeName} (S/N: ${serialNumber}) from ${officeName} inventory`
        }
        return `Removed ${equipmentTypeName} from ${officeName} inventory`
      }
      
      // Handle EquipmentType actions
      if (log.entity === 'EquipmentType') {
        const typeName = parsed.name || 'Equipment Type'
        const category = parsed.category || 'Unknown Category'
        if (log.action === 'CREATE') {
          return `Created equipment type "${typeName}" in ${category} category`
        } else if (log.action === 'UPDATE') {
          if (parsed.oldName && parsed.name && parsed.oldName !== parsed.name) {
            return `Updated equipment type: renamed from "${parsed.oldName}" to "${parsed.name}"`
          }
          return `Updated equipment type "${typeName}"`
        } else if (log.action === 'DELETE') {
          return `Deleted equipment type "${typeName}"`
        }
      }
      
      // Handle Role actions
      if (log.entity === 'Role') {
        const roleName = parsed.name || parsed.newName || 'Unknown Role'
        if (log.action === 'CREATE') {
          return `Created role "${roleName}"`
        } else if (log.action === 'UPDATE') {
          if (parsed.oldName && parsed.newName && parsed.oldName !== parsed.newName) {
            return `Renamed role from "${parsed.oldName}" to "${parsed.newName}"`
          }
          return `Updated role "${roleName}"`
        } else if (log.action === 'DELETE') {
          return `Deleted role "${roleName}"`
        }
      }
      
      // Handle Office actions (fallback - should not reach here if API is working)
      if (log.entity === 'Office') {
        const officeName = parsed.newName || parsed.name || 'Unknown Office'
        if (log.action === 'CREATE') {
          return `Created office "${officeName}"`
        } else if (log.action === 'UPDATE') {
          const changes: string[] = []
          // Check for name change
          if (parsed.oldName && (parsed.newName || parsed.name) && parsed.oldName !== (parsed.newName || parsed.name)) {
            changes.push(`name from "${parsed.oldName}" to "${parsed.newName || parsed.name}"`)
          }
          // Check for country change
          if (parsed.oldCountry !== undefined && parsed.country !== undefined && parsed.oldCountry !== parsed.country) {
            const oldCountry = parsed.oldCountry || 'Not specified'
            const newCountry = parsed.country || 'Not specified'
            changes.push(`country from "${oldCountry}" to "${newCountry}"`)
          } else if (parsed.country !== undefined && parsed.oldCountry === undefined && parsed.country !== null) {
            // Country was added
            changes.push(`country set to "${parsed.country}"`)
          }
          if (changes.length > 0) {
            return `Updated office "${officeName}": ${changes.join(', ')}`
          }
          return `Updated office "${officeName}"`
        } else if (log.action === 'DELETE') {
          return `Deleted office "${officeName}"`
        }
      }
      
      // Handle EquipmentNote actions
      if (log.entity === 'EquipmentNote' || (log.entity === 'Equipment' && log.action === 'NOTE')) {
        const equipmentTypeName = parsed.equipmentTypeName || 'Equipment'
        const officeSuffix = parsed.officeName ? ` from ${parsed.officeName}` : ''
        const notePreview = parsed.note ? (typeof parsed.note === 'string' ? parsed.note.substring(0, 50) : String(parsed.note).substring(0, 50)) : ''
        
        if (log.action === 'CREATE' || log.action === 'NOTE') {
          return `Added a note to ${equipmentTypeName}${officeSuffix}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
        } else if (log.action === 'UPDATE') {
          return `Edited a note for ${equipmentTypeName}${officeSuffix}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
        } else if (log.action === 'DELETE') {
          return `Deleted a note from ${equipmentTypeName}${officeSuffix}${notePreview ? `: "${notePreview}${notePreview.length >= 50 ? '...' : ''}"` : ''}`
        }
      }
      
      // Handle EquipmentStatusHistory actions
      if (log.entity === 'EquipmentStatusHistory') {
        const equipmentTypeName = parsed.equipmentTypeName || 'Equipment'
        const serialNumber = parsed.serialNumber
        const equipmentDisplay = serialNumber ? `${equipmentTypeName} (S/N: ${serialNumber})` : equipmentTypeName
        const fromStatus = parsed.fromStatus || 'Unknown'
        const toStatus = parsed.toStatus || 'Unknown'
        const reason = parsed.reason
        
        const statusChange = `Changed status from ${fromStatus} to ${toStatus}`
        const reasonText = reason ? `: ${reason}` : ''
        return `${equipmentDisplay} - ${statusChange}${reasonText}`
      }
      
      // Handle Equipment UPDATE
      if (log.entity === 'Equipment' && log.action === 'UPDATE') {
        const equipmentTypeName = parsed.equipmentType?.name || parsed.equipmentTypeName || 'Equipment'
        return `Updated ${equipmentTypeName}`
      }
      
      // Generic fallback - format common fields
      if (parsed.version) {
        return `Version: ${parsed.version}`
      }
      
      // Last resort: format key-value pairs instead of raw JSON
      const keys = Object.keys(parsed)
      if (keys.length === 0) {
        // No details available, show generic message
        return `${log.action || 'Action'} ${log.entity || 'entity'}`
      }
      
      if (typeof parsed.summary === 'string') return parsed.summary

      // Try to create a readable summary
      const readableParts: string[] = []
      if (parsed.name || parsed.newName) readableParts.push(`Name: ${parsed.newName || parsed.name}`)
      if (parsed.category) readableParts.push(`Category: ${parsed.category}`)
      if (parsed.status) readableParts.push(`Status: ${parsed.status}`)
      
      if (readableParts.length > 0) {
        return readableParts.join(', ')
      }
      
      // If we can't format it nicely, show a generic message instead of raw JSON
      return `${log.action || 'Action'} ${log.entity || 'entity'}`
    } catch {
      // If JSON parsing fails, return a generic message instead of raw JSON
      return `${log.action || 'Action'} ${log.entity || 'entity'}`
    }
  }

  if (loading && logs.length === 0) {
    return <HistoryPageLoading title="Audit log" description="Complete activity history and system changes." />
  }
  const activeFilterChips = [
    filter.search ? { key: 'search', label: `Search: ${filter.search}`, onRemove: () => updateFilter({ ...filter, search: '' }) } : null,
    filter.entity ? { key: 'entity', label: `Entity: ${entityLabels[filter.entity] || filter.entity}`, onRemove: () => updateFilter({ ...filter, entity: '' }) } : null,
    filter.action ? { key: 'action', label: `Action: ${actionLabels[filter.action] || filter.action}`, onRemove: () => updateFilter({ ...filter, action: '' }) } : null,
    filter.dateFrom || filter.dateTo ? { key: 'date-range', label: `Date: ${filter.dateFrom || '…'} – ${filter.dateTo || '…'}`, onRemove: () => updateFilter({ ...filter, dateFrom: '', dateTo: '' }) } : null,
  ].filter((chip): chip is NonNullable<typeof chip> => chip !== null)

  if (auditQuery.isError && !auditQuery.data) {
    return (
      <div className="w-full space-y-5 px-4 py-4 md:px-6 md:py-6">
        <div className="rounded-lg border border-border/80 bg-card p-8 text-center">
          <h1 className="text-2xl font-semibold">Audit log couldn&apos;t be loaded</h1>
          <p className="mt-2 text-sm text-muted-foreground">Check your connection and try again.</p>
          <Button type="button" className="mt-4" onClick={() => auditQuery.refetch()}>Retry</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full space-y-5 px-4 py-4 md:space-y-6 md:px-6 md:py-6">
      <div className="rounded-lg border border-border/80 bg-card px-4 py-4 shadow-sm md:px-5">
        {auditQuery.isError ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
            <span>Latest audit data could not be refreshed. Showing the last available results.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => auditQuery.refetch()}>Retry</Button>
          </div>
        ) : null}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
            <FileText className="h-5 w-5" weight="duotone" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
            <p className="mt-1 text-sm text-muted-foreground">Complete activity history and system changes.</p>
          </div>
        </div>
      </div>

      {/* Filters */}
      <section className="border-y border-border/70 bg-background py-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-[180px_180px_190px_minmax(320px,1fr)] lg:items-end">
            <div className="order-4 space-y-2 md:col-span-2 lg:col-span-1">
              <Label htmlFor="search">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="search"
                  type="text"
                  placeholder={searchPlaceholder('auditLog')}
                  className="pl-9"
                  value={filter.search}
                  onChange={(e) => {
                    updateFilter({ ...filter, search: e.target.value })
                  }}
                />
                {filter.search && (
                  <button type="button"
                    aria-label="Clear audit search"
                    onClick={() => {
                      updateFilter({ ...filter, search: '' })
                    }}
                    className="absolute right-2 top-2.5"
                  >
                    <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                  </button>
                )}
              </div>
            </div>
            
            <div className="order-2 space-y-2">
              <Label htmlFor="entity">Entity</Label>
              <FilterDropdown
                id="entity"
                ariaLabel="Filter audit by entity"
                value={filter.entity}
                onChange={(value) => updateFilter({ ...filter, entity: value })}
                options={[
                  { value: '', label: 'All Entities' },
                  { value: 'User', label: 'User' },
                  { value: 'Employee', label: 'Employee' },
                  { value: 'Equipment', label: 'Equipment' },
                  { value: 'Assignment', label: 'Assignment' },
                  { value: 'Transfer', label: 'Transfer' },
                  { value: 'Office', label: 'Office' },
                  { value: 'InventoryConsumable', label: 'Consumable' },
                  { value: 'EquipmentNote', label: 'Equipment Note' },
                  { value: 'NetworkingConnection', label: 'Network Connection' },
                  { value: 'NetworkingEquipmentType', label: 'Network Equipment Type' },
                ]}
              />
            </div>
            
            <div className="order-1 space-y-2">
              <Label htmlFor="action">Action</Label>
              <FilterDropdown
                id="action"
                ariaLabel="Filter audit by action"
                value={filter.action}
                onChange={(value) => updateFilter({ ...filter, action: value })}
                options={[
                  { value: '', label: 'All Actions' },
                  { value: 'CREATE', label: 'Created' },
                  { value: 'UPDATE', label: 'Updated' },
                  { value: 'DELETE', label: 'Deleted' },
                  { value: 'ASSIGN', label: 'Assigned' },
                  { value: 'UNASSIGN', label: 'Unassigned' },
                  { value: 'TRANSFER', label: 'Transferred' },
                  { value: 'RECOVER', label: 'Recovered' },
                  { value: 'INSTALL', label: 'Installed' },
                  { value: 'RETURN', label: 'Returned' },
                  { value: 'RETIRE', label: 'Retired' },
                  { value: 'CONNECT', label: 'Connected' },
                  { value: 'DISCONNECT', label: 'Disconnected' },
                  { value: 'LOGIN', label: 'Login' },
                  { value: 'LOGIN_FAILED', label: 'Login Failed' },
                  { value: 'LOGOUT', label: 'Logout' },
                ]}
              />
            </div>
            <DateRangePresets
              id="audit-quick-range"
              className="order-3"
              value={{ from: filter.dateFrom, to: filter.dateTo }}
              onChange={({ from, to }) => updateFilter({ ...filter, dateFrom: from, dateTo: to })}
            />
          </div>
          <ActiveFilterChips filters={activeFilterChips} onClear={() => updateFilter({ entity: '', action: '', search: '', dateFrom: '', dateTo: '' })} />
      </section>

      {/* Activity History Table */}
      <section className="border-y border-border/70 bg-background">
        <div className="px-1 py-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-base font-semibold">Activity history</div>
              <div className="text-sm text-muted-foreground">
                {logsLoaded ? `Showing ${logs.length} of ${total} entries` : 'Loading...'}
              </div>
            </div>
          </div>
        </div>
        <div className="pb-4">
          {logs.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Package className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>{filter.search || filter.entity || filter.action || filter.dateFrom || filter.dateTo ? 'No audit entries match the current filters' : 'No audit entries yet'}</p>
              {filter.search || filter.entity || filter.action || filter.dateFrom || filter.dateTo ? (
                <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => updateFilter({ entity: '', action: '', search: '', dateFrom: '', dateTo: '' })}>Clear all filters</Button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {logs.map((log) => {
                  const displayAction = getDisplayAction(log)
                  const ActionIconComponent = actionIcons[displayAction] || Edit
                  const EntityIconComponent = entityIcons[log.entity] || Package

                  return (
                    <div key={`${log.id}-mobile`} className="rounded-lg border border-border/80 bg-card p-3 shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {format(new Date(log.createdAt), 'MMM d, yyyy')}
                          </div>
                        </div>
                        <DetailPill variant={getActionPillVariant(displayAction)} className="shrink-0 gap-1.5 py-1">
                          <ActionIconComponent className="h-3.5 w-3.5" />
                          {actionLabels[displayAction] || displayAction}
                        </DetailPill>
                      </div>
                      <div className="mt-3 grid gap-2 border-t border-border/70 pt-3 text-sm">
                        {log.actorType === 'SYSTEM' || !log.user ? (
                          <div className="flex min-w-0 items-center gap-2 font-medium">
                            <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate">System</span>
                          </div>
                        ) : (
                          <a
                            href={log.user.id ? `/profile?userId=${encodeURIComponent(log.user.id)}` : `/profile?username=${encodeURIComponent(log.user.username)}`}
                            className="flex min-w-0 items-center gap-2 font-medium hover:text-primary hover:underline"
                          >
                          <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate">{log.user.name || log.user.username}</span>
                          </a>
                        )}
                        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                          <EntityIconComponent className="h-4 w-4 shrink-0" />
                          <span className="truncate">{entityLabels[log.entity] || log.entity}</span>
                        </div>
                        <div className="rounded-md border border-border/70 bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
                          {formatDetails(log)}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="hidden overflow-hidden rounded-md border border-border/80 md:block">
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="w-[11%] text-xs font-medium">Date</TableHead>
                      <TableHead className="w-[14%] text-xs font-medium">Engineer</TableHead>
                      <TableHead className="w-[12%] text-xs font-medium">Action</TableHead>
                      <TableHead className="w-[19%] text-xs font-medium">Entity</TableHead>
                      <TableHead className="w-[44%] text-xs font-medium">Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map((log) => {
                      const displayAction = getDisplayAction(log)
                      const ActionIconComponent = actionIcons[displayAction] || Edit
                      const EntityIconComponent = entityIcons[log.entity] || Package
                      
                      return (
                        <TableRow key={log.id} className="hover:bg-muted/50">
                          <TableCell className="text-sm text-muted-foreground">
                            <span>{format(new Date(log.createdAt), 'MMM d, yyyy')}</span>
                          </TableCell>
                          <TableCell>
                            {log.actorType === 'SYSTEM' || !log.user ? (
                              <div className="flex items-center gap-2 text-sm font-medium">
                                <Users className="h-3.5 w-3.5" />
                                System
                              </div>
                            ) : (
                              <a
                                href={log.user.id ? `/profile?userId=${encodeURIComponent(log.user.id)}` : `/profile?username=${encodeURIComponent(log.user.username)}`}
                                className="text-sm font-medium hover:underline hover:text-primary transition-colors flex items-center gap-2"
                              >
                              <Users className="h-3.5 w-3.5" />
                              {log.user.name || log.user.username}
                              </a>
                            )}
                          </TableCell>
                          <TableCell>
                            <DetailPill variant={getActionPillVariant(displayAction)} className="gap-1.5 py-1">
                              <ActionIconComponent className="h-3.5 w-3.5" />
                              {actionLabels[displayAction] || displayAction}
                            </DetailPill>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2 text-sm">
                              <EntityIconComponent className="h-4 w-4 text-muted-foreground" />
                              <span>{entityLabels[log.entity] || log.entity}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="text-sm text-muted-foreground">
                              {formatDetails(log)}
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              
              {totalPages > 1 && (
                <SharedPagination page={effectivePage} pageCount={totalPages} pageSize={ITEMS_PER_PAGE} totalItems={total} itemLabel="entries" onPageChange={setCurrentPage} disabled={paginationPending} />
              )}
            </>
          )}
        </div>
      </section>

      {/* Equipment Batch Details Dialog */}
      <Dialog open={detailsDialogOpen} onOpenChange={setDetailsDialogOpen}>
        <DialogContent className="max-h-[86vh] max-w-5xl overflow-y-auto border-border/80 bg-background shadow-[var(--shadow-lg)]">
          <DialogHeader className="border-b border-border/70 bg-background pb-3">
            <DialogTitle className="text-lg font-semibold">Equipment Details</DialogTitle>
            <DialogDescription>
              Items added to {selectedOfficeName || 'Unknown Office'} Inventory
            </DialogDescription>
          </DialogHeader>
          {selectedBatchItems && selectedBatchItems.length > 0 && (
            <div className="space-y-2">
              <div className="overflow-hidden rounded-lg border border-border/80">
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="w-[42%] text-xs font-medium">Equipment Type</TableHead>
                      <TableHead className="w-[32%] text-xs font-medium">Serial Number</TableHead>
                      <TableHead className="w-[26%] text-xs font-medium">IMEI</TableHead>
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
    </div>
  )
}

export default function AuditPage() {
  return useAuditPage()
}
