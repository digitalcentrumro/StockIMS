'use client'


import React, { Suspense, useDeferredValue, useEffect, useState, useMemo, useCallback, useRef } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailPill, type DetailPillVariant } from '@/components/ui/detail-pill'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  ArrowCounterClockwise,
  ArrowsLeftRight,
  ArrowSquareOut,
  Bell,
  BellSlash,
  Briefcase,
  Buildings,
  CalendarBlank,
  CalendarX,
  CaretLeft,
  CaretRight,
  Check,
  ClockCounterClockwise,
  FileText,
  FunnelSimple,
  Key,
  MagnifyingGlass,
  Package,
  PencilSimple,
  Plus,
  Pulse,
  Ticket,
  Trash,
  UserMinus,
  X,
} from '@phosphor-icons/react'
import { format } from 'date-fns'
import { useToast } from '@/components/providers/toast-context'
import { useSession } from 'next-auth/react'
import { useActionDialogs } from '@/components/providers/action-dialogs-provider'
import { cn } from '@/lib/utils'
import { searchPlaceholder } from '@/lib/search-contracts'
import { useJiraConfig, createJiraLink } from '@/lib/hooks/use-jira-config'
import { EquipmentHistoryModal } from '@/components/equipment/equipment-history-modal'
import { EmployeeFiltersDropdown } from '@/components/employees/employee-filters-dropdown'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { CopyButton } from '@/components/ui/copy-button'
import { EmployeeDocuments } from '@/components/employees/employee-documents'
import { AssignEquipmentToEmployeeDialog } from '@/components/dialogs/assign-equipment-to-employee-dialog'
import { AssignLicenseToEmployeeDialog } from '@/components/dialogs/assign-license-to-employee-dialog'
import { useUrlParams } from '@/lib/url-params'
import { EmployeeQRCode } from '@/components/employee-qr-code'
import { useClientTime } from '@/lib/hooks/use-client-time'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import { CategoryIcon } from '@/components/categories/category-icon'
import { useLicenseInventorySettings } from '@/lib/hooks/use-license-inventory-settings'
import { defaultCategoryIconKey } from '@/lib/category-icons'
import { EquipmentQrViewer } from '@/components/equipment/equipment-qr-viewer'
import { formatTicketInputWithFormat } from '@/lib/utils/validation'
import { useOffboardingWizard } from '@/components/providers/offboarding-wizard-context'
import { EquipmentIdentityTooltip, LicenseIdentityTooltip, LicenseKeyViewButton } from '@/components/history/equipment-identity-tooltip'
import { SmartEmployeeLookup } from '@/components/ui/smart-employee-lookup'
import type { LookupItem } from '@/lib/lookup-contracts'

// Type definitions
interface Employee {
  id: string
  name: string
  jobTitle: string
  department: string | null
  office: { id: string; name: string }
  entity: string | null
  startDate: string
  endDate: string | null
  requestTicket: string | null
  offboardingTicket: string | null
  remoteWork: string | null
  lineManager: string | null
  equipmentAssignments: Array<{
    id: string
    equipment: {
      id: string
      assetTag: string | null
      equipmentType: { name: string }
    }
  }>
}

interface TrackedEmployeesResponse {
  employees: Array<{ id: string }>
}

interface EmployeeTracker {
  id: string
  name: string | null
  username: string
}

interface TrackingCountsResponse {
  counts: Record<string, number>
  trackers: Record<string, EmployeeTracker[]>
}

const EMPTY_EMPLOYEES: Employee[] = []
const EMPTY_OFFICES: Office[] = []
const EMPTY_TRACKING_COUNTS: Record<string, number> = {}
const EMPTY_TRACKING_TRACKERS: Record<string, EmployeeTracker[]> = {}
const EMPLOYEES_PAGE_SIZE = 15
const EMPTY_EMPLOYEE_SUMMARY: EmployeeSummary = {
  active: 0,
  former: 0,
  officeCount: 0,
  assignedAssets: 0,
  workMode: { office: 0, hybrid: 0, remote: 0 },
  largestOffices: [],
}
const EMPTY_EMPLOYEE_TAB_COUNTS = { all: 0, active: 0, former: 0, tracked: 0 }

interface EmployeesPageResponse {
  items: Employee[]
  pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number }
  summary: EmployeeSummary
  tabCounts: { all: number; active: number; former: number; tracked: number }
}

interface EmployeeSummary {
  active: number
  former: number
  officeCount: number
  assignedAssets: number
  workMode: { office: number; hybrid: number; remote: number }
  largestOffices: Array<{ id: string; name: string; active: number; total: number; assets: number }>
}

interface Office {
  id: string
  name: string
}

interface EmployeeAccessoryAssignment {
  id: string
  assignedAt: string
  returnedAt: string | null
  requestTicket: string | null
  notes: string | null
  assignedBy: string | null
  assignedByUser: { id: string; name: string | null; username: string; deletedAt: string | null } | null
  returnedBy: string | null
  returnedByUser: { id: string; name: string | null; username: string; deletedAt: string | null } | null
  accessory: {
    id: string
    name: string
    assetTag: string | null
    serialNumber: string | null
    status: string
    qrGeneratedAt: string
    accessoryCategory?: { name: string; iconType?: string | null; iconKey?: string | null; iconSvg?: string | null } | null
    office: { id: string; name: string }
  }
}

interface EmployeeAccessoryHistoryEntry {
  id: string
  action: string
  details: Record<string, unknown> | null
  createdAt: string
  user: { name: string | null; username: string } | null
}

interface EmployeeDetail {
  id: string
  name: string
  jobTitle: string
  department: string | null
  entity: string | null
  startDate: string
  endDate: string | null
  requestTicket: string | null
  offboardingTicket: string | null
  remoteWork: string | null
  lineManager: string | null
  lineManagerEmployee: { id: string; name: string } | null
  office: {
    id: string
    name: string
  }
  equipmentAssignments: Array<{
    id: string
    assignedDate: string
    purchaseTicket: string | null
    requestTicket: string | null
    notes: string | null
    equipment: {
      id: string
      assetTag: string | null
      serialNumber: string | null
      imei: string | null
      status: string
      cpu: string | null
      ram: string | null
      storage: string | null
      customCpu: string | null
      customRam: string | null
      customStorage: string | null
      customGpu: string | null
      equipmentType: {
        id: string
        name: string
        category: string
        imagePath?: string | null
        imageFileName?: string | null
        imageMimeType?: string | null
        equipmentCategory?: {
          id: string
          name: string
          iconType?: string | null
          iconKey?: string | null
          iconSvg?: string | null
        } | null
      }
      office: {
        id: string
        name: string
      }
      qrGeneratedAt: string | null
      qrGroup: { id: string; name: string; token: string } | null
    }
    assignedBy?: {
      name: string
      username: string
    }
  }>
  transferHistoryFrom: Array<{
    id: string
    transferDate: string
    requestTicket: string | null
    notes: string | null
    equipment: {
      id: string
      assetTag: string | null
      serialNumber: string | null
      imei: string | null
      equipmentType: {
        name: string
      }
    }
    performedBy?: string | null
    toEmployee?: {
      id: string
      name: string
      office: {
        name: string
      }
    }
  }>
  transferHistoryTo: Array<{
    id: string
    transferDate: string
    requestTicket: string | null
    notes: string | null
    equipment: {
      id: string
      assetTag: string | null
      serialNumber: string | null
      imei: string | null
      equipmentType: {
        name: string
      }
    }
    performedBy?: string | null
    fromEmployee?: {
      id: string
      name: string
      office: {
        name: string
      }
    }
  }>
  licenseAssignments: Array<{
    id: string
    assignedAt: string
    notes: string | null
    assignedBy: { id: string; name: string | null; username: string; deletedAt: string | null } | null
    license: {
      id: string
      name: string
      licenseKey: string | null
      status: string
      expirationDate: string | null
      category: {
        id: string
        name: string
        iconType?: string | null
        iconKey?: string | null
        iconSvg?: string | null
      }
      qrGeneratedAt: string | null
      qrGroup: { id: string; name: string; token: string } | null
      product?: { id: string; name: string } | null
    }
  }>
  accessoryAssignments: EmployeeAccessoryAssignment[]
  accessoryAssignmentHistory: EmployeeAccessoryAssignment[]
}

interface EmployeeNote {
  id: string
  note: string
  createdAt: string
  user: {
    id: string
    username: string
    name: string | null
  }
}

interface AssignmentHistory {
  id: string
  assignedDate: string
  purchaseTicket: string | null
  requestTicket: string | null
  notes: string | null
  equipment: {
    id: string
    assetTag: string | null
    serialNumber: string | null
    imei: string | null
    equipmentType: {
      name: string
    }
    office: {
      name: string
    }
  }
  assignedBy?: {
    name: string
    username: string
  }
}

interface Recovery {
  id: string
  equipment: {
    equipmentType: { name: string }
    assetTag: string | null
    serialNumber: string | null
    imei: string | null
  } | null
  fromEmployee?: {
    id: string
    name: string
    office: { name: string }
  } | null
  recoveryType: 'office' | 'employee'
  toOffice: { name: string } | null
  toEmployee: {
    id: string
    name: string
    office: { name: string }
  } | null
  offboardingTicket: string
  notes: string | null
  recoveryDate: string
  recoveredBy: string
}

interface LicenseHistory {
  id: string
  date: string
  type: 'Assigned' | 'Transfered' | 'Recovered'
  license: {
    id: string | null
    name: string
    category: string | null
    licenseKey: string | null
  }
  fromTo: string
  ticket: string | null
  notes: string | null
  performedBy: string | null
}

type EmployeeAuditSummary = {
  createdAt: string
  user: { name: string | null; username: string }
}

interface EmployeeSelectionBundle {
  detail: EmployeeDetail
  notes: EmployeeNote[]
  assignmentHistory: AssignmentHistory[]
  recoveryHistory: Recovery[]
  licenseHistory: LicenseHistory[]
  isTracking: boolean
  onboardingAuditLog: EmployeeAuditSummary | null
  offboardingAuditLog: EmployeeAuditSummary | null
}

interface EmployeeDocumentSummary {
  id: string
  createdAt: string
}

const EMPTY_EMPLOYEE_NOTES: EmployeeNote[] = []
const EMPTY_ASSIGNMENT_HISTORY: AssignmentHistory[] = []
const EMPTY_RECOVERY_HISTORY: Recovery[] = []
const EMPTY_LICENSE_HISTORY: LicenseHistory[] = []
const EMPLOYEE_HISTORY_PAGE_SIZE = 5

function EquipmentSpecsPopover({ equipment }: { equipment: EmployeeDetail['equipmentAssignments'][number]['equipment'] }) {
  const [open, setOpen] = useState(false)
  const specs = [
    ['CPU', equipment.customCpu || equipment.cpu],
    ['RAM', equipment.customRam || equipment.ram],
    ['Storage', equipment.customStorage || equipment.storage],
    ['GPU', equipment.customGpu],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]))

  if (specs.length === 0) return <span className="text-muted-foreground">-</span>

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            aria-expanded={open}
            aria-controls={`equipment-specs-${equipment.id}`}
            onClick={(event) => {
              event.stopPropagation()
              setOpen((current) => !current)
            }}
          >
            View
          </Button>
        </TooltipTrigger>
        <TooltipContent
          id={`equipment-specs-${equipment.id}`}
          aria-label="Equipment specifications"
          side="top"
          align="center"
          sideOffset={8}
          collisionPadding={16}
          className="z-[10050] w-56 rounded-lg p-3"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="mb-2 text-xs font-semibold">Equipment specifications</div>
          <div className="space-y-2">
            {specs.map(([label, value]) => (
              <div
                key={label}
                className="flex items-start justify-between gap-3 border-t border-border/60 pt-2 text-xs first:border-0 first:pt-0"
              >
                <span className="text-muted-foreground">{label}</span>
                <span className="text-right font-medium">{value}</span>
              </div>
            ))}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

async function fetchEmployeeSelectionBundle(employeeId: string): Promise<EmployeeSelectionBundle> {
  const [
    detailRes,
    notesRes,
    assignmentsRes,
    recoverRes,
    licenseHistoryRes,
    trackRes,
    auditRes,
  ] = await Promise.all([
    fetch(`/api/employees/${employeeId}`),
    fetch(`/api/employees/${employeeId}/notes`),
    fetch(`/api/assignments?employeeId=${employeeId}`),
    fetch(`/api/equipment/recover?employeeId=${encodeURIComponent(employeeId)}&pageSize=100`),
    fetch(`/api/employees/${employeeId}/license-history`),
    fetch(`/api/employees/${employeeId}/track`),
    fetch(`/api/audit?entity=Employee&entityId=${employeeId}`),
  ])

  if (!detailRes.ok) {
    throw new Error('Failed to load employee details')
  }

  const detail = await detailRes.json()
  const notes = notesRes.ok ? await notesRes.json() : []
  const assignmentHistory = assignmentsRes.ok ? await assignmentsRes.json() : []
  const recoverData = recoverRes.ok ? await recoverRes.json() : { items: [] }
  const licenseHistoryData = licenseHistoryRes.ok ? await licenseHistoryRes.json() : []
  const recoveryHistory = (Array.isArray(recoverData.items) ? recoverData.items : []).filter(
    (recovery: Recovery) => recovery.fromEmployee?.id === employeeId
  )
  const licenseHistory = Array.isArray(licenseHistoryData) ? licenseHistoryData : []
  const trackData = trackRes.ok ? await trackRes.json() : { isTracking: false }
  const auditData = auditRes.ok ? await auditRes.json() : []
  const auditLogs = Array.isArray(auditData) ? auditData : (auditData.logs || [])
  const onboardingLog = auditLogs.find((log: any) =>
    log.action === 'CREATE' && log.entity === 'Employee' && log.entityId === employeeId
  )
  const offboardingLog = auditLogs.find((log: any) => {
    if (log.action !== 'UPDATE' || log.entity !== 'Employee' || log.entityId !== employeeId) {
      return false
    }

    try {
      const details = log.details ? JSON.parse(log.details) : {}
      return details.endDate !== undefined
    } catch {
      return false
    }
  })

  return {
    detail,
    notes,
    assignmentHistory,
    recoveryHistory,
    licenseHistory,
    isTracking: trackData.isTracking || false,
    onboardingAuditLog: onboardingLog
      ? { createdAt: onboardingLog.createdAt, user: onboardingLog.user || { name: null, username: 'Unknown' } }
      : null,
    offboardingAuditLog: offboardingLog
      ? { createdAt: offboardingLog.createdAt, user: offboardingLog.user || { name: null, username: 'Unknown' } }
      : null,
  }
}

interface Filters {
  officeIds: string[]
  jobTitle: string
  status: 'all' | 'active' | 'inactive'
  startDateFrom: string
  startDateTo: string
  endDateFrom: string
  endDateTo: string
}

const formatStatus = (status: string): string => {
  const statusMap: Record<string, string> = {
    ASSIGNED: 'Assigned',
    TRANSFERRED: 'Transferred',
    IN_STOCK: 'In Stock',
    RECOVERED: 'Recovered',
    RETIRED: 'Retired',
  }
  return statusMap[status] || status.split('_').map(word =>
    word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
  ).join(' ')
}

const getStatusPillVariant = (status: string): DetailPillVariant => {
  if (status === 'ASSIGNED') {
    return 'info'
  } else if (status === 'TRANSFERRED') {
    return 'warning'
  } else if (status === 'IN_STOCK') {
    return 'success'
  } else if (status === 'RECOVERED') {
    return 'neutral'
  }
  return 'neutral'
}

const formatLicenseStatus = (status: string, isExpired: boolean, isExpiringSoon: boolean): string => {
  if (isExpiringSoon && status === 'ACTIVE') {
    return 'Expiring Soon'
  }
  if (isExpired && status === 'ACTIVE') {
    return 'Expired'
  }
  const statusMap: Record<string, string> = {
    ACTIVE: 'Active',
    EXPIRED: 'Expired',
    RENEWAL_NEEDED: 'Renewal Needed',
  }
  return statusMap[status] || status.split('_').map(word =>
    word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
  ).join(' ')
}

const getLicenseStatusPillVariant = (status: string, isExpired: boolean, isExpiringSoon: boolean): DetailPillVariant => {
  if (isExpiringSoon && status === 'ACTIVE') {
    return 'warning'
  }
  if (isExpired || status === 'EXPIRED') {
    return 'danger'
  }
  if (status === 'ACTIVE') {
    return 'success'
  }
  if (status === 'RENEWAL_NEEDED') {
    return 'warning'
  }
  return 'neutral'
}

function EmployeeEquipmentThumb({
  equipmentType,
  className = 'h-8 w-8',
}: {
  equipmentType: EmployeeDetail['equipmentAssignments'][number]['equipment']['equipmentType']
  className?: string
}) {
  if (equipmentType.imagePath) {
    return (
      <span className={cn(className, 'inline-flex shrink-0 overflow-hidden rounded-md border border-border/70 bg-muted/35')}>
        <Image src={`/api/equipment-types/${equipmentType.id}/image`} alt="" width={36} height={36} unoptimized className="h-full w-full object-cover" />
      </span>
    )
  }

  return (
    <CategoryIcon
      icon={equipmentType.equipmentCategory || { iconType: 'POOL', iconKey: defaultCategoryIconKey(equipmentType.category) }}
      fallbackName={equipmentType.category}
      className={className}
    />
  )
}

function EmployeeLicenseIcon({
  license,
  className = 'h-8 w-8',
}: {
  license: EmployeeDetail['licenseAssignments'][number]['license']
  className?: string
}) {
  return <CategoryIcon icon={license.category} fallbackName={license.category.name} className={className} />
}

function useEmployees2PageContent() {
  const licenseInventorySettings = useLicenseInventorySettings()
  const toast = useToast()
  const { openOffboardingWizard } = useOffboardingWizard()
  const { data: session } = useSession()
  const searchParams = useSearchParams()
  const urlParams = useUrlParams()
  const { openRecoverDialog, openTransferDialog } = useActionDialogs()
  const { enabled: jiraEnabled, baseUrl: jiraBaseUrl } = useJiraConfig()
  const queryClient = useQueryClient()
  const selectedEmployeeIdFromUrl = searchParams.get('selected') || null
  const currentTime = useClientTime()

  const [searchTerm, setSearchTerm] = useState(() => urlParams.getParam('search', ''))
  const deferredSearchTerm = useDeferredValue(searchTerm)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [trackedOnly, setTrackedOnly] = useState(() => urlParams.getParam('tab', '') === 'tracked')
  const [filters, setFilters] = useState<Filters>(() => ({
    officeIds: urlParams.getArrayParam('offices'),
    jobTitle: urlParams.getParam('jobTitle', ''),
    status: urlParams.getParam('status', 'all') as 'all' | 'active' | 'inactive',
    startDateFrom: urlParams.getParam('startDateFrom', ''),
    startDateTo: urlParams.getParam('startDateTo', ''),
    endDateFrom: urlParams.getParam('endDateFrom', ''),
    endDateTo: urlParams.getParam('endDateTo', ''),
  }))

  const employeesQueryKey = ['employees', 'page', currentPage, deferredSearchTerm, filters, trackedOnly] as const
  const { data: employeesData, isLoading: employeesLoading, isFetching: employeesFetching, isPlaceholderData: employeesPlaceholder } = useQuery<EmployeesPageResponse>({
    queryKey: employeesQueryKey,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ page: String(currentPage), pageSize: String(EMPLOYEES_PAGE_SIZE) })
      if (deferredSearchTerm.trim()) params.set('search', deferredSearchTerm.trim())
      if (filters.officeIds.length) params.set('officeIds', filters.officeIds.join(','))
      if (filters.jobTitle) params.set('jobTitle', filters.jobTitle)
      if (filters.status !== 'all') params.set('status', filters.status)
      if (filters.startDateFrom) params.set('startDateFrom', filters.startDateFrom)
      if (filters.startDateTo) params.set('startDateTo', filters.startDateTo)
      if (filters.endDateFrom) params.set('endDateFrom', filters.endDateFrom)
      if (filters.endDateTo) params.set('endDateTo', filters.endDateTo)
      if (trackedOnly) params.set('tracked', 'true')
      const res = await fetch(`/api/employees?${params}`, { signal })
      if (!res.ok) {
        throw new Error('Failed to load employees')
      }
      return res.json()
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      employeesQueryKey,
      2,
    ),
  })
  const employees = employeesData?.items ?? EMPTY_EMPLOYEES

  const { data: officesData, isLoading: officesLoading } = useQuery<Office[]>({
    queryKey: ['offices'],
    queryFn: async () => {
      const res = await fetch('/api/offices')
      if (!res.ok) {
        throw new Error('Failed to load offices')
      }
      return res.json()
    },
  })
  const offices = officesData ?? EMPTY_OFFICES

  const employeeIdsForTracking = useMemo(
    () => employees.map((emp) => emp.id).join(','),
    [employees]
  )

  const { data: trackedEmployeesData } = useQuery<TrackedEmployeesResponse>({
    queryKey: ['employees', 'track', 'my-tracked-details'],
    queryFn: async () => {
      const res = await fetch('/api/employees/track/my-tracked-details')
      if (!res.ok) {
        throw new Error('Failed to load tracked employees')
      }
      return res.json()
    },
    enabled: employees.length > 0,
  })

  const { data: trackingCountsData } = useQuery<TrackingCountsResponse>({
    queryKey: ['employees', 'track', 'counts', employeeIdsForTracking],
    queryFn: async () => {
      const res = await fetch(`/api/employees/track/counts?ids=${employeeIdsForTracking}`)
      if (!res.ok) {
        throw new Error('Failed to load tracking counts')
      }
      return res.json()
    },
    enabled: employeeIdsForTracking.length > 0,
  })

  const trackedEmployeeIds = useMemo(
    () => new Set((trackedEmployeesData?.employees ?? []).map((employee) => employee.id)),
    [trackedEmployeesData?.employees]
  )
  const trackingCounts = trackingCountsData?.counts ?? EMPTY_TRACKING_COUNTS
  const trackingTrackers = trackingCountsData?.trackers ?? EMPTY_TRACKING_TRACKERS
  const loading = employeesLoading || officesLoading

  // State
  const selectedEmployeeId = selectedEmployeeIdFromUrl
  const { data: selectedEmployeeBundle, isFetching: loadingDetail } = useQuery<EmployeeSelectionBundle>({
    queryKey: ['employees', 'selected', selectedEmployeeId],
    enabled: Boolean(selectedEmployeeId),
    queryFn: () => fetchEmployeeSelectionBundle(selectedEmployeeId!),
  })
  const { data: employeeDocuments = [] } = useQuery<EmployeeDocumentSummary[]>({
    queryKey: ['employees', selectedEmployeeId, 'documents'],
    enabled: Boolean(selectedEmployeeId),
    queryFn: async () => {
      const response = await fetch(`/api/employees/${selectedEmployeeId}/documents`)
      if (!response.ok) return []
      const payload = await response.json()
      return Array.isArray(payload.documents) ? payload.documents : []
    },
  })
  const [selectedEmployeeDetailOverride, setSelectedEmployeeDetail] = useState<EmployeeDetail | null>(null)
  const [notesOverride, setNotes] = useState<EmployeeNote[] | null>(null)
  const [assignmentHistoryOverride, setAssignmentHistory] = useState<AssignmentHistory[] | null>(null)
  const [recoveryHistoryOverride, setRecoveryHistory] = useState<Recovery[] | null>(null)
  const [onboardingAuditLogOverride, setOnboardingAuditLog] = useState<EmployeeAuditSummary | null>(null)
  const [offboardingAuditLogOverride, setOffboardingAuditLog] = useState<EmployeeAuditSummary | null>(null)
  const [isTrackingOverride, setIsTracking] = useState<boolean | null>(null)
  const [selectedEmployeeOverrideId, setSelectedEmployeeOverrideId] = useState<string | null>(null)
  const selectedEmployeeOverridesActive = selectedEmployeeOverrideId === selectedEmployeeId
  const selectedEmployeeDetail = selectedEmployeeOverridesActive
    ? selectedEmployeeDetailOverride ?? selectedEmployeeBundle?.detail ?? null
    : selectedEmployeeBundle?.detail ?? null
  const notes = selectedEmployeeOverridesActive
    ? notesOverride ?? selectedEmployeeBundle?.notes ?? EMPTY_EMPLOYEE_NOTES
    : selectedEmployeeBundle?.notes ?? EMPTY_EMPLOYEE_NOTES
  const assignmentHistory = selectedEmployeeOverridesActive
    ? assignmentHistoryOverride ?? selectedEmployeeBundle?.assignmentHistory ?? EMPTY_ASSIGNMENT_HISTORY
    : selectedEmployeeBundle?.assignmentHistory ?? EMPTY_ASSIGNMENT_HISTORY
  const recoveryHistory = selectedEmployeeOverridesActive
    ? recoveryHistoryOverride ?? selectedEmployeeBundle?.recoveryHistory ?? EMPTY_RECOVERY_HISTORY
    : selectedEmployeeBundle?.recoveryHistory ?? EMPTY_RECOVERY_HISTORY
  const licenseHistory = selectedEmployeeBundle?.licenseHistory ?? EMPTY_LICENSE_HISTORY
  const onboardingAuditLog = selectedEmployeeOverridesActive
    ? onboardingAuditLogOverride ?? selectedEmployeeBundle?.onboardingAuditLog ?? null
    : selectedEmployeeBundle?.onboardingAuditLog ?? null
  const offboardingAuditLog = selectedEmployeeOverridesActive
    ? offboardingAuditLogOverride ?? selectedEmployeeBundle?.offboardingAuditLog ?? null
    : selectedEmployeeBundle?.offboardingAuditLog ?? null
  const isTracking = selectedEmployeeOverridesActive
    ? isTrackingOverride ?? selectedEmployeeBundle?.isTracking ?? false
    : selectedEmployeeBundle?.isTracking ?? false
  
  // Notes editing
  const [newNote, setNewNote] = useState('')
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [editingNoteText, setEditingNoteText] = useState('')
  const [addingNote, setAddingNote] = useState(false)
  const [showAddNoteForm, setShowAddNoteForm] = useState(false)
  const [notesDialogOpen, setNotesDialogOpen] = useState(false)
  const [documentsDialogOpen, setDocumentsDialogOpen] = useState(false)
  
  // Dialogs
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deactivateDialogOpen, setDeactivateDialogOpen] = useState(false)
  const [historyModalOpen, setHistoryModalOpen] = useState(false)
  const [employeeHistoryPage, setEmployeeHistoryPage] = useState(1)
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null)
  const [equipmentQrViewer, setEquipmentQrViewer] = useState<{ value: string; filename: string } | null>(null)
  const [assignEquipmentDialogOpen, setAssignEquipmentDialogOpen] = useState(false)
  const [assignLicenseDialogOpen, setAssignLicenseDialogOpen] = useState(false)
  const [transferLicenseDialogOpen, setTransferLicenseDialogOpen] = useState(false)
  const [recoverLicenseDialogOpen, setRecoverLicenseDialogOpen] = useState(false)
  const [selectedLicenseForTransfer, setSelectedLicenseForTransfer] = useState<string>('')
  const [selectedLicenseForRecover, setSelectedLicenseForRecover] = useState<string>('')
  const [toEmployeeSearch, setToEmployeeSearch] = useState('')
  const [selectedToEmployeeId, setSelectedToEmployeeId] = useState('')
  const [transferNotes, setTransferNotes] = useState('')
  const [recoverNotes, setRecoverNotes] = useState('')
  const [transferring, setTransferring] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [selectedAccessoryAction, setSelectedAccessoryAction] = useState<'history' | 'recover' | 'transfer' | null>(null)
  const [selectedAccessory, setSelectedAccessory] = useState<EmployeeAccessoryAssignment['accessory'] | null>(null)
  const [accessoryHistoryEntries, setAccessoryHistoryEntries] = useState<EmployeeAccessoryHistoryEntry[]>([])
  const [accessoryHistoryLoading, setAccessoryHistoryLoading] = useState(false)
  const [accessoryTransferEmployeeId, setAccessoryTransferEmployeeId] = useState('')
  const [accessoryTransferEmployee, setAccessoryTransferEmployee] = useState<LookupItem | null>(null)
  const [accessoryActionNotes, setAccessoryActionNotes] = useState('')
  const [accessoryActionPending, setAccessoryActionPending] = useState(false)
  
  // Edit form
  const [editFormData, setEditFormData] = useState({
    name: '',
    jobTitle: '',
    department: '',
    officeId: '',
    entity: '',
    startDate: '',
    endDate: '',
    remoteWork: '',
    lineManager: '',
    requestTicket: '',
    offboardingTicket: '',
  })
  
  // Deactivate form
  const [deactivateFormData, setDeactivateFormData] = useState({
    endDate: '',
    equipmentIds: [] as string[],
    recoveryType: 'office' as 'office' | 'employee',
    officeId: '',
    toEmployeeId: '',
    offboardingTicket: '',
    notes: '',
  })
  
  const employeeListRef = useRef<HTMLDivElement>(null)

  const clearSelectedEmployeeOverrides = useCallback((employeeId: string | null) => {
    setSelectedEmployeeOverrideId(employeeId)
    setSelectedEmployeeDetail(null)
    setNotes(null)
    setAssignmentHistory(null)
    setRecoveryHistory(null)
    setOnboardingAuditLog(null)
    setOffboardingAuditLog(null)
    setIsTracking(null)
  }, [])

  // Update URL when search term changes (debounced)
  useEffect(() => {
    urlParams.updateUrl({
      search: searchTerm || null,
    }, 300) // Debounce search by 300ms
  }, [searchTerm]) // eslint-disable-line react-doctor/exhaustive-deps

  // Update URL when filters change
  useEffect(() => {
    urlParams.updateUrl({
      offices: filters.officeIds.length > 0 ? filters.officeIds.join(',') : null,
      jobTitle: filters.jobTitle || null,
      status: filters.status !== 'all' ? filters.status : null,
      tab: trackedOnly ? 'tracked' : null,
      startDateFrom: filters.startDateFrom || null,
      startDateTo: filters.startDateTo || null,
      endDateFrom: filters.endDateFrom || null,
      endDateTo: filters.endDateTo || null,
    })
  }, [filters, trackedOnly]) // eslint-disable-line react-doctor/exhaustive-deps

  const filteredEmployees = employees
  const employeeTotalPages = employeesData?.pageInfo.totalPages ?? 1
  const activeEmployeePage = employeesData?.pageInfo.page ?? currentPage
  const paginatedEmployees = employees
  const employeeStats = employeesData?.summary ?? EMPTY_EMPLOYEE_SUMMARY
  const employeeTabCounts = employeesData?.tabCounts ?? EMPTY_EMPLOYEE_TAB_COUNTS

  const hasActiveFilters =
    filters.officeIds.length > 0 ||
    Boolean(
      filters.jobTitle ||
      filters.status !== 'all' ||
      filters.startDateFrom ||
      filters.startDateTo ||
      filters.endDateFrom ||
      filters.endDateTo,
    )

  const updateSearchTerm = useCallback((value: string) => {
    setCurrentPage(1)
    setSearchTerm(value)
  }, [])

  const updateFilters = useCallback((nextFilters: React.SetStateAction<Filters>) => {
    setCurrentPage(1)
    setFilters(nextFilters)
  }, [])

  // Virtual scrolling will handle rendering - no need for displayedEmployees or lazy loading

  // Handle employee selection
  const handleEmployeeSelect = useCallback((employeeId: string) => {
    clearSelectedEmployeeOverrides(employeeId)
    urlParams.updateUrl({ selected: employeeId })
    void queryClient.invalidateQueries({ queryKey: ['employees', 'selected', employeeId] })
  }, [clearSelectedEmployeeOverrides, queryClient, urlParams])

  const handleEmployeeDetailPanelOpenChange = useCallback((open: boolean) => {
    if (open) return
    clearSelectedEmployeeOverrides(null)
    urlParams.updateUrl({ selected: null })
  }, [clearSelectedEmployeeOverrides, urlParams])

  // Combined history
  const combinedHistory = useMemo(() => {
    const history: Array<{
      id: string
      date: string
      type: 'assignment' | 'transfer-out' | 'transfer-in' | 'recovery' | 'license' | 'accessory-assigned' | 'accessory-returned' | 'onboarding' | 'offboarding'
      data: any
    }> = []

    if (!selectedEmployeeDetail) return []

    // Add onboarding
    if (selectedEmployeeDetail.startDate) {
      history.push({
        id: `onboarding-${selectedEmployeeDetail.id}`,
        date: selectedEmployeeDetail.startDate,
        type: 'onboarding',
        data: {
          date: selectedEmployeeDetail.startDate,
          office: selectedEmployeeDetail.office,
          ticket: selectedEmployeeDetail.requestTicket,
          notes: null,
          performedBy: onboardingAuditLog?.user ? (onboardingAuditLog.user.name || onboardingAuditLog.user.username) : null,
        },
      })
    }

    // Add offboarding
    if (selectedEmployeeDetail.endDate) {
      history.push({
        id: `offboarding-${selectedEmployeeDetail.id}`,
        date: selectedEmployeeDetail.endDate,
        type: 'offboarding',
        data: {
          date: selectedEmployeeDetail.endDate,
          office: selectedEmployeeDetail.office,
          ticket: selectedEmployeeDetail.offboardingTicket,
          notes: null,
          performedBy: offboardingAuditLog?.user ? (offboardingAuditLog.user.name || offboardingAuditLog.user.username) : null,
        },
      })
    }

    // Add assignments
    assignmentHistory.forEach((assignment) => {
      history.push({
        id: `assignment-${assignment.id}`,
        date: assignment.assignedDate,
        type: 'assignment',
        data: assignment,
      })
    })

    // Add transfer out
    selectedEmployeeDetail.transferHistoryFrom.forEach((transfer) => {
      history.push({
        id: `transfer-out-${transfer.id}`,
        date: transfer.transferDate,
        type: 'transfer-out',
        data: transfer,
      })
    })

    // Add transfer in
    selectedEmployeeDetail.transferHistoryTo.forEach((transfer) => {
      history.push({
        id: `transfer-in-${transfer.id}`,
        date: transfer.transferDate,
        type: 'transfer-in',
        data: transfer,
      })
    })

    // Add recoveries
    recoveryHistory.forEach((recovery) => {
      history.push({
        id: `recovery-${recovery.id}`,
        date: recovery.recoveryDate,
        type: 'recovery',
        data: recovery,
      })
    })

    licenseHistory.forEach((licenseEntry) => {
      history.push({
        id: `license-${licenseEntry.id}`,
        date: licenseEntry.date,
        type: 'license',
        data: licenseEntry,
      })
    })

    selectedEmployeeDetail.accessoryAssignmentHistory.forEach((accessoryAssignment) => {
      history.push({
        id: `accessory-assigned-${accessoryAssignment.id}`,
        date: accessoryAssignment.assignedAt,
        type: 'accessory-assigned',
        data: accessoryAssignment,
      })
      if (accessoryAssignment.returnedAt) {
        history.push({
          id: `accessory-returned-${accessoryAssignment.id}`,
          date: accessoryAssignment.returnedAt,
          type: 'accessory-returned',
          data: accessoryAssignment,
        })
      }
    })

    // Sort by date (newest first)
    return history.sort((a, b) => {
      const dateA = new Date(a.date).getTime()
      const dateB = new Date(b.date).getTime()
      return dateB - dateA
    })
  }, [selectedEmployeeDetail, assignmentHistory, recoveryHistory, licenseHistory, onboardingAuditLog, offboardingAuditLog]) // eslint-disable-line react-doctor/exhaustive-deps

  const employeeHistoryPageCount = Math.max(1, Math.ceil(combinedHistory.length / EMPLOYEE_HISTORY_PAGE_SIZE))
  const employeeHistoryEffectivePage = Math.min(employeeHistoryPage, employeeHistoryPageCount)
  const employeeHistoryStartIndex = (employeeHistoryEffectivePage - 1) * EMPLOYEE_HISTORY_PAGE_SIZE
  const pagedEmployeeHistory = combinedHistory.slice(
    employeeHistoryStartIndex,
    employeeHistoryStartIndex + EMPLOYEE_HISTORY_PAGE_SIZE,
  )

  // A newly opened employee should always start at the latest five entries.
  // react-doctor-disable-next-line react-doctor/no-set-state-in-effect -- reset local pagination when the selected employee changes.
  useEffect(() => {
    setEmployeeHistoryPage(1)
  }, [selectedEmployeeId])

  // Notes handlers
  const handleAddNote = async () => {
    if (!selectedEmployeeId || !newNote.trim()) return

    setAddingNote(true)
    try {
      const res = await fetch(`/api/employees/${selectedEmployeeId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: newNote }),
      })

      if (res.ok) {
        const note = await res.json()
        setSelectedEmployeeOverrideId(selectedEmployeeId)
        setNotes([note, ...notes])
        setNewNote('')
        setShowAddNoteForm(false)
        toast.showSuccess('Note added successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to add note')
      }
    } catch (error) {
      console.error('Failed to add note:', error)
      toast.showError('Failed to add note')
    } finally {
      setAddingNote(false)
    }
  }

  const handleEditNote = (note: EmployeeNote) => {
    setEditingNoteId(note.id)
    setEditingNoteText(note.note)
  }

  const handleSaveNote = async () => {
    if (!selectedEmployeeId || !editingNoteId || !editingNoteText.trim()) return

    try {
      const res = await fetch(`/api/employees/${selectedEmployeeId}/notes/${editingNoteId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: editingNoteText }),
      })

      if (res.ok) {
        const updatedNote = await res.json()
        setSelectedEmployeeOverrideId(selectedEmployeeId)
        setNotes(notes.map((n) => (n.id === editingNoteId ? updatedNote : n)))
        setEditingNoteId(null)
        setEditingNoteText('')
        toast.showSuccess('Note updated successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to update note')
      }
    } catch (error) {
      console.error('Failed to update note:', error)
      toast.showError('Failed to update note')
    }
  }

  const handleCancelEdit = () => {
    setEditingNoteId(null)
    setEditingNoteText('')
  }

  const handleCancelAddNote = () => {
    setShowAddNoteForm(false)
  }

  // License transfer and recover handlers
  const handleLicenseTransfer = (licenseId: string) => {
    if (!selectedEmployeeId) return
    setSelectedLicenseForTransfer(licenseId)
    setSelectedToEmployeeId('')
    setToEmployeeSearch('')
    setTransferNotes('')
    setTransferLicenseDialogOpen(true)
  }

  const handleLicenseRecover = (licenseId: string) => {
    if (!selectedEmployeeId) return
    setSelectedLicenseForRecover(licenseId)
    setRecoverNotes('')
    setRecoverLicenseDialogOpen(true)
  }

  const handleLicenseTransferSubmit = async () => {
    if (!selectedLicenseForTransfer || !selectedEmployeeId || !selectedToEmployeeId) {
      toast.showError('Please select a license and destination employee')
      return
    }

    setTransferring(true)
    try {
      const res = await fetch('/api/licenses/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseId: selectedLicenseForTransfer,
          fromEmployeeId: selectedEmployeeId,
          toEmployeeId: selectedToEmployeeId,
          notes: transferNotes || null,
        }),
      })

      if (res.ok) {
        toast.showSuccess('License transferred successfully')
        setTransferLicenseDialogOpen(false)
        setSelectedLicenseForTransfer('')
        setSelectedToEmployeeId('')
        setToEmployeeSearch('')
        setTransferNotes('')
        // Refresh employee detail
        if (selectedEmployeeId) {
          handleEmployeeSelect(selectedEmployeeId)
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to transfer license')
      }
    } catch (error) {
      console.error('Failed to transfer license:', error)
      toast.showError('Failed to transfer license')
    } finally {
      setTransferring(false)
    }
  }

  const handleLicenseRecoverSubmit = async () => {
    if (!selectedLicenseForRecover || !selectedEmployeeId) {
      toast.showError('Please select a license')
      return
    }

    setRecovering(true)
    try {
      const res = await fetch('/api/licenses/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseId: selectedLicenseForRecover,
          employeeId: selectedEmployeeId,
          notes: recoverNotes || null,
        }),
      })

      if (res.ok) {
        toast.showSuccess('License recovered successfully')
        setRecoverLicenseDialogOpen(false)
        setSelectedLicenseForRecover('')
        setRecoverNotes('')
        // Refresh employee detail
        if (selectedEmployeeId) {
          handleEmployeeSelect(selectedEmployeeId)
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to recover license')
      }
    } catch (error) {
      console.error('Failed to recover license:', error)
      toast.showError('Failed to recover license')
    } finally {
      setRecovering(false)
    }
  }

  // Filter employees for transfer dialog
  const filteredToEmployees = useMemo(() => {
    if (!toEmployeeSearch) return employees.filter(e => e.id !== selectedEmployeeId)
    const search = toEmployeeSearch.toLowerCase()
    return employees.filter(e => 
      e.id !== selectedEmployeeId && (
        e.name.toLowerCase().includes(search) ||
        e.jobTitle.toLowerCase().includes(search) ||
        e.office.name.toLowerCase().includes(search)
      )
    )
  }, [employees, toEmployeeSearch, selectedEmployeeId]) // eslint-disable-line react-doctor/exhaustive-deps

  const handleDeleteNote = async (noteId: string) => {
    if (!selectedEmployeeId) return

    toast.showConfirm(
      'Are you sure you want to delete this note? This action cannot be undone.',
      async () => {
        try {
          const res = await fetch(`/api/employees/${selectedEmployeeId}/notes/${noteId}`, {
            method: 'DELETE',
          })

          if (res.ok) {
            setSelectedEmployeeOverrideId(selectedEmployeeId)
            setNotes(notes.filter((n) => n.id !== noteId))
            toast.showSuccess('Note deleted successfully')
          } else {
            const error = await res.json()
            toast.showError(error.error || 'Failed to delete note')
          }
        } catch (error) {
          console.error('Failed to delete note:', error)
          toast.showError('Failed to delete note')
        }
      }
    )
  }

  const canEditNote = (note: EmployeeNote) => {
    return session?.user?.id === note.user.id
  }

  // Employee actions
  const handleEditClick = () => {
    if (!selectedEmployeeDetail) return
    setEditFormData({
      name: selectedEmployeeDetail.name,
      jobTitle: selectedEmployeeDetail.jobTitle,
      department: selectedEmployeeDetail.department || '',
      officeId: selectedEmployeeDetail.office.id,
      entity: selectedEmployeeDetail.entity || '',
      startDate: selectedEmployeeDetail.startDate.split('T')[0],
      endDate: selectedEmployeeDetail.endDate ? selectedEmployeeDetail.endDate.split('T')[0] : '',
      requestTicket: selectedEmployeeDetail.requestTicket || '',
      offboardingTicket: selectedEmployeeDetail.offboardingTicket || '',
      remoteWork: selectedEmployeeDetail.remoteWork || '',
      lineManager: selectedEmployeeDetail.lineManager || '',
    })
    setEditDialogOpen(true)
  }

  const handleEditSubmit = async () => {
    if (!selectedEmployeeId) return

    try {
      const res = await fetch(`/api/employees/${selectedEmployeeId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...editFormData, requestTicket: editFormData.requestTicket || null, offboardingTicket: selectedEmployeeDetail?.endDate ? (editFormData.offboardingTicket || null) : undefined, endDate: selectedEmployeeDetail?.endDate ? (editFormData.endDate || null) : undefined, remoteWork: editFormData.remoteWork || null, lineManager: editFormData.lineManager || null }),
      })

      if (res.ok) {
        const updated = await res.json()
        queryClient.setQueryData<Employee[]>(['employees'], (previous = []) =>
          previous.map((employee) => (employee.id === selectedEmployeeId ? { ...employee, ...updated } : employee))
        )
        const refreshed = await fetchEmployeeSelectionBundle(selectedEmployeeId)
        queryClient.setQueryData(['employees', 'selected', selectedEmployeeId], refreshed)
        setSelectedEmployeeOverrideId(null)
        setSelectedEmployeeDetail(null)
        setEditDialogOpen(false)
        toast.showSuccess('Employee updated successfully')
      } else {
        const error = await res.json()
        const message = Array.isArray(error.error)
          ? error.error.flatMap((issue: { message?: string }) => issue.message ? [issue.message] : []).join('. ')
          : error.error
        toast.showError(message || 'Failed to update employee')
      }
    } catch (error) {
      console.error('Failed to update employee:', error)
      toast.showError('Failed to update employee')
    }
  }

  const handleDeleteClick = () => {
    setDeleteDialogOpen(true)
  }

  const handleDeleteSubmit = async () => {
    if (!selectedEmployeeId) return

    try {
      const res = await fetch(`/api/employees/${selectedEmployeeId}`, {
        method: 'DELETE',
      })

      if (res.ok) {
        queryClient.setQueryData<Employee[]>(['employees'], (previous = []) =>
          previous.filter((employee) => employee.id !== selectedEmployeeId)
        )
        clearSelectedEmployeeOverrides(null)
        urlParams.updateUrl({ selected: null })
        setDeleteDialogOpen(false)
        toast.showSuccess('Employee deleted successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to delete employee')
      }
    } catch (error) {
      console.error('Failed to delete employee:', error)
      toast.showError('Failed to delete employee')
    }
  }

  const handleDeactivateClick = () => {
    if (!selectedEmployeeDetail) return
    openOffboardingWizard(selectedEmployeeDetail.id)
  }

  const handleDeactivateSubmit = async () => {
    if (!selectedEmployeeId || !deactivateFormData.endDate) return

    try {
      // Update employee end date
      const updateRes = await fetch(`/api/employees/${selectedEmployeeId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endDate: deactivateFormData.endDate,
          offboardingTicket: deactivateFormData.offboardingTicket || null,
        }),
      })

      if (!updateRes.ok) {
        const error = await updateRes.json()
        throw new Error(error.error || 'Failed to update employee')
      }

      // Recover equipment
      if (deactivateFormData.equipmentIds.length > 0) {
        const recoverRes = await fetch('/api/equipment/recover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employeeId: selectedEmployeeId,
            equipmentIds: deactivateFormData.equipmentIds,
            recoveryType: deactivateFormData.recoveryType,
            officeId: deactivateFormData.recoveryType === 'office' ? deactivateFormData.officeId : undefined,
            toEmployeeId: deactivateFormData.recoveryType === 'employee' ? deactivateFormData.toEmployeeId : undefined,
            offboardingTicket: deactivateFormData.offboardingTicket || null,
            notes: deactivateFormData.notes || null,
          }),
        })

        if (!recoverRes.ok) {
          const error = await recoverRes.json()
          throw new Error(error.error || 'Failed to recover equipment')
        }
      }

      // Refresh employee data
      await handleEmployeeSelect(selectedEmployeeId)
      setDeactivateDialogOpen(false)
      toast.showSuccess('Employee deactivated and equipment recovered successfully')
    } catch (error: any) {
      console.error('Failed to deactivate employee:', error)
      toast.showError(error.message || 'Failed to deactivate employee')
    }
  }

  const handleTrackToggle = async () => {
    if (!selectedEmployeeId) return

    try {
      if (isTracking) {
        const res = await fetch(`/api/employees/${selectedEmployeeId}/track`, {
          method: 'DELETE',
        })
        if (res.ok) {
          setSelectedEmployeeOverrideId(selectedEmployeeId)
          setIsTracking(false)
          queryClient.setQueryData<TrackingCountsResponse>(
            ['employees', 'track', 'counts', employeeIdsForTracking],
            (previous) => ({
              counts: {
                ...(previous?.counts ?? {}),
                [selectedEmployeeId]: Math.max(0, (previous?.counts?.[selectedEmployeeId] || 0) - 1),
              },
              trackers: previous?.trackers ?? {},
            })
          )
          await queryClient.invalidateQueries({ queryKey: ['employees', 'track', 'my-tracked-details'] })
          await queryClient.invalidateQueries({ queryKey: ['employees', 'track', 'counts'] })
          toast.showSuccess('Stopped tracking employee')
        } else {
          toast.showError('Failed to stop tracking')
        }
      } else {
        const res = await fetch(`/api/employees/${selectedEmployeeId}/track`, {
          method: 'POST',
        })
        if (res.ok) {
          setSelectedEmployeeOverrideId(selectedEmployeeId)
          setIsTracking(true)
          queryClient.setQueryData<TrackingCountsResponse>(
            ['employees', 'track', 'counts', employeeIdsForTracking],
            (previous) => ({
              counts: {
                ...(previous?.counts ?? {}),
                [selectedEmployeeId]: (previous?.counts?.[selectedEmployeeId] || 0) + 1,
              },
              trackers: previous?.trackers ?? {},
            })
          )
          await queryClient.invalidateQueries({ queryKey: ['employees', 'track', 'my-tracked-details'] })
          await queryClient.invalidateQueries({ queryKey: ['employees', 'track', 'counts'] })
          toast.showSuccess('Now tracking employee')
        } else {
          const error = await res.json()
          toast.showError(error.error || 'Failed to track employee')
        }
      }
    } catch (error) {
      console.error('Failed to toggle tracking:', error)
      toast.showError('Failed to toggle tracking')
    }
  }


  // Equipment actions
  const handleEquipmentHistory = (equipmentId: string) => {
    setSelectedEquipmentId(equipmentId)
    setHistoryModalOpen(true)
  }

  const handleEquipmentRecover = (equipmentId: string) => {
    openRecoverDialog({
      employeeId: selectedEmployeeId || undefined,
      equipmentIds: [equipmentId],
    })
  }

  const handleEquipmentTransfer = (equipmentId: string) => {
    openTransferDialog({
      fromEmployeeId: selectedEmployeeId || undefined,
      equipmentIds: [equipmentId],
    })
  }

  const closeAccessoryAction = () => {
    setSelectedAccessoryAction(null)
    setSelectedAccessory(null)
    setAccessoryHistoryEntries([])
    setAccessoryTransferEmployeeId('')
    setAccessoryTransferEmployee(null)
    setAccessoryActionNotes('')
    setAccessoryHistoryLoading(false)
  }

  const handleAccessoryAction = async (
    assignment: EmployeeAccessoryAssignment,
    action: 'history' | 'recover' | 'transfer',
  ) => {
    setSelectedAccessory(assignment.accessory)
    setSelectedAccessoryAction(action)
    setAccessoryActionNotes('')
    setAccessoryTransferEmployeeId('')
    setAccessoryTransferEmployee(null)
    if (action !== 'history') return

    setAccessoryHistoryLoading(true)
    try {
      const response = await fetch(`/api/accessories/${encodeURIComponent(assignment.accessory.id)}`)
      if (!response.ok) throw new Error('Failed to load accessory history')
      const payload = await response.json() as { auditLogs?: EmployeeAccessoryHistoryEntry[] }
      setAccessoryHistoryEntries(payload.auditLogs || [])
    } catch (error) {
      console.error('Failed to load accessory history:', error)
      toast.showError('Failed to load accessory history')
    } finally {
      setAccessoryHistoryLoading(false)
    }
  }

  const submitAccessoryAction = async () => {
    if (!selectedAccessory || !selectedAccessoryAction || !selectedEmployeeId) return
    if (selectedAccessoryAction === 'transfer' && !accessoryTransferEmployeeId) {
      toast.showError('Please select a destination employee')
      return
    }

    setAccessoryActionPending(true)
    try {
      const body = selectedAccessoryAction === 'recover'
        ? { action: 'recover', notes: accessoryActionNotes || null }
        : { action: 'transfer', employeeId: accessoryTransferEmployeeId, notes: accessoryActionNotes || null }
      const response = await fetch(`/api/accessories/${encodeURIComponent(selectedAccessory.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Failed to update accessory')
      toast.showSuccess(selectedAccessoryAction === 'recover' ? 'Accessory recovered successfully' : 'Accessory transferred successfully')
      closeAccessoryAction()
      handleEmployeeSelect(selectedEmployeeId)
    } catch (error) {
      console.error('Failed to update accessory:', error)
      toast.showError(error instanceof Error ? error.message : 'Failed to update accessory')
    } finally {
      setAccessoryActionPending(false)
    }
  }

  const selectedDeactivateEquipmentIds = new Set(deactivateFormData.equipmentIds)

  const employeeTabs = [
    { label: 'All', count: employeeTabCounts.all, active: !trackedOnly && filters.status === 'all', onClick: () => { setTrackedOnly(false); updateFilters((current) => ({ ...current, status: 'all' })) } },
    { label: 'Active', count: employeeTabCounts.active, active: !trackedOnly && filters.status === 'active', onClick: () => { setTrackedOnly(false); updateFilters((current) => ({ ...current, status: 'active' })) } },
    { label: 'Offboarded', count: employeeTabCounts.former, active: !trackedOnly && filters.status === 'inactive', onClick: () => { setTrackedOnly(false); updateFilters((current) => ({ ...current, status: 'inactive' })) } },
    { label: 'Tracked', count: employeeTabCounts.tracked, active: trackedOnly, onClick: () => { setTrackedOnly(true); updateFilters((current) => ({ ...current, status: 'all' })) } },
  ]

  return (
    <div className="min-h-[520px] lg:min-h-[680px] lg:pr-10">
      <div className="grid min-h-0 grid-cols-1 gap-3">
        {/* Directory workspace */}
        <div className="flex min-h-0 flex-col rounded-lg border border-border/80 bg-card shadow-[var(--shadow-sm)]">
        <div className="border-b border-border/80 px-4 py-3">
          <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">People operations</div>
              <h1 className="mt-1 text-xl font-semibold tracking-tight">Employees</h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Showing {filteredEmployees.length.toLocaleString()} of {(employeesData?.pageInfo.totalItems ?? 0).toLocaleString()} records
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs sm:flex">
              <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2">
                <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Active</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">{employeeStats.active.toLocaleString()}</div>
              </div>
              <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2">
                <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Offices</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">{employeeStats.officeCount.toLocaleString()}</div>
              </div>
              <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2">
                <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Assets</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">{employeeStats.assignedAssets.toLocaleString()}</div>
              </div>
            </div>
          </div>
          <div className="mt-3 flex gap-1 overflow-x-auto border-b border-border/70">
            {employeeTabs.map((tab) => (
              <button
                key={tab.label}
                type="button"
                onClick={tab.onClick}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center gap-2 border-b-2 px-3 text-[13px] font-medium transition-colors',
                  tab.active
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label}
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] tabular-nums">{tab.count.toLocaleString()}</span>
              </button>
            ))}
          </div>
        </div>
        {/* Search and Filters */}
        <div className="border-b border-border/80 p-3">
          <div className="flex flex-col gap-2 xl:flex-row xl:items-center">
            <div className="relative min-w-[240px] flex-1">
              <MagnifyingGlass className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={searchPlaceholder('employees')}
                value={searchTerm}
                onChange={(e) => updateSearchTerm(e.target.value)}
                className="h-9 pl-8"
              />
            </div>
            <div className="relative flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-9 justify-start"
                onClick={() => setFiltersOpen(!filtersOpen)}
              >
                <FunnelSimple className="mr-2 h-4 w-4" />
                Advanced Filters
                {hasActiveFilters && (
                  <span className="ml-2 rounded-[4px] bg-primary/10 px-2 py-0.5 text-xs text-primary">
                    Active
                  </span>
                )}
              </Button>
              {filtersOpen && (
                <EmployeeFiltersDropdown
                  open={filtersOpen}
                  onClose={() => setFiltersOpen(false)}
                  filters={filters}
                  onFiltersChange={updateFilters}
                  offices={offices}
                />
              )}
            </div>
          </div>
        </div>

        {/* Employee table */}
        <div ref={employeeListRef} className={cn('min-h-0 transition-opacity', employeesFetching && !employeesLoading && 'opacity-70')}>
          {loading ? (
            <div className="space-y-2 p-3">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="rounded-md border border-border/70 bg-background p-3">
                  <Skeleton className="h-4 w-3/4 mb-2" />
                  <Skeleton className="h-3 w-1/2 mb-1" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              ))}
            </div>
          ) : filteredEmployees.length === 0 ? (
            <div className="m-3 flex h-[calc(100%-1.5rem)] items-center justify-center rounded-lg border border-dashed border-border/80 py-8 text-center text-muted-foreground">
              <p className="text-sm">No employees found</p>
            </div>
          ) : (
            <div className="min-h-0">
              <div className="grid grid-cols-[minmax(140px,1.2fr)_minmax(95px,0.8fr)_minmax(110px,0.9fr)] border-y border-border/80 bg-muted/50 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground lg:grid-cols-[minmax(200px,1.25fr)_minmax(120px,0.75fr)_minmax(130px,0.9fr)_108px_108px_64px_64px_96px_56px]">
                <div>Employee</div>
                <div>Office</div>
                <div>Role</div>
                <div className="hidden lg:block">Start Date</div>
                <div className="hidden lg:block">End Date</div>
                <div className="hidden lg:block">Tickets</div>
                <div className="hidden lg:block">Assets</div>
                <div className="hidden lg:block">Status</div>
                <div className="hidden text-right lg:block">Tracked</div>
              </div>
              <div>
                {paginatedEmployees.map((employee) => {
                  const isActive = !employee.endDate
                  const isSelected = selectedEmployeeId === employee.id
                  const isTracked = trackedEmployeeIds.has(employee.id)
                  const trackingCount = trackingCounts[employee.id] || 0
                  const trackers = trackingTrackers[employee.id] || []
                  const initials = employee.name
                    .split(' ')
                    .map((part) => part[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()
                  return (
                    <button
                      type="button"
                      key={employee.id}
                      onClick={() => handleEmployeeSelect(employee.id)}
                      className={cn(
                        'grid w-full grid-cols-[minmax(140px,1.2fr)_minmax(95px,0.8fr)_minmax(110px,0.9fr)] items-center gap-0 border-b border-border/60 px-3 py-2 text-left text-xs transition-[background-color,border-color,box-shadow] duration-150 lg:grid-cols-[minmax(200px,1.25fr)_minmax(120px,0.75fr)_minmax(130px,0.9fr)_108px_108px_64px_64px_96px_56px] lg:py-2.5',
                        isSelected
                          ? 'bg-primary/10 shadow-[inset_3px_0_0_hsl(var(--primary))]'
                          : 'bg-transparent hover:bg-muted/35'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted text-[11px] font-semibold text-muted-foreground lg:flex">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{employee.name}</div>
                          <div className="hidden truncate text-xs text-muted-foreground lg:block">{employee.entity || 'Employee record'}</div>
                        </div>
                      </div>
                      <div className="truncate text-muted-foreground">{employee.office.name}</div>
                      <div className="truncate text-muted-foreground">{employee.jobTitle}</div>
                      <div className="hidden whitespace-nowrap tabular-nums text-muted-foreground lg:block">{format(new Date(employee.startDate), 'MMM dd, yyyy')}</div>
                      <div className="hidden whitespace-nowrap tabular-nums text-muted-foreground lg:block">
                        {employee.endDate ? format(new Date(employee.endDate), 'MMM dd, yyyy') : '-'}
                      </div>
                      <div className="hidden tabular-nums text-muted-foreground lg:block">
                        {(employee.requestTicket ? 1 : 0) + (employee.offboardingTicket ? 1 : 0)}
                      </div>
                      <div className="hidden tabular-nums text-muted-foreground lg:block">{employee.equipmentAssignments.length}</div>
                      <div className="hidden lg:block">
                        <DetailPill variant={isActive ? 'success' : 'warning'}>
                          {isActive ? 'Active' : 'Offboarded'}
                        </DetailPill>
                      </div>
                      <div className="hidden items-center justify-end text-muted-foreground lg:flex">
                        <TrackedBell count={trackingCount} trackers={trackers} active={isTracked} />
                      </div>
                    </button>
                  )
                })}
              </div>
              <SharedPagination page={activeEmployeePage} pageCount={employeeTotalPages} pageSize={EMPLOYEES_PAGE_SIZE} totalItems={employeesData?.pageInfo.totalItems ?? 0} itemLabel="employees" onPageChange={setCurrentPage} disabled={employeesFetching && employeesPlaceholder} className="px-3" />
            </div>
          )}
        </div>
        </div>

        {/* Mobile employee selector */}
        <div className="hidden border-b border-border/80 bg-card/35 p-4 xl:hidden">
          <div className="space-y-3">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Find employee</div>
              <div className="relative mt-2">
                <MagnifyingGlass className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder={searchPlaceholder('employees')}
                  value={searchTerm}
                  onChange={(e) => updateSearchTerm(e.target.value)}
                  className="h-11 pl-9"
                />
              </div>
            </div>
            {searchTerm.trim().length > 0 && (
              <div className="max-h-56 space-y-2 overflow-y-auto">
                {filteredEmployees.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border/80 px-3 py-4 text-sm text-muted-foreground">
                    No employees match this search.
                  </div>
                ) : (
                  filteredEmployees.slice(0, 8).map((employee) => {
                    const isActive = !employee.endDate
                    const isSelected = selectedEmployeeId === employee.id
                    return (
                      <button
                        type="button"
                        key={employee.id}
                        onClick={() => {
                          handleEmployeeSelect(employee.id)
                          updateSearchTerm('')
                        }}
                        className={cn(
                          'w-full rounded-lg border px-3 py-3 text-left transition-[border-color,background-color]',
                          isSelected
                            ? 'border-primary/40 bg-primary/10'
                            : 'border-border/80 bg-card hover:border-primary/30'
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', isActive ? 'bg-emerald-500' : 'bg-red-500')} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{employee.name}</div>
                            <div className="mt-0.5 truncate text-xs text-muted-foreground">{employee.jobTitle}</div>
                            <div className="truncate text-xs text-muted-foreground">{employee.office.name}</div>
                          </div>
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            )}
            {searchTerm.trim().length === 0 && selectedEmployeeDetail && (
              <div className="rounded-lg border border-border/80 bg-card px-3 py-3">
                <div className="text-xs text-muted-foreground">Selected employee</div>
                <div className="mt-1 truncate text-sm font-medium">{selectedEmployeeDetail.name}</div>
                <div className="truncate text-xs text-muted-foreground">{selectedEmployeeDetail.jobTitle}</div>
              </div>
            )}
          </div>
        </div>

        <EmployeeCompanyOverview stats={employeeStats} />
      </div>

      <DetailSidePanel
        open={Boolean(selectedEmployeeId)}
        onOpenChange={handleEmployeeDetailPanelOpenChange}
        title={selectedEmployeeDetail?.name || 'Employee Detail'}
        description={selectedEmployeeDetail ? [selectedEmployeeDetail.jobTitle, selectedEmployeeDetail.department].filter(Boolean).join(' / ') : 'Loading employee details'}
        size="workspace"
        contentClassName="px-3 py-3 sm:px-4 sm:py-4"
      >
        {loadingDetail ? (
        <div className="min-h-0 overflow-y-auto rounded-lg border border-border/80 bg-card p-4 shadow-[var(--shadow-sm)] scrollbar-hide md:p-6">
          <div className="space-y-4">
            <Skeleton className="h-8 w-64" />
            <div className="flex items-center gap-6 flex-wrap">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Skeleton className="h-5 w-5 rounded" />
                  <div>
                    <Skeleton className="h-4 w-16 mb-2" />
                    <Skeleton className="h-5 w-24" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <Skeleton className="h-px w-full" />
          <div className="space-y-4">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-32 w-full" />
          </div>
        </div>
        ) : selectedEmployeeDetail ? (
          <div className="min-h-0 overflow-y-auto rounded-lg border border-border/80 bg-card shadow-[var(--shadow-sm)] scrollbar-hide">
            {/* Employee Details Section */}
            <div className="space-y-3 p-3 sm:p-4">
            {/* Employee Info */}
            <div className="relative rounded-lg border border-border/80 bg-muted/20 p-3">
              <div className="flex flex-col gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="hidden shrink-0 rounded-lg border border-border/80 bg-background p-2 2xl:block">
                    <EmployeeQRCode
                      employeeId={selectedEmployeeDetail.id}
                      employeeName={selectedEmployeeDetail.name}
                      size={72}
                    />
                  </div>
                  <div className="min-w-0 pr-40">
                    <div className="mb-2 inline-flex items-center gap-2 rounded-[4px] border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground">
                      <span className={cn('h-1.5 w-1.5 rounded-full', selectedEmployeeDetail.endDate ? 'bg-red-500' : 'bg-emerald-500')} />
                      {selectedEmployeeDetail.endDate ? 'Offboarded' : 'Active'}
                    </div>
                    <h2 className="truncate text-xl font-semibold leading-tight tracking-tight text-card-foreground">
                      {selectedEmployeeDetail.name}
                    </h2>
                    <p className="mt-1 truncate text-sm text-muted-foreground">
                      {[selectedEmployeeDetail.jobTitle, selectedEmployeeDetail.department].filter(Boolean).join(' / ')}
                    </p>
                  </div>
                </div>

                <div className="absolute right-3 top-3 flex items-center gap-1">
                  <Button variant="outline" size="icon" onClick={handleDeactivateClick} className="h-8 w-8" title="Offboard employee" aria-label="Offboard employee">
                    <UserMinus className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="outline" size="icon" onClick={handleEditClick} className="h-8 w-8" title="Edit employee" aria-label="Edit employee">
                    <PencilSimple className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="outline" size="icon" onClick={handleDeleteClick} className="h-8 w-8" title="Delete employee" aria-label="Delete employee">
                    <Trash className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant={isTracking ? 'default' : 'outline'}
                    size="icon"
                    onClick={handleTrackToggle}
                    className="h-8 w-8"
                    title={isTracking ? 'Stop tracking' : 'Track employee'}
                    aria-label={isTracking ? 'Stop tracking' : 'Track employee'}
                  >
                    {isTracking ? <BellSlash className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>

              <div className="mx-auto mt-3 grid w-full max-w-5xl grid-cols-1 overflow-hidden rounded-md border border-border/60 bg-muted/10 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-3 px-4 py-3 text-center lg:border-r lg:border-border/60">
                  <div>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                    <Buildings className="h-3.5 w-3.5" />
                    Office
                  </div>
                  <div className="truncate text-sm font-medium leading-5">{selectedEmployeeDetail.office.name}</div>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                      <Buildings className="h-3.5 w-3.5" /> Entity
                    </div>
                    <div className="truncate text-sm font-medium leading-5">{selectedEmployeeDetail.entity || '-'}</div>
                  </div>
                </div>
                <div className="space-y-3 border-t border-border/60 px-4 py-3 text-center sm:border-l sm:border-t-0 lg:border-l-0 lg:border-r">
                  <div>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                    <Briefcase className="h-3.5 w-3.5" />
                    Remote
                  </div>
                  <div className="truncate text-sm font-medium leading-5">{selectedEmployeeDetail.remoteWork || '-'}</div>
                  </div>
                  <div>
                    <div className="text-[11px] leading-4 text-muted-foreground">Line Manager</div>
                    <div className="truncate text-sm font-medium leading-5">
                      {selectedEmployeeDetail.lineManagerEmployee ? (
                        <Link
                          href={`/employees?selected=${encodeURIComponent(selectedEmployeeDetail.lineManagerEmployee.id)}`}
                          scroll={false}
                          aria-label={`Open ${selectedEmployeeDetail.lineManagerEmployee.name}'s employee profile`}
                          className="font-semibold text-primary underline-offset-2 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {selectedEmployeeDetail.lineManagerEmployee.name}
                        </Link>
                      ) : selectedEmployeeDetail.lineManager || '-'}
                    </div>
                  </div>
                </div>
                <div className="space-y-3 border-t border-border/60 px-4 py-3 text-center sm:border-t lg:border-r lg:border-t-0">
                  <div>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                    <CalendarBlank className="h-3.5 w-3.5" />
                    Start date
                  </div>
                  <div className="truncate text-sm font-medium leading-5 tabular-nums">
                    {format(new Date(selectedEmployeeDetail.startDate), 'MMM dd, yyyy')}
                  </div>
                  </div>
                  <div>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] leading-4 text-muted-foreground"><CalendarX className="h-3.5 w-3.5" />End date</div>
                  <div className="truncate text-sm font-medium leading-5 tabular-nums">{selectedEmployeeDetail.endDate ? format(new Date(selectedEmployeeDetail.endDate), 'MMM dd, yyyy') : '-'}</div>
                  </div>
                </div>
                <div className="space-y-3 border-t border-border/60 px-4 py-3 text-center sm:border-l lg:border-l-0 lg:border-t-0">
                  <div>
                    <div className="flex items-center justify-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                      <Ticket className="h-3.5 w-3.5" />
                      Onboarding ticket
                    </div>
                    <div className="flex min-w-0 items-center justify-center gap-1.5 text-sm font-medium leading-5">
                      {selectedEmployeeDetail.requestTicket && jiraEnabled && jiraBaseUrl ? (
                        <a
                          href={createJiraLink(selectedEmployeeDetail.requestTicket, jiraBaseUrl) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex min-w-0 items-center gap-1 text-primary hover:underline"
                        >
                          <span className="truncate">{selectedEmployeeDetail.requestTicket}</span>
                          <ArrowSquareOut className="h-3 w-3 shrink-0" />
                        </a>
                      ) : selectedEmployeeDetail.requestTicket ? (
                        <span className="truncate">{selectedEmployeeDetail.requestTicket}</span>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </div>
                  </div>
                  <div>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                    <Ticket className="h-3.5 w-3.5" />
                    Offboarding ticket
                  </div>
                  <div className="flex min-w-0 items-center justify-center gap-1.5 text-sm font-medium leading-5">
                    {selectedEmployeeDetail.offboardingTicket ? (
                      jiraEnabled && jiraBaseUrl ? (
                          <a
                            href={createJiraLink(selectedEmployeeDetail.offboardingTicket, jiraBaseUrl) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex min-w-0 items-center gap-1 text-primary hover:underline"
                          >
                            <span className="truncate">{selectedEmployeeDetail.offboardingTicket}</span>
                            <ArrowSquareOut className="h-3 w-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="truncate">{selectedEmployeeDetail.offboardingTicket}</span>
                        )
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="flex items-center justify-between gap-4 rounded-lg border border-border/80 bg-muted/15 p-3">
                <div className="min-w-0"><div className="flex items-center gap-2 text-sm font-semibold"><FileText className="h-4 w-4 text-muted-foreground" />Notes</div><div className="mt-1 text-xs text-muted-foreground">{notes.length} {notes.length === 1 ? 'note' : 'notes'}{notes[0] ? <span className={currentTime !== null && format(new Date(notes[0].createdAt), 'yyyy-MM-dd') === format(new Date(currentTime), 'yyyy-MM-dd') ? 'text-emerald-600 dark:text-emerald-400' : ''}> · Latest {format(new Date(notes[0].createdAt), 'MMM dd, yyyy, h:mm a')}</span> : null}</div></div>
                <div className="flex shrink-0 gap-2"><Button variant="outline" size="sm" onClick={() => { setDocumentsDialogOpen(false); setNotesDialogOpen(true) }}>View Notes</Button><Button size="sm" onClick={() => { setDocumentsDialogOpen(false); setShowAddNoteForm(true); setNotesDialogOpen(true) }}><Plus className="h-3.5 w-3.5" />Add Note</Button></div>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-lg border border-border/80 bg-muted/15 p-3">
                <div className="min-w-0"><div className="flex items-center gap-2 text-sm font-semibold"><FileText className="h-4 w-4 text-muted-foreground" />Documents</div><div className="mt-1 text-xs text-muted-foreground">{employeeDocuments.length} {employeeDocuments.length === 1 ? 'document' : 'documents'} attached</div></div>
                <Button variant="outline" size="sm" onClick={() => { setNotesDialogOpen(false); setDocumentsDialogOpen(true) }}>Manage Documents</Button>
              </div>
            </div>

            {/* Separator */}
            <div aria-hidden="true" className="my-2 h-px w-full bg-border/60" />

            {/* Assigned Equipment Section */}
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Package className="h-4 w-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold uppercase tracking-[0.04em]">Assigned Equipment</h3>
                <span className="text-border">|</span><Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setAssignEquipmentDialogOpen(true)}><Plus className="h-3.5 w-3.5" />Assign Equipment</Button>
              </div>
              {selectedEmployeeDetail.equipmentAssignments.length === 0 ? (
              selectedEmployeeDetail.accessoryAssignments.length === 0 ? <p className="text-muted-foreground">No equipment or accessories assigned</p> : null
            ) : (
              <>
              <div className="space-y-2 lg:hidden">
                {selectedEmployeeDetail.equipmentAssignments.map((assignment) => {
                  const eq = assignment.equipment
                  const specs = [
                    eq.customCpu || eq.cpu,
                    eq.customRam || eq.ram,
                    eq.customStorage || eq.storage,
                    eq.customGpu,
                  ]
                    .filter(Boolean)
                    .join(' / ')

                  return (
                    <div key={assignment.id} className="rounded-lg border border-border/80 bg-card p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <EmployeeEquipmentThumb equipmentType={eq.equipmentType} className="h-9 w-9" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">
                              <EquipmentIdentityTooltip name={eq.equipmentType.name} identifiers={eq} />
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">{eq.equipmentType.category}</div>
                          </div>
                        </div>
                        <DetailPill variant={getStatusPillVariant(eq.status)}>
                          {formatStatus(eq.status)}
                        </DetailPill>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <div className="col-span-2">
                          <div className="text-muted-foreground">Specs</div>
                          <div className="truncate font-medium">{specs || '-'}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Assigned</div>
                          <div className="truncate font-medium">{format(new Date(assignment.assignedDate), 'MMM dd, yyyy')}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Assigned by</div>
                          <div className="truncate font-medium">{assignment.assignedBy?.name || '-'}</div>
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <Button variant="outline" size="sm" onClick={() => handleEquipmentHistory(eq.id)}>
                          <ClockCounterClockwise className="h-4 w-4" />
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => handleEquipmentRecover(eq.id)}>
                          <ArrowCounterClockwise className="h-4 w-4" />
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => handleEquipmentTransfer(eq.id)}>
                          <ArrowsLeftRight className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (selectedEmployeeDetail) {
                      setAssignEquipmentDialogOpen(true)
                    }
                  }}
                  className="hidden"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Assign Equipment
                </Button>
              </div>
              <div className="hidden lg:block">
                <Table className="table-fixed min-w-[52rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[34%] text-xs">Equipment</TableHead>
                      <TableHead className="w-[12%] text-xs">Specs</TableHead>
                      <TableHead className="w-[11%] text-xs">Status</TableHead>
                      <TableHead className="w-[18%] text-xs">Assigned by</TableHead>
                      <TableHead className="w-[10%] text-xs">Ticket</TableHead>
                      <TableHead className="w-[9%] text-xs">QR</TableHead>
                       <TableHead className="w-[7rem] min-w-[7rem] max-w-[7rem] whitespace-nowrap pl-1 pr-4 text-right text-xs">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedEmployeeDetail.equipmentAssignments.map((assignment) => {
                      const eq = assignment.equipment
                      return (
                        <TableRow key={assignment.id} className="hover:bg-muted/50">
                          <TableCell className="max-w-0">
                            <div className="flex min-w-0 items-center gap-2">
                              <EmployeeEquipmentThumb equipmentType={eq.equipmentType} className="h-8 w-8" />
                              <div className="min-w-0">
                                <div className="min-w-0 truncate text-sm font-medium">
                                  <EquipmentIdentityTooltip name={eq.equipmentType.name} identifiers={eq} />
                                </div>
                                <div className="mt-0.5 truncate text-xs text-muted-foreground">{eq.equipmentType.category}</div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="max-w-0 text-xs text-muted-foreground">
                            <EquipmentSpecsPopover equipment={eq} />
                          </TableCell>
                          <TableCell className="text-xs">
                            <DetailPill variant={getStatusPillVariant(eq.status)}>
                              {formatStatus(eq.status)}
                            </DetailPill>
                          </TableCell>
                          <TableCell className="max-w-0 text-xs">
                            {assignment.assignedBy ? (
                              <a
                                href={`/profile?username=${encodeURIComponent(assignment.assignedBy.username)}`}
                                className="block truncate font-medium hover:text-primary hover:underline"
                              >
                                {assignment.assignedBy.name || assignment.assignedBy.username}
                              </a>
                            ) : '-'}
                          </TableCell>
                          <TableCell className="max-w-0 overflow-hidden text-xs">
                            {assignment.purchaseTicket ? (
                              jiraEnabled && jiraBaseUrl ? (
                                <a
                                  href={createJiraLink(assignment.purchaseTicket, jiraBaseUrl) || '#'}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex min-w-0 items-center gap-1 text-primary hover:underline"
                                >
                                  <span className="truncate">{assignment.purchaseTicket}</span>
                                  <ArrowSquareOut className="h-3 w-3 shrink-0" />
                                </a>
                              ) : (
                                <span className="block truncate" title={assignment.purchaseTicket}>{assignment.purchaseTicket}</span>
                              )
                            ) : (
                              '-'
                            )}
                          </TableCell>
                          <TableCell className="text-xs"><Button variant="ghost" size="sm" className="h-8 px-2" disabled={!eq.qrGeneratedAt} onClick={() => { const path = eq.qrGroup ? `/equipment-qr/${encodeURIComponent(eq.qrGroup.token)}` : `/inventory/equipment/${encodeURIComponent(eq.id)}/history`; setEquipmentQrViewer({ value: `${window.location.origin}${path}`, filename: `equipment-qr-${eq.assetTag || eq.id}` }) }}>{eq.qrGeneratedAt && <span className={cn('mr-1.5 h-2.5 w-2.5 rounded-full', eq.qrGroup ? 'bg-fuchsia-500' : 'bg-purple-500')} />}View</Button></TableCell>
                           <TableCell className="w-[7rem] min-w-[7rem] max-w-[7rem] whitespace-nowrap pl-1 pr-4 text-right text-xs">
                            <div className="inline-flex items-center justify-end gap-0.5">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => handleEquipmentHistory(eq.id)}
                                title="History"
                              >
                                <ClockCounterClockwise className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => handleEquipmentRecover(eq.id)}
                                title="Recover"
                              >
                                <ArrowCounterClockwise className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => handleEquipmentTransfer(eq.id)}
                                title="Transfer"
                              >
                                <ArrowsLeftRight className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                    {/* Assign Equipment Row */}
                    <TableRow className="hidden">
                      <TableCell colSpan={7} className="text-center py-4">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            if (selectedEmployeeDetail) {
                              setAssignEquipmentDialogOpen(true)
                            }
                          }}
                          className="w-full"
                        >
                          <Plus className="h-4 w-4 mr-2" />
                          Assign Equipment
                        </Button>
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
              </>
            )}
            {selectedEmployeeDetail.accessoryAssignments.length > 0 ? (
              <div className="mt-3 overflow-x-auto rounded-lg border border-border/80">
                <Table className="table-fixed min-w-[52rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[25%]">Accessory</TableHead>
                      <TableHead className="w-[13%]">Category</TableHead>
                      <TableHead className="w-[16%]">Office</TableHead>
                      <TableHead className="w-[10%]">Status</TableHead>
                      <TableHead className="w-[18%]">Assigned By</TableHead>
                      <TableHead className="w-[10%]">QR</TableHead>
                       <TableHead className="w-[7rem] min-w-[7rem] max-w-[7rem] whitespace-nowrap pl-1 pr-4 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedEmployeeDetail.accessoryAssignments.map((assignment) => (
                      <TableRow key={assignment.id}>
                        <TableCell className="max-w-0 font-medium">
                          <EquipmentIdentityTooltip name={assignment.accessory.name} identifiers={{ assetTag: assignment.accessory.assetTag, serialNumber: assignment.accessory.serialNumber }} />
                        </TableCell>
                        <TableCell className="max-w-0 truncate">{assignment.accessory.accessoryCategory?.name || 'Accessory'}</TableCell>
                        <TableCell className="max-w-0 truncate">{assignment.accessory.office.name}</TableCell>
                        <TableCell><DetailPill variant={getStatusPillVariant(assignment.accessory.status)}>{formatStatus(assignment.accessory.status)}</DetailPill></TableCell>
                        <TableCell className="max-w-0 text-xs">
                          {assignment.assignedByUser ? (
                            <a
                              href={`/profile?username=${encodeURIComponent(assignment.assignedByUser.username)}`}
                              className="block truncate font-medium hover:text-primary hover:underline"
                            >
                              {assignment.assignedByUser.name || assignment.assignedByUser.username}{assignment.assignedByUser.deletedAt ? ' (Deleted)' : ''}
                            </a>
                          ) : assignment.assignedBy || '-'}
                        </TableCell>
                        <TableCell className="text-xs">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2"
                            disabled={!assignment.accessory.qrGeneratedAt}
                            onClick={() => {
                              const path = `/inventory/accessories?accessoryId=${encodeURIComponent(assignment.accessory.id)}&panel=history`
                              setEquipmentQrViewer({
                                value: `${window.location.origin}${path}`,
                                filename: `accessory-qr-${assignment.accessory.assetTag || assignment.accessory.id}`,
                              })
                            }}
                          >
                            {assignment.accessory.qrGeneratedAt ? <span className="mr-1.5 h-2.5 w-2.5 rounded-full bg-purple-500" /> : null}
                            View
                          </Button>
                        </TableCell>
                         <TableCell className="w-[7rem] min-w-[7rem] max-w-[7rem] whitespace-nowrap pl-1 pr-4 text-right">
                          <div className="inline-flex items-center justify-end gap-0.5">
                            <Button variant="ghost" size="icon" className="h-7 w-7" title="History" onClick={() => void handleAccessoryAction(assignment, 'history')}>
                              <ClockCounterClockwise className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7" title="Recover" onClick={() => void handleAccessoryAction(assignment, 'recover')}>
                              <ArrowCounterClockwise className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7" title="Transfer" onClick={() => void handleAccessoryAction(assignment, 'transfer')}>
                              <ArrowsLeftRight className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
            {/* Show assign button even when no equipment is assigned */}
            {selectedEmployeeDetail.equipmentAssignments.length === 0 && (
              <div className="hidden">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (selectedEmployeeDetail) {
                      setAssignEquipmentDialogOpen(true)
                    }
                  }}
                  className="w-full"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Assign Equipment
                </Button>
              </div>
            )}
            </div>

            <div aria-hidden="true" className="my-2 h-px w-full bg-border/60" />

            {/* Assigned Licenses Section */}
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Key className="h-4 w-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold uppercase tracking-[0.04em]">Assigned Licenses</h3>
                <span className="text-border">|</span><Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setAssignLicenseDialogOpen(true)}><Plus className="h-3.5 w-3.5" />Assign License</Button>
              </div>
            {selectedEmployeeDetail.licenseAssignments.length === 0 ? (
              <p className="text-muted-foreground">No licenses assigned</p>
            ) : (
              <>
              <div className="space-y-2 lg:hidden">
                {selectedEmployeeDetail.licenseAssignments.map((assignment) => {
                  const license = assignment.license
                  const expirationDate = license.expirationDate
                    ? format(new Date(license.expirationDate), 'MMM dd, yyyy')
                    : null
                  const expirationTime = license.expirationDate ? new Date(license.expirationDate).getTime() : null
                  const isExpired = currentTime !== null && expirationTime !== null
                    ? expirationTime < currentTime
                    : false
                  const isExpiringSoon = currentTime !== null && expirationTime !== null
                    ? expirationTime >= currentTime && expirationTime <= currentTime + 30 * 24 * 60 * 60 * 1000
                    : false

                  return (
                    <div key={assignment.id} className="rounded-lg border border-border/80 bg-card p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <EmployeeLicenseIcon license={license} className="h-9 w-9" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{license.name}</div>
                            <div className="mt-0.5 text-xs text-muted-foreground">{license.category.name}</div>
                          </div>
                        </div>
                        <DetailPill variant={getLicenseStatusPillVariant(license.status, isExpired, isExpiringSoon)}>
                          {formatLicenseStatus(license.status, isExpired, isExpiringSoon)}
                        </DetailPill>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        {licenseInventorySettings.mode === 'DIGITAL' ? <>
                        <div>
                          <div className="text-muted-foreground">Key</div>
                          <LicenseKeyViewButton value={license.licenseKey} emptyLabel="-" />
                        </div>
                        <div>
                          <div className="text-muted-foreground">Expires</div>
                          <div className="font-medium">{expirationDate || '-'}</div>
                        </div>
                        </> : null}
                        <div><div className="text-muted-foreground">Assigned</div><div className="font-medium">{format(new Date(assignment.assignedAt), 'MMM dd, yyyy')}</div></div>
                        <div>
                          <div className="text-muted-foreground">Assigned by</div>
                          {assignment.assignedBy ? (
                            <a href={`/profile?username=${encodeURIComponent(assignment.assignedBy.username)}`} className="font-medium hover:text-primary hover:underline">
                              {assignment.assignedBy.name || assignment.assignedBy.username}{assignment.assignedBy.deletedAt ? ' (Deleted)' : ''}
                            </a>
                          ) : <div className="font-medium">System</div>}
                        </div>
                      </div>
                      <div className="mt-3 flex justify-end">
                        <Button variant="outline" size="sm" onClick={() => handleLicenseRecover(assignment.license.id)}>
                          <ArrowCounterClockwise className="mr-2 h-4 w-4" />
                          Unassign
                        </Button>
                      </div>
                    </div>
                  )
                })}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (selectedEmployeeDetail) {
                      setAssignLicenseDialogOpen(true)
                    }
                  }}
                  className="hidden"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Assign License
                </Button>
              </div>
              <div className="hidden lg:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Category</TableHead>
                      <TableHead className="text-xs">License Name</TableHead>
                      {licenseInventorySettings.mode === 'DIGITAL' ? <>
                      <TableHead className="text-xs">License Key</TableHead>
                      <TableHead className="text-xs">Status</TableHead>
                      <TableHead className="text-xs">Expiration Date</TableHead>
                      </> : null}
                      <TableHead className="text-xs">Assigned Date</TableHead>
                      <TableHead className="text-xs">Assigned By</TableHead>
                      <TableHead className="text-xs">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedEmployeeDetail.licenseAssignments.map((assignment) => {
                      const license = assignment.license
                      const expirationDate = license.expirationDate
                        ? format(new Date(license.expirationDate), 'MMM dd, yyyy')
                        : null
                      const expirationTime = license.expirationDate ? new Date(license.expirationDate).getTime() : null
                      const isExpired = currentTime !== null && expirationTime !== null
                        ? expirationTime < currentTime
                        : false
                      const isExpiringSoon = currentTime !== null && expirationTime !== null
                        ? expirationTime >= currentTime && expirationTime <= currentTime + 30 * 24 * 60 * 60 * 1000
                        : false

                      return (
                        <TableRow key={assignment.id}>
                          <TableCell className="text-xs text-muted-foreground">
                            <div className="flex min-w-0 items-center gap-2">
                              <EmployeeLicenseIcon license={license} className="h-7 w-7" />
                              <span className="truncate">{license.category.name}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            <div className="truncate">{license.name}</div>
                          </TableCell>
                          {licenseInventorySettings.mode === 'DIGITAL' ? <><TableCell className="text-xs">
                            <LicenseKeyViewButton value={license.licenseKey} emptyLabel="-" />
                          </TableCell>
                          <TableCell className="text-xs">
                            <DetailPill variant={getLicenseStatusPillVariant(license.status, isExpired, isExpiringSoon)}>
                              {formatLicenseStatus(license.status, isExpired, isExpiringSoon)}
                            </DetailPill>
                          </TableCell>
                          <TableCell className="text-xs">
                            {expirationDate || '-'}
                          </TableCell></> : null}
                          <TableCell className="text-xs">
                            {format(new Date(assignment.assignedAt), 'MMM dd, yyyy')}
                          </TableCell>
                          <TableCell className="max-w-0 text-xs">
                            {assignment.assignedBy ? (
                              <a
                                href={`/profile?username=${encodeURIComponent(assignment.assignedBy.username)}`}
                                className="block truncate font-medium hover:text-primary hover:underline"
                              >
                                {assignment.assignedBy.name || assignment.assignedBy.username}{assignment.assignedBy.deletedAt ? ' (Deleted)' : ''}
                              </a>
                            ) : 'System'}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleLicenseRecover(assignment.license.id)}
                                title="Unassign License"
                              >
                                <UserMinus className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                    {/* Assign License Row */}
                    <TableRow className="hidden">
                      <TableCell colSpan={8} className="text-center py-4">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            if (selectedEmployeeDetail) {
                              setAssignLicenseDialogOpen(true)
                            }
                          }}
                          className="w-full"
                        >
                          <Plus className="h-4 w-4 mr-2" />
                          Assign License
                        </Button>
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
              </>
            )}
            {/* Show assign button even when no licenses are assigned */}
            {selectedEmployeeDetail.licenseAssignments.length === 0 && (
              <div className="hidden">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (selectedEmployeeDetail) {
                      setAssignLicenseDialogOpen(true)
                    }
                  }}
                  className="w-full"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Assign License
                </Button>
              </div>
            )}
            </div>

            <Dialog open={notesDialogOpen} onOpenChange={(open) => { setNotesDialogOpen(open); if (!open) handleCancelAddNote() }}>
              <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
                <DialogHeader><DialogTitle>Employee Notes</DialogTitle><DialogDescription>{notes.length} {notes.length === 1 ? 'note' : 'notes'} recorded for {selectedEmployeeDetail.name}.</DialogDescription></DialogHeader>
                <div className="flex justify-end"><Button size="sm" onClick={() => setShowAddNoteForm(true)}><Plus className="h-4 w-4" />Add Note</Button></div>
                {showAddNoteForm ? <div className="space-y-3 rounded-lg border bg-muted/15 p-3"><Label htmlFor="employee-note-dialog">Note</Label><Textarea id="employee-note-dialog" value={newNote} onChange={(event) => setNewNote(event.target.value)} rows={4} placeholder="Add a clear operational note..." /><div className="flex justify-end gap-2"><Button variant="outline" size="sm" onClick={handleCancelAddNote}>Cancel</Button><Button size="sm" onClick={handleAddNote} disabled={!newNote.trim() || addingNote}>Save Note</Button></div></div> : null}
                {notes.length === 0 ? <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">No notes added yet.</div> : <div className="overflow-hidden rounded-lg border"><Table><TableHeader><TableRow><TableHead>Added by</TableHead><TableHead>Date added</TableHead><TableHead>Note</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{notes.map((note) => <TableRow key={note.id}><TableCell className="whitespace-nowrap text-xs"><a href={`/profile?username=${encodeURIComponent(note.user.username)}`} className="hover:text-primary hover:underline">{note.user.name || note.user.username}</a></TableCell><TableCell className="whitespace-nowrap text-xs">{format(new Date(note.createdAt), 'MMM dd, yyyy, h:mm a')}</TableCell><TableCell className="text-xs">{editingNoteId === note.id ? <Textarea value={editingNoteText} onChange={(event) => setEditingNoteText(event.target.value)} rows={3} /> : <div className="whitespace-pre-wrap">{note.note}</div>}</TableCell><TableCell><div className="flex justify-end gap-1">{editingNoteId === note.id ? <><Button variant="ghost" size="icon" onClick={handleSaveNote} aria-label="Save note" title="Save note"><Check className="h-4 w-4" /></Button><Button variant="ghost" size="icon" onClick={handleCancelEdit} aria-label="Cancel note editing" title="Cancel editing"><X className="h-4 w-4" /></Button></> : <>{canEditNote(note) ? <Button variant="ghost" size="icon" onClick={() => handleEditNote(note)} aria-label="Edit note" title="Edit note"><PencilSimple className="h-4 w-4" /></Button> : null}<Button variant="ghost" size="icon" className="text-destructive" onClick={() => handleDeleteNote(note.id)} aria-label="Delete note" title="Delete note"><Trash className="h-4 w-4" /></Button></>}</div></TableCell></TableRow>)}</TableBody></Table></div>}
              </DialogContent>
            </Dialog>

            <Dialog open={documentsDialogOpen} onOpenChange={setDocumentsDialogOpen}>
              <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>Manage Documents</DialogTitle><DialogDescription>Upload, review, download, or remove documents attached to {selectedEmployeeDetail.name}.</DialogDescription></DialogHeader><EmployeeDocuments employeeId={selectedEmployeeDetail.id} /></DialogContent>
            </Dialog>

            {/* Separator */}
            <div aria-hidden="true" className="my-2 h-px w-full bg-border/60" />

            <div className="hidden">
            {/* Notes Section */}
            <div>
              <div className="flex items-center gap-2 mb-4">
              <FileText className="h-5 w-5 text-muted-foreground" />
              <h3 className="text-lg font-semibold">Notes</h3>
              {notes.length > 0 && (
                <span className="ml-auto text-xs text-muted-foreground">
                  {notes.length} {notes.length === 1 ? 'note' : 'notes'}
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowAddNoteForm(true)}
                className="ml-auto h-8 px-2"
              >
                <Plus className="h-3 w-3 mr-1.5" />
                <span className="text-xs">Add Note</span>
              </Button>
              </div>

              {showAddNoteForm && (
                <div className="mb-4 flex w-full max-w-xl flex-col gap-2 rounded-md border border-border/70 bg-muted/15 p-3">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="employee-note">Notes</Label>
                    <p className="text-sm text-muted-foreground">Add any additional notes here</p>
                  </div>
                  <Textarea
                    id="employee-note"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="Type here..."
                    rows={3}
                    className="bg-background"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleCancelAddNote}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      onClick={handleAddNote}
                      disabled={!newNote.trim() || addingNote}
                    >
                      Save Note
                    </Button>
                  </div>
                </div>
              )}

              {notes.length === 0 ? (
                !showAddNoteForm ? <p className="text-muted-foreground text-xs">No notes yet</p> : null
              ) : (
                <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Added By</TableHead>
                      <TableHead className="text-xs">Date Added</TableHead>
                      <TableHead className="text-xs">Note</TableHead>
                      <TableHead className="text-xs">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {notes.map((note) => (
                      <TableRow key={note.id} className="hover:bg-muted/50">
                        <TableCell className="text-xs">
                          <a
                            href={`/profile?username=${encodeURIComponent(note.user.username)}`}
                            className="hover:underline hover:text-primary"
                          >
                            {note.user.name || note.user.username}
                          </a>
                        </TableCell>
                        <TableCell className="text-xs">
                          {format(new Date(note.createdAt), 'MMM dd, yyyy, h:mm a')}
                        </TableCell>
                        <TableCell className="text-xs">
                          {editingNoteId === note.id ? (
                            <Textarea
                              value={editingNoteText}
                              onChange={(e) => setEditingNoteText(e.target.value)}
                              className="text-xs min-h-[60px]"
                              rows={3}
                            />
                          ) : (
                            <div className="whitespace-pre-wrap">{note.note}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {editingNoteId === note.id ? (
                            <div className="flex items-center gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2"
                                onClick={handleSaveNote}
                                title="Save"
                              >
                                <Check className="h-3 w-3" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2"
                                onClick={handleCancelEdit}
                                title="Cancel"
                              >
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              {canEditNote(note) && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 px-2"
                                  onClick={() => handleEditNote(note)}
                                  title="Edit"
                                >
                                <PencilSimple className="h-3 w-3" />
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-destructive hover:text-destructive"
                                onClick={() => handleDeleteNote(note.id)}
                                title="Delete"
                              >
                                <Trash className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                </div>
              )}
            </div>
            
            {/* Documents Section */}
            <div className="min-w-0 border-t border-border pt-4 xl:border-l xl:border-t-0 xl:pl-4 xl:pt-0">
              <EmployeeDocuments
                employeeId={selectedEmployeeDetail?.id || null}
                onUploadComplete={() => {
                  // Optionally refresh data
                }}
              />
            </div>
            </div>

            {/* Separator */}
            <div aria-hidden="true" className="my-2 h-px w-full bg-border/60" />

            {/* History Section */}
            {combinedHistory.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <ClockCounterClockwise className="h-5 w-5 text-muted-foreground" />
                  <h3 className="text-lg font-semibold">History</h3>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {combinedHistory.length} entries
                  </span>
                </div>

                <div className="space-y-2 lg:hidden">
                  {pagedEmployeeHistory.map((entry) => {
                    const date =
                      entry.type === 'assignment'
                        ? (entry.data as AssignmentHistory).assignedDate
                        : entry.type === 'transfer-out' || entry.type === 'transfer-in'
                          ? (entry.data as EmployeeDetail['transferHistoryFrom'][0]).transferDate
                          : entry.type === 'license'
                            ? (entry.data as LicenseHistory).date
                          : entry.type === 'accessory-assigned'
                            ? (entry.data as EmployeeDetail['accessoryAssignments'][number]).assignedAt
                          : entry.type === 'accessory-returned'
                            ? (entry.data as EmployeeDetail['accessoryAssignments'][number]).returnedAt!
                          : entry.type === 'onboarding' || entry.type === 'offboarding'
                            ? (entry.data as { date: string }).date
                            : (entry.data as Recovery).recoveryDate
                    const label =
                      entry.type === 'assignment'
                        ? 'Assigned'
                        : entry.type === 'transfer-out'
                          ? 'Transfer out'
                          : entry.type === 'transfer-in'
                            ? 'Transfer in'
                            : entry.type === 'license'
                              ? (entry.data as LicenseHistory).type
                            : entry.type === 'accessory-assigned'
                              ? 'Accessory assigned'
                            : entry.type === 'accessory-returned'
                              ? 'Accessory recovered'
                            : entry.type === 'onboarding'
                              ? 'Onboarding'
                              : entry.type === 'offboarding'
                                ? 'Offboarding'
                                : 'Recovery'
                    const equipmentName =
                      entry.type === 'assignment'
                        ? (entry.data as AssignmentHistory).equipment.equipmentType.name
                        : entry.type === 'transfer-out' || entry.type === 'transfer-in'
                          ? (entry.data as EmployeeDetail['transferHistoryFrom'][0]).equipment.equipmentType.name
                          : entry.type === 'license'
                            ? (entry.data as LicenseHistory).license.name
                          : entry.type === 'accessory-assigned' || entry.type === 'accessory-returned'
                            ? (entry.data as EmployeeDetail['accessoryAssignments'][number]).accessory.name
                          : entry.type === 'recovery' && (entry.data as Recovery).equipment
                            ? (entry.data as Recovery).equipment?.equipmentType.name
                            : null

                    return (
                      <div key={entry.id} className="rounded-lg border border-border/80 bg-card p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-medium">{label}</div>
                            <div className="mt-0.5 truncate text-xs text-muted-foreground">
                              {equipmentName || 'Employee record'}
                            </div>
                          </div>
                          <div className="shrink-0 text-right text-xs text-muted-foreground">
                            {format(new Date(date), 'MMM dd, yyyy')}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="hidden lg:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Date</TableHead>
                        <TableHead className="text-xs">Type</TableHead>
                        <TableHead className="text-xs">Asset</TableHead>
                        <TableHead className="text-xs">From/To</TableHead>
                        <TableHead className="text-xs">Engineer</TableHead>
                        <TableHead className="text-xs">Ticket</TableHead>
                        <TableHead className="text-xs">Notes</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pagedEmployeeHistory.map((entry) => {
                        if (entry.type === 'assignment') {
                          const assignment = entry.data as AssignmentHistory
                          return (
                            <TableRow key={entry.id}>
                              <TableCell className="text-xs">
                                {format(new Date(assignment.assignedDate), 'MMM dd, yyyy, h:mm a')}
                              </TableCell>
                              <TableCell className="text-xs">
                                <DetailPill variant="info">
                                  Assigned
                                </DetailPill>
                              </TableCell>
                              <TableCell className="text-xs">
                                <EquipmentIdentityTooltip
                                  name={assignment.equipment.equipmentType.name}
                                  identifiers={assignment.equipment}
                                />
                              </TableCell>
                              <TableCell className="text-xs">{assignment.equipment.office.name}</TableCell>
                              <TableCell className="text-xs">{assignment.assignedBy?.name || assignment.assignedBy?.username || '-'}</TableCell>
                              <TableCell className="text-xs">
                                {assignment.purchaseTicket ? (
                                  jiraEnabled && jiraBaseUrl ? (
                                    <a
                                      href={createJiraLink(assignment.purchaseTicket, jiraBaseUrl) || '#'}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:underline flex items-center gap-1"
                                    >
                                      {assignment.purchaseTicket}
                                      <ArrowSquareOut className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    assignment.purchaseTicket
                                  )
                                ) : (
                                  '-'
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{assignment.notes || '-'}</TableCell>
                            </TableRow>
                          )
                        } else if (entry.type === 'transfer-out') {
                          const transfer = entry.data as EmployeeDetail['transferHistoryFrom'][0]
                          return (
                            <TableRow key={entry.id}>
                              <TableCell className="text-xs">
                                {format(new Date(transfer.transferDate), 'MMM dd, yyyy, h:mm a')}
                              </TableCell>
                              <TableCell className="text-xs">
                                <DetailPill variant="warning">
                                  Transfer Out
                                </DetailPill>
                              </TableCell>
                              <TableCell className="text-xs">
                                <EquipmentIdentityTooltip name={transfer.equipment.equipmentType.name} identifiers={transfer.equipment} />
                              </TableCell>
                              <TableCell className="text-xs">
                                <div className="flex items-center gap-1.5">
                                  {transfer.toEmployee ? (
                                    <>
                                      <a
                                        href={`/employees/${transfer.toEmployee.id}`}
                                        className="hover:underline hover:text-primary transition-colors"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {transfer.toEmployee.name}
                                      </a>
                                      {transfer.toEmployee.office.name ? (
                                        <span className="text-muted-foreground">
                                          {' -> '}({transfer.toEmployee.office.name})
                                        </span>
                                      ) : null}
                                    </>
                                  ) : (
                                    '-'
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-xs">{transfer.performedBy || '-'}</TableCell>
                              <TableCell className="text-xs">
                                {transfer.requestTicket ? (
                                  jiraEnabled && jiraBaseUrl ? (
                                    <a
                                      href={createJiraLink(transfer.requestTicket, jiraBaseUrl) || '#'}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:underline flex items-center gap-1"
                                    >
                                      {transfer.requestTicket}
                                      <ArrowSquareOut className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    transfer.requestTicket
                                  )
                                ) : (
                                  '-'
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{transfer.notes || '-'}</TableCell>
                            </TableRow>
                          )
                        } else if (entry.type === 'transfer-in') {
                          const transfer = entry.data as EmployeeDetail['transferHistoryTo'][0]
                          return (
                            <TableRow key={entry.id}>
                              <TableCell className="text-xs">
                                {format(new Date(transfer.transferDate), 'MMM dd, yyyy, h:mm a')}
                              </TableCell>
                              <TableCell className="text-xs">
                                <DetailPill variant="success">
                                  Transfer In
                                </DetailPill>
                              </TableCell>
                              <TableCell className="text-xs">
                                <EquipmentIdentityTooltip name={transfer.equipment.equipmentType.name} identifiers={transfer.equipment} />
                              </TableCell>
                              <TableCell className="text-xs">
                                <div className="flex items-center gap-1.5">
                                  {transfer.fromEmployee ? (
                                    <>
                                      <a
                                        href={`/employees/${transfer.fromEmployee.id}`}
                                        className="hover:underline hover:text-primary transition-colors"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {transfer.fromEmployee.name}
                                      </a>
                                      {transfer.fromEmployee.office.name ? (
                                        <span className="text-muted-foreground">
                                          {' -> '}({transfer.fromEmployee.office.name})
                                        </span>
                                      ) : null}
                                    </>
                                  ) : (
                                    '-'
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-xs">{transfer.performedBy || '-'}</TableCell>
                              <TableCell className="text-xs">
                                {transfer.requestTicket ? (
                                  jiraEnabled && jiraBaseUrl ? (
                                    <a
                                      href={createJiraLink(transfer.requestTicket, jiraBaseUrl) || '#'}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:underline flex items-center gap-1"
                                    >
                                      {transfer.requestTicket}
                                      <ArrowSquareOut className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    transfer.requestTicket
                                  )
                                ) : (
                                  '-'
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{transfer.notes || '-'}</TableCell>
                            </TableRow>
                          )
                        } else if (entry.type === 'license') {
                          const licenseEntry = entry.data as LicenseHistory
                          const pillVariant: DetailPillVariant =
                            licenseEntry.type === 'Assigned'
                              ? 'success'
                              : licenseEntry.type === 'Transfered'
                                ? 'warning'
                                : 'neutral'
                          return (
                            <TableRow key={entry.id}>
                              <TableCell className="text-xs">
                                {format(new Date(licenseEntry.date), 'MMM dd, yyyy, h:mm a')}
                              </TableCell>
                              <TableCell className="text-xs">
                                <DetailPill variant={pillVariant}>
                                  {licenseEntry.type}
                                </DetailPill>
                              </TableCell>
                              <TableCell className="text-xs">
                                <LicenseIdentityTooltip name={licenseEntry.license.name} licenseKey={licenseEntry.license.licenseKey} />
                                {licenseEntry.license.category ? <span className="ml-1 text-muted-foreground">({licenseEntry.license.category})</span> : null}
                              </TableCell>
                              <TableCell className="text-xs">{licenseEntry.fromTo}</TableCell>
                              <TableCell className="text-xs">{licenseEntry.performedBy || '-'}</TableCell>
                              <TableCell className="text-xs">
                                {licenseEntry.ticket ? (
                                  jiraEnabled && jiraBaseUrl ? (
                                    <a
                                      href={createJiraLink(licenseEntry.ticket, jiraBaseUrl) || '#'}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:underline flex items-center gap-1"
                                    >
                                      {licenseEntry.ticket}
                                      <ArrowSquareOut className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    licenseEntry.ticket
                                  )
                                ) : (
                                  '-'
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{licenseEntry.notes || '-'}</TableCell>
                            </TableRow>
                          )
                        } else if (entry.type === 'accessory-assigned' || entry.type === 'accessory-returned') {
                          const accessoryEntry = entry.data as EmployeeDetail['accessoryAssignments'][number]
                          const returned = entry.type === 'accessory-returned'
                          return (
                            <TableRow key={entry.id}>
                              <TableCell className="text-xs">
                                {format(new Date(returned ? accessoryEntry.returnedAt! : accessoryEntry.assignedAt), 'MMM dd, yyyy, h:mm a')}
                              </TableCell>
                              <TableCell className="text-xs">
                                <DetailPill variant={returned ? 'neutral' : 'success'}>{returned ? 'Recovered' : 'Assigned'}</DetailPill>
                              </TableCell>
                              <TableCell className="text-xs">
                                <EquipmentIdentityTooltip
                                  name={accessoryEntry.accessory.name}
                                  identifiers={{ assetTag: accessoryEntry.accessory.assetTag, serialNumber: accessoryEntry.accessory.serialNumber }}
                                />
                              </TableCell>
                              <TableCell className="text-xs">{returned ? `To stock: ${accessoryEntry.accessory.office.name}` : `From stock: ${accessoryEntry.accessory.office.name}`}</TableCell>
                              <TableCell className="text-xs">{returned ? accessoryEntry.returnedBy || '-' : accessoryEntry.assignedBy || '-'}</TableCell>
                              <TableCell className="text-xs">
                                {accessoryEntry.requestTicket ? (
                                  jiraEnabled && jiraBaseUrl ? (
                                    <a
                                      href={createJiraLink(accessoryEntry.requestTicket, jiraBaseUrl) || '#'}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="flex items-center gap-1 text-primary hover:underline"
                                    >
                                      {accessoryEntry.requestTicket}
                                      <ArrowSquareOut className="h-3 w-3" />
                                    </a>
                                  ) : accessoryEntry.requestTicket
                                ) : '-'}
                              </TableCell>
                              <TableCell className="text-xs">{accessoryEntry.notes || '-'}</TableCell>
                            </TableRow>
                          )
                        } else if (entry.type === 'onboarding') {
                          const onboarding = entry.data as { date: string; office: { name: string }; ticket: string | null; notes: string | null; performedBy: string | null }
                          return (
                            <TableRow key={entry.id}>
                              <TableCell className="text-xs">
                                {format(new Date(onboarding.date), 'MMM dd, yyyy, h:mm a')}
                              </TableCell>
                              <TableCell className="text-xs">
                                <DetailPill variant="success">
                                  Onboarding
                                </DetailPill>
                              </TableCell>
                              <TableCell className="text-xs">-</TableCell>
                              <TableCell className="text-xs">{onboarding.office.name}</TableCell>
                              <TableCell className="text-xs">{onboarding.performedBy || '-'}</TableCell>
                              <TableCell className="text-xs">
                                {onboarding.ticket ? (
                                  jiraEnabled && jiraBaseUrl ? (
                                    <a
                                      href={createJiraLink(onboarding.ticket, jiraBaseUrl) || '#'}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:underline flex items-center gap-1"
                                    >
                                      {onboarding.ticket}
                                      <ArrowSquareOut className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    onboarding.ticket
                                  )
                                ) : (
                                  '-'
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{onboarding.notes || '-'}</TableCell>
                            </TableRow>
                          )
                        } else if (entry.type === 'offboarding') {
                          const offboarding = entry.data as { date: string; office: { name: string }; ticket: string | null; notes: string | null; performedBy: string | null }
                          return (
                            <TableRow key={entry.id}>
                              <TableCell className="text-xs">
                                {format(new Date(offboarding.date), 'MMM dd, yyyy, h:mm a')}
                              </TableCell>
                              <TableCell className="text-xs">
                                <DetailPill variant="danger">
                                  Offboarding
                                </DetailPill>
                              </TableCell>
                              <TableCell className="text-xs">-</TableCell>
                              <TableCell className="text-xs">{offboarding.office.name}</TableCell>
                              <TableCell className="text-xs">{offboarding.performedBy || '-'}</TableCell>
                              <TableCell className="text-xs">
                                {offboarding.ticket ? (
                                  jiraEnabled && jiraBaseUrl ? (
                                    <a
                                      href={createJiraLink(offboarding.ticket, jiraBaseUrl) || '#'}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:underline flex items-center gap-1"
                                    >
                                      {offboarding.ticket}
                                      <ArrowSquareOut className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    offboarding.ticket
                                  )
                                ) : (
                                  '-'
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{offboarding.notes || '-'}</TableCell>
                            </TableRow>
                          )
                        } else {
                          const recovery = entry.data as Recovery
                          return (
                            <TableRow key={entry.id}>
                              <TableCell className="text-xs">
                                {format(new Date(recovery.recoveryDate), 'MMM dd, yyyy, h:mm a')}
                              </TableCell>
                              <TableCell className="text-xs">
                                <DetailPill variant="neutral">
                                  Recovery
                                </DetailPill>
                              </TableCell>
                              <TableCell className="text-xs">
                                {recovery.equipment ? (
                                  <EquipmentIdentityTooltip name={recovery.equipment.equipmentType.name} identifiers={recovery.equipment} />
                                ) : '-'}
                              </TableCell>
                              <TableCell className="text-xs">
                                <div className="flex items-center gap-1.5">
                                  {recovery.recoveryType === 'office' ? (
                                    `To Office: ${recovery.toOffice?.name || '-'}`
                                  ) : recovery.toEmployee ? (
                                    <>
                                      To Employee:{' '}
                                      <a
                                        href={`/employees/${recovery.toEmployee.id}`}
                                        className="hover:underline hover:text-primary transition-colors"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {recovery.toEmployee.name}
                                      </a>
                                      {` (${recovery.toEmployee.office.name})`}
                                    </>
                                  ) : (
                                    '-'
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-xs">{recovery.recoveredBy || '-'}</TableCell>
                              <TableCell className="text-xs">
                                {recovery.offboardingTicket ? (
                                  jiraEnabled && jiraBaseUrl ? (
                                    <a
                                      href={createJiraLink(recovery.offboardingTicket, jiraBaseUrl) || '#'}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-primary hover:underline flex items-center gap-1"
                                    >
                                      {recovery.offboardingTicket}
                                      <ArrowSquareOut className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    recovery.offboardingTicket
                                  )
                                ) : (
                                  '-'
                                )}
                              </TableCell>
                              <TableCell className="text-xs">{recovery.notes || '-'}</TableCell>
                            </TableRow>
                          )
                        }
                      })}
                    </TableBody>
                  </Table>
                </div>
                {employeeHistoryPageCount > 1 && (
                  <SharedPagination
                    page={employeeHistoryEffectivePage}
                    pageCount={employeeHistoryPageCount}
                    pageSize={EMPLOYEE_HISTORY_PAGE_SIZE}
                    totalItems={combinedHistory.length}
                    itemLabel="history entries"
                    onPageChange={setEmployeeHistoryPage}
                    className="mt-3"
                  />
                )}
              </div>
            )}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-border/80 bg-card p-6 text-sm text-muted-foreground">
            Employee details are unavailable.
          </div>
        )}
      </DetailSidePanel>

      {/* Edit Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit Employee</DialogTitle>
            <DialogDescription>Update employee information</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-name">Name</Label>
                <Input
                  id="edit-name"
                  value={editFormData.name}
                  onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-jobTitle">Job Title</Label>
                <Input
                  id="edit-jobTitle"
                  value={editFormData.jobTitle}
                  onChange={(e) => setEditFormData({ ...editFormData, jobTitle: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-department">Department</Label>
                <Input
                  id="edit-department"
                  value={editFormData.department}
                  onChange={(event) => setEditFormData({ ...editFormData, department: event.target.value })}
                  placeholder="e.g., Information Technology"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-officeId">Office</Label>
                <Select
                  id="edit-officeId"
                  value={editFormData.officeId}
                  onChange={(e) => setEditFormData({ ...editFormData, officeId: e.target.value })}
                >
                  <option value="">Select office</option>
                  {offices.map((office) => (
                    <option key={office.id} value={office.id}>
                      {office.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-entity">Entity</Label>
                <Input
                  id="edit-entity"
                  value={editFormData.entity}
                  onChange={(e) => setEditFormData({ ...editFormData, entity: e.target.value })}
                  placeholder="e.g., Example Company"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-startDate">Start Date</Label>
                <Input
                  id="edit-startDate"
                  type="date"
                  value={editFormData.startDate}
                  onChange={(e) => setEditFormData({ ...editFormData, startDate: e.target.value })}
                />
              </div>
              {selectedEmployeeDetail?.endDate && <div className="space-y-2">
                <Label htmlFor="edit-endDate">End Date</Label>
                <Input
                  id="edit-endDate"
                  type="date"
                  value={editFormData.endDate}
                  onChange={(e) => setEditFormData({ ...editFormData, endDate: e.target.value })}
                />
              </div>}
              <div className="space-y-2">
                <Label htmlFor="edit-requestTicket">Request Ticket</Label>
                <Input
                  id="edit-requestTicket"
                  value={editFormData.requestTicket}
                  onChange={(e) =>
                    setEditFormData({ ...editFormData, requestTicket: formatTicketInputWithFormat(e.target.value, 'REQ-XXXX') })
                  }
                />
              </div>
              {selectedEmployeeDetail?.endDate && <div className="space-y-2">
                <Label htmlFor="edit-offboardingTicket">Offboarding Ticket</Label>
                <Input
                  id="edit-offboardingTicket"
                  value={editFormData.offboardingTicket}
                  onChange={(e) =>
                    setEditFormData({ ...editFormData, offboardingTicket: formatTicketInputWithFormat(e.target.value, 'REQ-XXXX') })
                  }
                />
              </div>}
              <div className="space-y-2">
                <Label htmlFor="edit-remoteWork">Remote Work</Label>
                <Select
                  id="edit-remoteWork"
                  value={editFormData.remoteWork}
                  onChange={(e) => setEditFormData({ ...editFormData, remoteWork: e.target.value })}
                >
                  <option value="">Select option</option>
                  <option value="Yes">Yes</option>
                  <option value="No">No</option>
                  <option value="Hybrid">Hybrid</option>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-lineManager">Line Manager</Label>
                <Input
                  id="edit-lineManager"
                  value={editFormData.lineManager}
                  onChange={(event) => setEditFormData({ ...editFormData, lineManager: event.target.value })}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleEditSubmit}>Save Changes</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Employee</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this employee? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDeleteSubmit}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Deactivate Dialog - Streamlined Offboarding */}
      <Dialog open={deactivateDialogOpen} onOpenChange={setDeactivateDialogOpen}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Complete Offboarding</DialogTitle>
            <DialogDescription>
              Set end date and handle equipment disposition for {selectedEmployeeDetail?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-6">
            {/* Left Panel - Employee Info (Read-only) */}
            <div className="space-y-4 border-r pr-6">
              <h3 className="text-sm font-semibold">Employee Information</h3>
              {selectedEmployeeDetail && (
                <div className="space-y-3 text-sm">
                  <div>
                    <div className="text-muted-foreground">Name</div>
                    <div className="font-medium">{selectedEmployeeDetail.name}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Job Title</div>
                    <div className="font-medium">{selectedEmployeeDetail.jobTitle}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Office</div>
                    <div className="font-medium">{selectedEmployeeDetail.office.name}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Start Date</div>
                    <div className="font-medium">
                      {format(new Date(selectedEmployeeDetail.startDate), 'MMM dd, yyyy')}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Equipment Count</div>
                    <div className="font-medium">
                      {selectedEmployeeDetail.equipmentAssignments.length} item{selectedEmployeeDetail.equipmentAssignments.length !== 1 ? 's' : ''}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Panel - Equipment Disposition */}
            <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="deactivate-endDate">End Date *</Label>
              <Input
                id="deactivate-endDate"
                type="date"
                value={deactivateFormData.endDate}
                onChange={(e) =>
                  setDeactivateFormData({ ...deactivateFormData, endDate: e.target.value })
                }
              />
            </div>

            {selectedEmployeeDetail && selectedEmployeeDetail.equipmentAssignments.length > 0 && (
              <div className="space-y-2">
                <Label>Select Equipment to Recover</Label>
                <div className="border rounded-lg p-3 max-h-40 overflow-y-auto space-y-2">
                  {selectedEmployeeDetail.equipmentAssignments.map((assignment) => (
                    <label
                      key={assignment.id}
                      className="flex items-center gap-2 cursor-pointer hover:bg-accent p-2 rounded"
                    >
                      <input
                        type="checkbox"
                        checked={selectedDeactivateEquipmentIds.has(assignment.equipment.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setDeactivateFormData({
                              ...deactivateFormData,
                              equipmentIds: [
                                ...deactivateFormData.equipmentIds,
                                assignment.equipment.id,
                              ],
                            })
                          } else {
                            setDeactivateFormData({
                              ...deactivateFormData,
                              equipmentIds: deactivateFormData.equipmentIds.filter(
                                (id) => id !== assignment.equipment.id
                              ),
                            })
                          }
                        }}
                      />
                      <span className="text-sm">
                        {assignment.equipment.equipmentType.name}
                        {assignment.equipment.serialNumber &&
                          ` (${assignment.equipment.serialNumber})`}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label>Recovery Type</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={deactivateFormData.recoveryType === 'office' ? 'default' : 'outline'}
                  onClick={() =>
                    setDeactivateFormData({ ...deactivateFormData, recoveryType: 'office' })
                  }
                >
                  To Office
                </Button>
                <Button
                  type="button"
                  variant={deactivateFormData.recoveryType === 'employee' ? 'default' : 'outline'}
                  onClick={() =>
                    setDeactivateFormData({ ...deactivateFormData, recoveryType: 'employee' })
                  }
                >
                  To Employee
                </Button>
              </div>
            </div>

            {deactivateFormData.recoveryType === 'office' && (
              <div className="space-y-2">
                <Label htmlFor="deactivate-officeId">Select Office *</Label>
                <Select
                  id="deactivate-officeId"
                  value={deactivateFormData.officeId}
                  onChange={(e) =>
                    setDeactivateFormData({ ...deactivateFormData, officeId: e.target.value })
                  }
                >
                  <option value="">Select office</option>
                  {offices.map((office) => (
                    <option key={office.id} value={office.id}>
                      {office.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            {deactivateFormData.recoveryType === 'employee' && (
              <div className="space-y-2">
                <Label htmlFor="deactivate-toEmployeeId">Select Employee *</Label>
                <Select
                  id="deactivate-toEmployeeId"
                  value={deactivateFormData.toEmployeeId}
                  onChange={(e) =>
                    setDeactivateFormData({
                      ...deactivateFormData,
                      toEmployeeId: e.target.value,
                    })
                  }
                >
                  <option value="">Select employee</option>
                  {employees.reduce<JSX.Element[]>((options, employee) => {
                    if (employee.id === selectedEmployeeId || employee.endDate) {
                      return options
                    }

                    options.push(
                      <option key={employee.id} value={employee.id}>
                        {employee.name} ({employee.office.name})
                      </option>
                    )
                    return options
                  }, [])}
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="deactivate-offboardingTicket">Offboarding Ticket *</Label>
              <Input
                id="deactivate-offboardingTicket"
                value={deactivateFormData.offboardingTicket}
                onChange={(e) =>
                  setDeactivateFormData({
                    ...deactivateFormData,
                    offboardingTicket: formatTicketInputWithFormat(e.target.value, 'REQ-XXXX'),
                  })
                }
                placeholder="REQ-1234"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="deactivate-notes">Notes (optional)</Label>
              <Textarea
                id="deactivate-notes"
                value={deactivateFormData.notes}
                onChange={(e) =>
                  setDeactivateFormData({ ...deactivateFormData, notes: e.target.value })
                }
                rows={3}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeactivateDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleDeactivateSubmit}
                disabled={
                  !deactivateFormData.endDate ||
                  (deactivateFormData.equipmentIds.length > 0 &&
                    ((deactivateFormData.recoveryType === 'office' &&
                      !deactivateFormData.officeId) ||
                      (deactivateFormData.recoveryType === 'employee' &&
                        !deactivateFormData.toEmployeeId))) ||
                  !deactivateFormData.offboardingTicket
                }
              >
                Deactivate & Recover
              </Button>
            </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Equipment History Modal */}
      {selectedEquipmentId && (
        <EquipmentHistoryModal
          equipmentId={selectedEquipmentId}
          open={historyModalOpen}
          onOpenChange={setHistoryModalOpen}
        />
      )}

      <DetailSidePanel
        open={selectedAccessoryAction === 'history' && Boolean(selectedAccessory)}
        onOpenChange={(open) => { if (!open) closeAccessoryAction() }}
        title={selectedAccessory ? `${selectedAccessory.name} history` : 'Accessory history'}
        description={selectedAccessory ? `Timeline and status events for ${selectedAccessory.assetTag || selectedAccessory.serialNumber || selectedAccessory.name}` : 'Accessory history'}
        size="standard"
      >
        {accessoryHistoryLoading ? (
          <div className="rounded-lg border border-border/80 bg-muted/30 p-4 text-sm text-muted-foreground">Loading accessory history...</div>
        ) : accessoryHistoryEntries.length > 0 ? (
          <div className="relative ml-3 space-y-3 border-l border-border pl-5">
            {accessoryHistoryEntries.map((entry) => {
              const details = entry.details || {}
              const detail = entry.action === 'TRANSFER'
                ? `Transferred from ${String(details.fromEmployeeName || 'stock')} to ${String(details.toEmployeeName || 'employee')}`
                : entry.action === 'ASSIGN'
                  ? `Assigned to ${String(details.toEmployeeName || details.employeeName || 'employee')}`
                  : entry.action === 'RECOVER'
                    ? `Recovered from ${String(details.employeeName || 'employee')} to stock`
                    : entry.action === 'CREATE'
                      ? 'Added to inventory'
                      : entry.action.replaceAll('_', ' ').toLowerCase()
              return (
                <div key={entry.id} className="relative rounded-lg border border-border/80 bg-card p-4">
                  <span className="absolute -left-[2.15rem] top-4 grid h-7 w-7 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground ring-4 ring-background">
                    {entry.action.charAt(0)}
                  </span>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold">{entry.action.replaceAll('_', ' ')}</div>
                      <div className="mt-1 text-sm text-muted-foreground">{detail}</div>
                      <div className="mt-2 text-xs text-muted-foreground">by {entry.user?.name || entry.user?.username || 'System'}</div>
                    </div>
                    <time className="text-xs text-muted-foreground">{format(new Date(entry.createdAt), 'MMM dd, yyyy, h:mm a')}</time>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-border/80 p-8 text-center text-sm text-muted-foreground">No accessory history yet.</div>
        )}
      </DetailSidePanel>

      <Dialog open={selectedAccessoryAction === 'recover' && Boolean(selectedAccessory)} onOpenChange={(open) => { if (!open) closeAccessoryAction() }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Recover accessory</DialogTitle>
            <DialogDescription>Return {selectedAccessory?.name || 'this accessory'} to office stock.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Textarea value={accessoryActionNotes} onChange={(event) => setAccessoryActionNotes(event.target.value)} placeholder="Optional recovery notes" rows={3} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={closeAccessoryAction}>Cancel</Button>
              <Button onClick={() => void submitAccessoryAction()} disabled={accessoryActionPending}>
                {accessoryActionPending ? 'Recovering...' : 'Recover'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={selectedAccessoryAction === 'transfer' && Boolean(selectedAccessory)} onOpenChange={(open) => { if (!open) closeAccessoryAction() }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Transfer accessory</DialogTitle>
            <DialogDescription>Transfer {selectedAccessory?.name || 'this accessory'} to another active employee.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <SmartEmployeeLookup
              value={accessoryTransferEmployeeId}
              onChange={(employeeId, employee) => {
                setAccessoryTransferEmployeeId(employeeId)
                setAccessoryTransferEmployee(employee)
              }}
              context="employee-accessory-transfer"
              excludeId={selectedEmployeeId || undefined}
              placeholder="Select destination employee"
            />
            {accessoryTransferEmployee ? <div className="rounded-md border border-border/80 bg-muted/20 px-3 py-2 text-sm">Transfer to <span className="font-medium">{accessoryTransferEmployee.label}</span></div> : null}
            <Textarea value={accessoryActionNotes} onChange={(event) => setAccessoryActionNotes(event.target.value)} placeholder="Optional transfer notes" rows={3} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={closeAccessoryAction}>Cancel</Button>
              <Button onClick={() => void submitAccessoryAction()} disabled={accessoryActionPending || !accessoryTransferEmployeeId}>
                {accessoryActionPending ? 'Transferring...' : 'Transfer'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Assign Equipment Dialog */}
      {selectedEmployeeDetail && (
        <AssignEquipmentToEmployeeDialog
          open={assignEquipmentDialogOpen}
          onOpenChange={setAssignEquipmentDialogOpen}
          employeeId={selectedEmployeeDetail.id}
          employeeOfficeId={selectedEmployeeDetail.office.id}
          employeeOfficeName={selectedEmployeeDetail.office.name}
          onSuccess={() => {
            if (selectedEmployeeId) {
              handleEmployeeSelect(selectedEmployeeId)
            }
          }}
        />
      )}

      {/* Assign License Dialog */}
      {selectedEmployeeDetail && (
        <AssignLicenseToEmployeeDialog
          open={assignLicenseDialogOpen}
          onOpenChange={setAssignLicenseDialogOpen}
          employeeId={selectedEmployeeDetail.id}
          assignedLicenseIds={selectedEmployeeDetail.licenseAssignments.map((la) => la.license.id)}
          onSuccess={() => {
            if (selectedEmployeeId) {
              handleEmployeeSelect(selectedEmployeeId)
            }
          }}
        />
      )}

      {/* Transfer License Dialog */}
      <Dialog open={transferLicenseDialogOpen} onOpenChange={setTransferLicenseDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Transfer License</DialogTitle>
            <DialogDescription>Transfer license from {selectedEmployeeDetail?.name} to another employee</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {selectedLicenseForTransfer && selectedEmployeeDetail && (
              <div className="space-y-2">
                <Label>License</Label>
                <div className="p-3 border rounded-lg bg-muted/20">
                  {(() => {
                    const assignment = selectedEmployeeDetail.licenseAssignments.find(
                      la => la.license.id === selectedLicenseForTransfer
                    )
                    return assignment ? (
                      <div>
                        <div className="font-medium">{assignment.license.name}</div>
                        <div className="text-sm text-muted-foreground">
                          Category: {assignment.license.category.name}
                        </div>
                      </div>
                    ) : null
                  })()}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label>To Employee</Label>
                <div className="relative">
                  <MagnifyingGlass className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Search employees..."
                  value={selectedToEmployeeId ? (employees.find(e => e.id === selectedToEmployeeId)?.name || '') : toEmployeeSearch}
                  onChange={(e) => {
                    setToEmployeeSearch(e.target.value)
                    if (selectedToEmployeeId) {
                      setSelectedToEmployeeId('')
                    }
                  }}
                  onFocus={() => {
                    if (toEmployeeSearch && !selectedToEmployeeId) {
                      // Show dropdown if there's a search query
                    }
                  }}
                    className="pl-10"
                  />
                {selectedToEmployeeId && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 transform -translate-y-1/2 h-6 w-6"
                    onClick={() => {
                      setSelectedToEmployeeId('')
                      setToEmployeeSearch('')
                    }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
                {toEmployeeSearch && !selectedToEmployeeId && filteredToEmployees.length > 0 && (
                    <div className="absolute z-10 w-full mt-1 bg-popover border rounded-md shadow-lg max-h-60 overflow-y-auto">
                      {filteredToEmployees.map((employee) => (
                        <button type="button"
                          key={employee.id}
                          onClick={() => {
                            setSelectedToEmployeeId(employee.id)
                          setToEmployeeSearch(employee.name)
                          }}
                          className="w-full text-left p-2 hover:bg-accent rounded"
                        >
                          <div className="font-medium">{employee.name}</div>
                          <div className="text-xs text-muted-foreground">{employee.office.name}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              {selectedToEmployeeId && (
                <div className="flex items-center justify-between p-2 border rounded-lg bg-muted/20">
                  <div>
                    <div className="text-sm font-medium">{employees.find(e => e.id === selectedToEmployeeId)?.name}</div>
                    <div className="text-xs text-muted-foreground">{employees.find(e => e.id === selectedToEmployeeId)?.office.name}</div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={() => {
                      setSelectedToEmployeeId('')
                      setToEmployeeSearch('')
                    }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Notes (Optional)</Label>
              <Textarea
                value={transferNotes}
                onChange={(e) => setTransferNotes(e.target.value)}
                placeholder="Add any notes about this transfer..."
                rows={3}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setTransferLicenseDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleLicenseTransferSubmit} disabled={transferring || !selectedLicenseForTransfer || !selectedEmployeeId || !selectedToEmployeeId}>
                {transferring ? 'Transferring...' : 'Transfer License'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Recover License Dialog */}
      <Dialog open={recoverLicenseDialogOpen} onOpenChange={setRecoverLicenseDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Recover License</DialogTitle>
            <DialogDescription>Recover license from {selectedEmployeeDetail?.name} and return it to stock</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {selectedLicenseForRecover && selectedEmployeeDetail && (
              <div className="space-y-2">
                <Label>License</Label>
                <div className="p-3 border rounded-lg bg-muted/20">
                  {(() => {
                    const assignment = selectedEmployeeDetail.licenseAssignments.find(
                      la => la.license.id === selectedLicenseForRecover
                    )
                    return assignment ? (
                      <div>
                        <div className="font-medium">{assignment.license.name}</div>
                        <div className="text-sm text-muted-foreground">
                          Category: {assignment.license.category.name}
                        </div>
                      </div>
                    ) : null
                  })()}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label>Notes (Optional)</Label>
              <Textarea
                value={recoverNotes}
                onChange={(e) => setRecoverNotes(e.target.value)}
                placeholder="Add any notes about this recovery..."
                rows={3}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRecoverLicenseDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleLicenseRecoverSubmit} disabled={recovering || !selectedLicenseForRecover || !selectedEmployeeId}>
                {recovering ? 'Recovering...' : 'Recover License'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {equipmentQrViewer && <EquipmentQrViewer open onOpenChange={(open) => !open && setEquipmentQrViewer(null)} value={equipmentQrViewer.value} filename={equipmentQrViewer.filename} />}
    </div>
  )
}

function TrackedBell({
  count,
  trackers,
  active,
}: {
  count: number
  trackers: EmployeeTracker[]
  active: boolean
}) {
  const visibleTrackers = trackers.slice(0, 8)
  const remainingCount = Math.max(0, trackers.length - visibleTrackers.length)

  return (
    <span className="group relative inline-flex h-8 w-8 items-center justify-center">
      <Bell
        className={cn('h-5 w-5 transition-colors', active ? 'text-primary' : 'text-muted-foreground')}
        weight={active ? 'fill' : 'regular'}
      />
      {count > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-background bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground shadow-sm">
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
      <span className="pointer-events-none absolute right-0 top-[calc(100%+0.45rem)] z-50 hidden w-56 rounded-md border border-border/80 bg-popover px-3 py-2 text-left text-xs text-popover-foreground shadow-[var(--shadow-lg)] group-hover:block group-focus:block">
        <span className="block font-semibold">Tracked by:</span>
        {visibleTrackers.length > 0 ? (
          <span className="mt-1 block space-y-1">
            {visibleTrackers.map((tracker) => (
              <span key={tracker.id} className="block truncate text-muted-foreground">
                {tracker.name || tracker.username}
              </span>
            ))}
            {remainingCount > 0 ? (
              <span className="block text-muted-foreground">+{remainingCount} more</span>
            ) : null}
          </span>
        ) : (
          <span className="mt-1 block text-muted-foreground">No trackers</span>
        )}
      </span>
    </span>
  )
}

function EmployeeCompanyOverview({
  stats,
}: {
  stats: EmployeeSummary
}) {
  const [open, setOpen] = useState(false)
  const total = Math.max(1, stats.active + stats.former)
  const activeRatio = Math.round((stats.active / total) * 100)
  const offboardedRatio = Math.round((stats.former / total) * 100)

  return (
    <div className="hidden lg:block">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed right-0 top-1/2 z-[9994] flex h-44 -translate-y-1/2 items-center gap-1 rounded-l-md border border-r-0 border-border/80 bg-card/95 px-1.5 text-xs font-semibold text-muted-foreground shadow-[var(--shadow-md)] backdrop-blur transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Open company overview"
        >
          <CaretLeft className="h-4 w-4" />
          <span className="[writing-mode:vertical-rl]">Company overview</span>
        </button>
      ) : null}

      <DetailSidePanel open={open} onOpenChange={setOpen} title="Employees across offices" description="Current people distribution, office concentration, and assignment coverage." size="compact" contentClassName="px-3 py-3 sm:px-4 sm:py-4">
      <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <OverviewMetric label="Active employees" value={stats.active} detail={`${activeRatio}% active`} />
          <OverviewMetric label="Offboarded" value={stats.former} detail={`${offboardedRatio}% former`} />
          <OverviewMetric label="Offices" value={stats.officeCount} detail="with filtered employees" />
          <OverviewMetric label="Assigned assets" value={stats.assignedAssets} detail="equipment, accessories and licenses" />
        </div>

        <section className="rounded-lg border border-border/80 bg-muted/20 p-3">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-sm font-semibold">Work mode</div>
            <div className="text-xs text-muted-foreground">{(stats.workMode.office + stats.workMode.hybrid + stats.workMode.remote).toLocaleString()} employees</div>
          </div>
          <div className="space-y-2 text-xs">
            <OverviewBar label="Office" value={stats.workMode.office} total={total} />
            <OverviewBar label="Hybrid" value={stats.workMode.hybrid} total={total} />
            <OverviewBar label="Remote" value={stats.workMode.remote} total={total} />
          </div>
        </section>

        <section className="rounded-lg border border-border/80 bg-muted/20 p-3">
          <div className="mb-3 text-sm font-semibold">Largest offices</div>
          <div className="space-y-2">
            {stats.largestOffices.map((office) => (
              <div key={office.id} className="rounded-md border border-border/70 bg-background px-3 py-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{office.name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {office.active.toLocaleString()} active / {office.assets.toLocaleString()} assets
                    </div>
                  </div>
                  <div className="text-right text-sm font-semibold tabular-nums">{office.total.toLocaleString()}</div>
                </div>
              </div>
            ))}
            {stats.largestOffices.length === 0 ? (
              <div className="rounded-md border border-dashed border-border/80 px-3 py-5 text-center text-sm text-muted-foreground">
                No employee distribution to show.
              </div>
            ) : null}
          </div>
        </section>
      </div>
      </DetailSidePanel>
    </div>
  )
}

function OverviewMetric({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="rounded-lg border border-border/80 bg-muted/20 px-3 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value.toLocaleString()}</div>
      <div className="mt-1 text-[11px] text-muted-foreground">{detail}</div>
    </div>
  )
}

function OverviewBar({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <div className="grid grid-cols-[76px_minmax(0,1fr)_44px] items-center gap-2">
      <div className="text-muted-foreground">{label}</div>
      <progress className="h-2 w-full overflow-hidden rounded-full bg-background [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-background [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary" value={value} max={Math.max(1, total)} aria-label={`${label}: ${value} of ${total}`} />
      <div className="text-right font-medium tabular-nums">{value.toLocaleString()}</div>
    </div>
  )
}

function Employees2PageContent() {
  return useEmployees2PageContent()
}

export default function Employees2Page() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <Employees2PageContent />
    </Suspense>
  )
}
