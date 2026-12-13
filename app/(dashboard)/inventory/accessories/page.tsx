'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import {
  ArrowCounterClockwise,
  ArrowsLeftRight,
  ClockCounterClockwise,
  DownloadSimple,
  MagnifyingGlass,
  Package,
  PencilSimple,
  Plus,
  Trash,
  User,
  UserPlus,
} from '@phosphor-icons/react'
import { FolderPlus, ImageIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DetailPill } from '@/components/ui/detail-pill'
import { CategoryIcon } from '@/components/categories/category-icon'
import { InventoryCategoryManager, type InventoryCategory } from '@/components/categories/inventory-category-manager'
import { AssetTagField } from '@/components/inventory/asset-tag-field'
import { InventoryUnitDraftEditor, type InventoryUnitDraft } from '@/components/inventory/inventory-unit-draft-editor'
import { useToast } from '@/components/providers/toast-context'
import { searchPlaceholder } from '@/lib/search-contracts'
import { cn } from '@/lib/utils'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { StockDistribution } from '@/components/inventory/stock-distribution'
import { useCostSettings } from '@/lib/hooks/use-cost-settings'
import { exportAssetHistoryWorkbook } from '@/lib/client-history-export'
import { AssetIdentifiersViewButton } from '@/components/history/equipment-identity-tooltip'
import { SmartEmployeeLookup } from '@/components/ui/smart-employee-lookup'
import type { LookupItem } from '@/lib/lookup-contracts'

const PAGE_SIZE = DEFAULT_PAGE_SIZE

interface Office {
  id: string
  name: string
}

interface Accessory {
  id: string
  name: string
  category: string | null
  categoryId: string | null
  accessoryCategory?: InventoryCategory | null
  assetTag: string | null
  serialNumber: string | null
  status: string
  imagePath?: string | null
  imageFileName?: string | null
  office: Office
  assignments: Array<{ employee: { id: string; name: string } }>
  unitCost: number | null
  currency: string | null
}

interface AccessoryProductSummary {
  key: string
  name: string
  category: string
  categoryId: string | null
  representative: Accessory | null
  counts: {
    total: number
    assigned: number
    inStock: number
    needsRetrieval: number
    recovered: number
    retired: number
  }
  activeValue: number
  officeCount: number
}

interface AccessoryDetail extends Accessory {
  notes: string | null
  createdAt: string
  updatedAt: string
  assignments: Array<{
    id: string
    assignedAt: string
    returnedAt: string | null
    notes: string | null
    employee: {
      id: string
      name: string
      jobTitle?: string
      office?: { name: string }
    }
  }>
}

interface AccessoryAuditEntry {
  id: string
  action: string
  details: Record<string, unknown> | null
  createdAt: string
  user: { name: string | null; username: string } | null
}

type AccessoryAction = 'history' | 'assign' | 'recover' | 'transfer' | 'edit'

const EMPTY_ACCESSORIES: Accessory[] = []
const EMPTY_CATEGORIES: InventoryCategory[] = []
const ACCESSORY_HISTORY_DATE = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const LOCATION_SEARCH_CHANGE_EVENT = 'stockims:location-search-change'

function subscribeToLocationSearch(onStoreChange: () => void) {
  window.addEventListener('popstate', onStoreChange)
  window.addEventListener(LOCATION_SEARCH_CHANGE_EVENT, onStoreChange)
  return () => {
    window.removeEventListener('popstate', onStoreChange)
    window.removeEventListener(LOCATION_SEARCH_CHANGE_EVENT, onStoreChange)
  }
}

function getLocationSearchSnapshot() {
  return window.location.search
}

function getServerLocationSearchSnapshot() {
  return ''
}

function requestedAccessoryHistoryId(locationSearch: string) {
  const params = new URLSearchParams(locationSearch)
  return params.get('panel') === 'history' ? params.get('accessoryId')?.trim() || null : null
}

function EmployeeRecordLink({ employeeId, name }: { employeeId: string; name: string }) {
  return (
    <Link
      href={`/employees?selected=${encodeURIComponent(employeeId)}`}
      className="font-medium text-foreground hover:text-primary hover:underline"
      onClick={(event) => event.stopPropagation()}
    >
      {name}
    </Link>
  )
}

function LinkedEmployeeDetail({ text, employees }: { text: string; employees: Array<{ id: string; name: string }> }) {
  const linkedEmployees = employees.filter((employee, index, list) => (
    employee.id && employee.name && list.findIndex((candidate) => candidate.id === employee.id) === index
  ))
  if (!linkedEmployees.length) return <>{text}</>
  const employeeByName = new Map(linkedEmployees.map((employee) => [employee.name, employee]))
  const pattern = new RegExp(`(${linkedEmployees.map((employee) => employee.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g')
  const parts: ReactNode[] = []
  let cursor = 0
  for (const match of text.matchAll(pattern)) {
    const offset = match.index ?? cursor
    if (offset > cursor) parts.push(<span key={`text-${cursor}`}>{text.slice(cursor, offset)}</span>)
    const employee = employeeByName.get(match[0])
    if (employee) parts.push(<EmployeeRecordLink key={`employee-${employee.id}-${offset}`} employeeId={employee.id} name={employee.name} />)
    cursor = offset + match[0].length
  }
  if (cursor < text.length) parts.push(<span key={`text-${cursor}`}>{text.slice(cursor)}</span>)
  return <>{parts}</>
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  if (!response.ok) throw new Error(`Request failed: ${response.status}`)
  return response.json()
}

function AccessoryHistoryTimeline({ accessory, auditLogs }: { accessory: AccessoryDetail; auditLogs: AccessoryAuditEntry[] }) {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [eventType, setEventType] = useState('ALL')
  const [exporting, setExporting] = useState(false)
  const events = useMemo(() => {
    const auditCoversAssignmentEvent = (assignment: AccessoryDetail['assignments'][number], phase: 'assigned' | 'returned') => {
      const eventDate = phase === 'assigned' ? assignment.assignedAt : assignment.returnedAt
      if (!eventDate) return false
      return auditLogs.some((entry) => {
        const details = entry.details || {}
        const entryDate = new Date(entry.createdAt).getTime()
        const assignmentDate = new Date(eventDate).getTime()
        if (Math.abs(entryDate - assignmentDate) > 5 * 60 * 1000) return false

        if (phase === 'assigned') {
          const coversAction = entry.action === 'ASSIGN' || entry.action === 'TRANSFER'
          const targetId = String(details.toEmployeeId || details.employeeId || '')
          const targetName = String(details.toEmployeeName || details.employeeName || '')
          return coversAction && (targetId === assignment.employee.id || targetName === assignment.employee.name)
        }

        const coversAction = entry.action === 'RECOVER' || entry.action === 'TRANSFER'
        const sourceId = String(details.fromEmployeeId || details.employeeId || '')
        const sourceName = String(details.fromEmployeeName || details.employeeName || '')
        return coversAction && (sourceId === assignment.employee.id || sourceName === assignment.employee.name)
      })
    }

    const assignmentEvents = accessory.assignments.flatMap((assignment) => [
      ...(!auditCoversAssignmentEvent(assignment, 'assigned') ? [{ id: `assigned-${assignment.id}`, type: 'ASSIGN', title: 'Assignment', detail: `Assigned to ${assignment.employee.name}${assignment.employee.office?.name ? ` (${assignment.employee.office.name})` : ''}`, employees: [{ id: assignment.employee.id, name: assignment.employee.name }], actor: 'System record', date: assignment.assignedAt, tone: 'bg-blue-500' }] : []),
      ...(assignment.returnedAt && !auditCoversAssignmentEvent(assignment, 'returned') ? [{ id: `returned-${assignment.id}`, type: 'RECOVER', title: 'Recovery', detail: `Recovered from ${assignment.employee.name}`, employees: [{ id: assignment.employee.id, name: assignment.employee.name }], actor: 'System record', date: assignment.returnedAt, tone: 'bg-emerald-500' }] : []),
    ])
    const auditEvents = auditLogs.map((entry) => {
      const details = entry.details || {}
      const title = entry.action === 'CREATE' ? 'Created' : entry.action === 'ASSIGN' ? 'Assignment' : entry.action === 'TRANSFER' ? 'Transfer' : entry.action === 'RECOVER' ? 'Recovery' : entry.action === 'UPDATE' ? 'Update' : entry.action === 'DELETE' ? 'Deleted' : entry.action.replaceAll('_', ' ')
      const detail = entry.action === 'TRANSFER'
        ? `Transferred from ${String(details.fromEmployeeName || 'stock')} to ${String(details.toEmployeeName || 'employee')}`
        : entry.action === 'ASSIGN'
          ? `Assigned to ${String(details.employeeName || details.toEmployeeName || 'employee')}`
          : entry.action === 'RECOVER'
            ? `Recovered from ${String(details.employeeName || 'employee')} to ${String(details.toOfficeName || details.officeName || accessory.office.name)} stock`
            : entry.action === 'CREATE'
              ? `Added ${accessory.name} to ${accessory.office.name} inventory`
              : entry.action === 'DELETE'
                ? `Removed ${accessory.name} from inventory`
                : `Updated ${accessory.name}`
      const tone = entry.action === 'TRANSFER' ? 'bg-violet-500' : entry.action === 'RECOVER' ? 'bg-emerald-500' : entry.action === 'ASSIGN' ? 'bg-blue-500' : entry.action === 'CREATE' ? 'bg-cyan-500' : entry.action === 'DELETE' ? 'bg-rose-500' : 'bg-amber-500'
      const employees = [
        { id: String(details.fromEmployeeId || ''), name: String(details.fromEmployeeName || '') },
        { id: String(details.toEmployeeId || details.employeeId || ''), name: String(details.toEmployeeName || details.employeeName || '') },
      ].filter((employee) => employee.id && employee.name)
      return { id: entry.id, type: entry.action, title, detail, employees, actor: entry.user?.name || entry.user?.username || 'System', date: entry.createdAt, tone }
    })
    const creationEvents = auditLogs.some((entry) => entry.action === 'CREATE') ? [] : [{ id: `created-${accessory.id}`, type: 'CREATE', title: 'Created', detail: `Added ${accessory.name} to ${accessory.office.name} inventory`, employees: [], actor: 'System record', date: accessory.createdAt, tone: 'bg-cyan-500' }]
    return [...creationEvents, ...assignmentEvents, ...auditEvents].sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
  }, [accessory, auditLogs])
  const query = search.trim().toLowerCase()
  const visibleEvents = events.filter((event) => (eventType === 'ALL' || event.type === eventType) && (!query || `${event.title} ${event.detail} ${event.actor}`.toLowerCase().includes(query)))
  const exportHistory = async () => {
    if (exporting) return
    setExporting(true)
    try {
      await exportAssetHistoryWorkbook({
        assetKind: 'Accessory',
        assetName: accessory.name,
        assetTag: accessory.assetTag,
        serialNumber: accessory.serialNumber,
        events: visibleEvents.map((event) => ({
          date: event.date,
          eventType: event.type.replaceAll('_', ' '),
          action: event.title,
          actor: event.actor,
          description: event.detail,
        })),
      })
      toast.showSuccess('Accessory history exported successfully')
    } catch (error) {
      console.error('Failed to export accessory history:', error)
      toast.showError('Failed to export accessory history')
    } finally {
      setExporting(false)
    }
  }
  return <div className="space-y-4"><div className="grid gap-3 rounded-lg border border-border/80 bg-card p-3 sm:grid-cols-[minmax(0,1fr)_180px_auto]"><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search history..." /><Select value={eventType} onChange={(event) => setEventType(event.target.value)}><option value="ALL">All Events</option><option value="CREATE">Created</option><option value="ASSIGN">Assignments</option><option value="TRANSFER">Transfers</option><option value="RECOVER">Recoveries</option><option value="UPDATE">Updates</option></Select><Button variant="outline" onClick={() => void exportHistory()} disabled={exporting}><DownloadSimple className="h-4 w-4" />{exporting ? 'Exporting...' : 'Export Excel'}</Button></div><div className="rounded-lg border border-border/80 bg-card p-4"><div className="mb-4 flex items-center gap-2 text-sm font-semibold"><ClockCounterClockwise className="h-4 w-4" />Timeline ({visibleEvents.length} events)</div>{visibleEvents.length ? <div className="relative ml-3 space-y-4 border-l border-border pl-5">{visibleEvents.map((event) => <div key={event.id} className="relative"><span className={cn('absolute -left-[2.15rem] top-1 grid h-7 w-7 place-items-center rounded-full text-xs font-semibold text-white ring-4 ring-background', event.tone)}>{event.title.charAt(0)}</span><div className="rounded-lg border border-border/80 bg-background p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><div className="font-semibold">{event.title}</div><div className="mt-2 text-sm text-muted-foreground"><LinkedEmployeeDetail text={event.detail} employees={event.employees} /></div><div className="mt-2 text-xs text-muted-foreground">by <span className="font-medium text-foreground">{event.actor}</span></div></div><time className="text-xs text-muted-foreground">{ACCESSORY_HISTORY_DATE.format(new Date(event.date))}</time></div></div></div>)}</div> : <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">No lifecycle events match these filters.</div>}</div></div>
}

function AccessoryIdentityDetailsTooltip({ accessory }: { accessory: Pick<Accessory, 'name' | 'assetTag' | 'serialNumber'> & { imei?: string | null } }) {
  return (
    <AssetIdentifiersViewButton
      name={accessory.name}
      identifiers={{ assetTag: accessory.assetTag, serialNumber: accessory.serialNumber, imei: accessory.imei || null }}
    />
  )
}

function statusLabel(status: string) {
  return status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

const ACCESSORY_STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'IN_STOCK', label: 'In Stock' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'NEEDS_RETRIEVAL', label: 'Needs Retrieval' },
  { value: 'IN_REPAIR', label: 'In Repair' },
]

function accessoryCategoryName(accessory: Pick<Accessory, 'category' | 'accessoryCategory'>) {
  return accessory.accessoryCategory?.name || accessory.category || 'Uncategorized'
}

function AccessoryActions({ accessory, onAction, onDelete, deletePending, variant = 'ghost' }: { accessory: Accessory; onAction: (accessory: Accessory, action: AccessoryAction) => void; onDelete: (accessory: Accessory) => void; deletePending: boolean; variant?: 'ghost' | 'outline' }) {
  const assigned = Boolean(accessory.assignments[0]?.employee)
  const canAssign = accessory.status === 'IN_STOCK' && !assigned
  const canTransfer = accessory.status === 'ASSIGNED' && assigned
  const canRecover = (accessory.status === 'ASSIGNED' || accessory.status === 'NEEDS_RETRIEVAL') && assigned
  return <div className="flex items-center justify-end gap-1"><Button variant={variant} size="icon" className="h-8 w-8" title="History" onClick={() => onAction(accessory, 'history')}><ClockCounterClockwise className="h-4 w-4" /></Button>{canAssign ? <Button variant={variant} size="icon" className="h-8 w-8" title="Assign" onClick={() => onAction(accessory, 'assign')}><UserPlus className="h-4 w-4" /></Button> : null}{canRecover ? <Button variant={variant} size="icon" className="h-8 w-8" title="Recover" onClick={() => onAction(accessory, 'recover')}><ArrowCounterClockwise className="h-4 w-4" /></Button> : null}{canTransfer ? <Button variant={variant} size="icon" className="h-8 w-8" title="Transfer" onClick={() => onAction(accessory, 'transfer')}><ArrowsLeftRight className="h-4 w-4" /></Button> : null}<Button variant={variant} size="icon" className="h-8 w-8" title="Edit" onClick={() => onAction(accessory, 'edit')}><PencilSimple className="h-4 w-4" /></Button><Button variant={variant} size="icon" className="h-8 w-8 text-destructive hover:text-destructive" title={assigned ? 'Recover this accessory before deleting it' : 'Delete'} onClick={() => onDelete(accessory)} disabled={assigned || deletePending}><Trash className="h-4 w-4" /></Button></div>
}

// react-doctor-disable-next-line react-doctor/no-giant-component react-doctor/prefer-useReducer -- AccessoriesPage is an existing multi-panel inventory workflow; splitting state/components is a separate behavior-preserving refactor.
export default function AccessoriesPage() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const costSettings = useCostSettings()
  const locationSearch = useSyncExternalStore(
    subscribeToLocationSearch,
    getLocationSearchSnapshot,
    getServerLocationSearchSnapshot,
  )
  const requestedHistoryId = requestedAccessoryHistoryId(locationSearch)
  const [dismissedHistoryId, setDismissedHistoryId] = useState<string | null>(null)
  const deepLinkedHistoryId = requestedHistoryId && requestedHistoryId !== dismissedHistoryId
    ? requestedHistoryId
    : null
  const [form, setForm] = useState({ name: '', categoryId: '', category: '', officeId: '', assetTag: '', serialNumber: '', quantity: '1', unitCost: '', currency: 'EUR' })
  const [accessoryUnits, setAccessoryUnits] = useState<InventoryUnitDraft[]>([])
  const [preparingAccessoryUnits, setPreparingAccessoryUnits] = useState(false)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [addPanelOpen, setAddPanelOpen] = useState(false)
  const [categoryPanelOpen, setCategoryPanelOpen] = useState(false)
  const [search, setSearch] = useState('')
  useEffect(() => {
    const requestedSearch = new URLSearchParams(locationSearch).get('search')
    if (requestedSearch) setSearch(requestedSearch)
  }, [locationSearch])
  const [categoryFilter, setCategoryFilter] = useState('')
  const [officeFilter, setOfficeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [assignedToFilter, setAssignedToFilter] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [inventoryView, setInventoryView] = useState<'products' | 'units'>('products')
  const [selectedProductKey, setSelectedProductKey] = useState<string | null>(null)
  const [productFilters, setProductFilters] = useState({ assetTag: '', serial: '', office: '', assignedTo: '', status: '' })
  const [selectedProductPage, setSelectedProductPage] = useState(1)
  const [selectedAccessory, setSelectedAccessory] = useState<Accessory | null>(null)
  const [actionPanel, setActionPanel] = useState<AccessoryAction | null>(null)
  const [actionNotes, setActionNotes] = useState('')
  const [transferEmployeeId, setTransferEmployeeId] = useState('')
  const [selectedTransferEmployee, setSelectedTransferEmployee] = useState<LookupItem | null>(null)
  const deferredSearch = useDeferredValue(search)
  const deferredProductFilters = useDeferredValue(productFilters)
  const [editForm, setEditForm] = useState({ name: '', categoryId: '', category: '', officeId: '', assetTag: '', serialNumber: '' })
  const [editImageFile, setEditImageFile] = useState<File | null>(null)

  const { data: offices = [] } = useQuery({ queryKey: ['offices'], queryFn: () => fetchJson<Office[]>('/api/offices') })
  const { data: categories = EMPTY_CATEGORIES } = useQuery({ queryKey: ['accessory-categories'], queryFn: () => fetchJson<InventoryCategory[]>('/api/accessory-categories') })
  const accessoriesQueryKey = ['accessories', 'page', inventoryView, currentPage, deferredSearch, categoryFilter, officeFilter, statusFilter, assignedToFilter] as const
  const { data, isFetching, isPlaceholderData } = useQuery({
    queryKey: accessoriesQueryKey,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ paged: 'true', view: inventoryView, page: String(currentPage), pageSize: String(PAGE_SIZE) })
      if (deferredSearch.trim()) params.set('search', deferredSearch.trim())
      if (categoryFilter) params.set('category', categoryFilter)
      if (officeFilter) params.set('officeId', officeFilter)
      if (statusFilter) params.set('status', statusFilter)
      if (assignedToFilter) params.set('assignedTo', assignedToFilter)
      return fetchJson<{ items: any[]; pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number }; summary: { total: number; inStock: number; assigned: number } }>(`/api/accessories?${params}`, { signal })
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      accessoriesQueryKey,
      3,
    ),
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  })
  const serverAccessoryProducts = inventoryView === 'products'
    ? (data?.items || []) as AccessoryProductSummary[]
    : []
  const selectedAccessoryProduct = serverAccessoryProducts.find((product) => product.key === selectedProductKey) || null
  const selectedProductQueryKey = [
    'accessories',
    'product-units',
    selectedAccessoryProduct?.key,
    selectedProductPage,
    deferredProductFilters,
  ] as const
  const { data: selectedProductData, isFetching: selectedProductFetching, isPlaceholderData: selectedProductPlaceholder } = useQuery({
    queryKey: selectedProductQueryKey,
    queryFn: ({ signal }) => {
      if (!selectedAccessoryProduct) throw new Error('Accessory product is not selected.')
      const params = new URLSearchParams({
        paged: 'true',
        view: 'product-units',
        productName: selectedAccessoryProduct.name,
        productCategory: selectedAccessoryProduct.category,
        page: String(selectedProductPage),
        pageSize: String(PAGE_SIZE),
      })
      if (selectedAccessoryProduct.categoryId) params.set('productCategoryId', selectedAccessoryProduct.categoryId)
      if (deferredProductFilters.assetTag.trim()) params.set('assetTag', deferredProductFilters.assetTag.trim())
      if (deferredProductFilters.serial.trim()) params.set('serial', deferredProductFilters.serial.trim())
      if (deferredProductFilters.office) params.set('officeId', deferredProductFilters.office)
      if (deferredProductFilters.assignedTo) params.set('assignedTo', deferredProductFilters.assignedTo)
      if (deferredProductFilters.status) params.set('status', deferredProductFilters.status)
      return fetchJson<{ items: Accessory[]; pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number } }>(`/api/accessories?${params}`, { signal })
    },
    enabled: Boolean(selectedAccessoryProduct),
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      selectedProductQueryKey,
      3,
    ),
    staleTime: 30_000,
  })
  const accessories = inventoryView === 'products'
    ? serverAccessoryProducts.flatMap((product) => product.representative ? [product.representative] : [])
    : (data?.items || EMPTY_ACCESSORIES) as Accessory[]
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories])
  const categoryOptions = useMemo(
    () => [{ value: '', label: 'Select category' }, ...categories.map((category) => ({ value: category.id, label: category.name }))],
    [categories],
  )
  const selectedAccessoryId = selectedAccessory?.id || deepLinkedHistoryId
  const activeActionPanel = actionPanel || (deepLinkedHistoryId ? 'history' : null)
  const { data: selectedAccessoryDetailData, isLoading: selectedAccessoryDetailLoading, isError: selectedAccessoryDetailError } = useQuery({
    queryKey: ['accessories', selectedAccessoryId, 'detail'],
    enabled: Boolean(selectedAccessoryId && activeActionPanel === 'history'),
    queryFn: () => fetchJson<{ accessory: AccessoryDetail; auditLogs: AccessoryAuditEntry[] }>(`/api/accessories/${selectedAccessoryId}`),
  })
  const selectedAccessoryDetail = selectedAccessoryDetailData?.accessory
  const selectedAccessoryAuditLogs = selectedAccessoryDetailData?.auditLogs || []
  const panelAccessory = selectedAccessory || selectedAccessoryDetail

  const createMutation = useMutation({
    mutationFn: async () => {
      const selectedCategory = categoryById.get(form.categoryId)
      const response = await fetch('/api/accessories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          category: selectedCategory?.name || form.category || null,
          quantity: Number(form.quantity || 1),
          units: accessoryUnits,
          unitCost: form.unitCost ? Number(form.unitCost) : null,
        }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to create accessory')
      const createdAccessories: Accessory[] = payload.accessories || (payload.accessory ? [payload.accessory] : [])
      if (imageFile && createdAccessories.length > 0) {
        await Promise.all(createdAccessories.map(async (accessory) => {
          const formData = new FormData()
          formData.append('image', imageFile)
          const uploadResponse = await fetch(`/api/accessories/${accessory.id}/image?batchCreate=true`, {
            method: 'POST',
            body: formData,
          })
          const uploadPayload = await uploadResponse.json().catch(() => ({}))
          if (!uploadResponse.ok) throw new Error(uploadPayload.error || 'Failed to upload accessory image')
        }))
      }
      return payload
    },
    onSuccess: async (payload) => {
      const createdCount = Array.isArray(payload.accessories) ? payload.accessories.length : 1
      setForm({ name: '', categoryId: '', category: '', officeId: '', assetTag: '', serialNumber: '', quantity: '1', unitCost: '', currency: 'EUR' })
      setAccessoryUnits([])
      setImageFile(null)
      setAddPanelOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['accessories'] })
      toast.showSuccess(`${createdCount} ${createdCount === 1 ? 'accessory' : 'accessories'} created`)
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const accessoryActionMutation = useMutation({
    mutationFn: async ({
      accessoryId,
      body,
    }: {
      accessoryId: string
      body: Record<string, unknown>
      successMessage: string
    }) => {
      const response = await fetch(`/api/accessories/${accessoryId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to update accessory')
      return payload
    },
    onSuccess: async (_payload, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accessories'] }),
        queryClient.invalidateQueries({ queryKey: ['accessories', variables.accessoryId, 'detail'] }),
      ])
      toast.showSuccess(variables.successMessage)
      closeActionPanel()
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const deleteAccessoryMutation = useMutation({
    mutationFn: async (accessory: Accessory) => {
      const response = await fetch(`/api/accessories/${accessory.id}`, { method: 'DELETE' })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || 'Failed to delete accessory')
      return accessory
    },
    onSuccess: async (accessory) => {
      await queryClient.invalidateQueries({ queryKey: ['accessories'] })
      toast.showSuccess(`${accessory.name} deleted`)
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const confirmDeleteAccessory = (accessory: Accessory) => {
    toast.showConfirm(
      `Delete ${accessory.name}${accessory.assetTag ? ` (${accessory.assetTag})` : ''}? This cannot be undone.`,
      () => deleteAccessoryMutation.mutate(accessory),
    )
  }

  const filterOptions = useMemo(() => {
    return { categories: categories.map((category) => category.name).sort((a, b) => a.localeCompare(b)), statuses: ['IN_STOCK', 'ASSIGNED', 'RETIRED'] }
  }, [categories])

  const filteredAccessories = accessories

  const totalPages = data?.pageInfo.totalPages ?? 1
  const page = data?.pageInfo.page ?? currentPage
  const paginatedAccessories = filteredAccessories
  const accessoryProducts = serverAccessoryProducts
  const accessoryProductTotalPages = data?.pageInfo.totalPages ?? 1
  const accessoryProductPage = data?.pageInfo.page ?? currentPage
  const paginatedAccessoryProducts = accessoryProducts
  const accessoryNameSuggestions = useMemo(() => Array.from(new Map(accessories.map((item) => [`${item.name.toLowerCase()}::${item.categoryId || item.category || ''}`, item])).values()).sort((a, b) => a.name.localeCompare(b.name)), [accessories])
  const filteredSelectedAccessories = selectedProductData?.items || EMPTY_ACCESSORIES
  const selectedProductPageCount = selectedProductData?.pageInfo.totalPages ?? 1
  const activeSelectedProductPage = selectedProductData?.pageInfo.page ?? selectedProductPage
  const paginatedSelectedAccessories = filteredSelectedAccessories
  const assignedCount = data?.summary.assigned ?? 0
  const inStockCount = data?.summary.inStock ?? 0

  const prepareAccessoryUnits = async () => {
    if (!form.officeId || !form.name || !form.categoryId) return
    const selectedCategory = categoryById.get(form.categoryId)
    if (!selectedCategory) return
    const quantity = Math.max(1, Math.min(100, Number(form.quantity || 1)))
    setPreparingAccessoryUnits(true)
    try {
      const prepared: InventoryUnitDraft[] = []
      for (let index = 0; index < quantity; index += 1) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Sequential reservations keep the displayed batch order deterministic.
        const response = await fetch('/api/inventory/asset-tags/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entity: 'accessory', officeId: form.officeId, categoryId: form.categoryId, categoryName: selectedCategory.name, name: form.name }),
        })
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The response belongs to the ordered reservation above.
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Failed to prepare accessory units')
        prepared.push({ assetTag: payload.assetTag, serialNumber: accessoryUnits[index]?.serialNumber || '' })
      }
      setAccessoryUnits(prepared)
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to prepare accessory units')
    } finally {
      setPreparingAccessoryUnits(false)
    }
  }

  const openActionPanel = (accessory: Accessory, panel: typeof actionPanel) => {
    setSelectedAccessory(accessory)
    setActionPanel(panel)
    setActionNotes('')
    setTransferEmployeeId('')
    setSelectedTransferEmployee(null)
    if (panel === 'edit') {
      setEditForm({
        name: accessory.name,
        categoryId: accessory.categoryId || '',
        category: accessory.category || '',
        officeId: accessory.office.id,
        assetTag: accessory.assetTag || '',
        serialNumber: accessory.serialNumber || '',
      })
      setEditImageFile(null)
    }
  }

  const closeActionPanel = () => {
    if (deepLinkedHistoryId) {
      setDismissedHistoryId(deepLinkedHistoryId)
      const url = new URL(window.location.href)
      url.searchParams.delete('accessoryId')
      url.searchParams.delete('panel')
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
      window.dispatchEvent(new Event(LOCATION_SEARCH_CHANGE_EVENT))
    }
    setSelectedAccessory(null)
    setActionPanel(null)
    setActionNotes('')
    setTransferEmployeeId('')
    setSelectedTransferEmployee(null)
  }

  const submitAccessoryAction = (body: Record<string, unknown>, successMessage: string) => {
    if (!selectedAccessory) return
    accessoryActionMutation.mutate({
      accessoryId: selectedAccessory.id,
      body,
      successMessage,
    })
  }

  return (
    <div className="space-y-5">
      <div className="border-b border-border/70 pb-4">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
              <Package className="h-5 w-5" weight="duotone" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Accessories</h1>
              <p className="mt-1 text-sm text-muted-foreground">Track assignable accessories by office.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="flex items-center gap-1 rounded-md border border-border/80 bg-muted/25 p-1">
              <Button size="sm" variant={inventoryView === 'products' ? 'default' : 'ghost'} onClick={() => { setInventoryView('products'); setCurrentPage(1) }}>Products</Button>
              <Button size="sm" variant={inventoryView === 'units' ? 'default' : 'ghost'} onClick={() => { setInventoryView('units'); setCurrentPage(1) }}>All Units</Button>
            </div>
            <Button variant="outline" onClick={() => setCategoryPanelOpen(true)}>
              <FolderPlus className="h-4 w-4" />
              Catalog Settings
            </Button>
            <Button onClick={() => setAddPanelOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Accessory
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <StatCard icon={Package} label="Total" value={data?.summary.total ?? 0} />
        <StatCard icon={Package} label="In Stock" value={inStockCount} />
        <StatCard icon={User} label="Assigned" value={assignedCount} />
      </div>

      <section className="space-y-3">
        <div className="grid gap-2 border-y border-border/70 bg-background py-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="space-y-2">
            <Label>Search</Label>
            <div className="relative">
              <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setCurrentPage(1)
                }}
                className="pl-9"
                placeholder={searchPlaceholder('accessories')}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Category</Label>
            <FilterDropdown
              ariaLabel="Filter accessories by category"
              value={categoryFilter}
              onChange={(value) => { setCategoryFilter(value); setCurrentPage(1) }}
              options={[{ value: '', label: 'All categories' }, ...filterOptions.categories.map((category) => ({ value: category, label: category }))]}
            />
          </div>
          <div className="space-y-2">
            <Label>Office</Label>
            <FilterDropdown ariaLabel="Filter accessories by office" value={officeFilter} onChange={(value) => { setOfficeFilter(value); setCurrentPage(1) }} options={[{ value: '', label: 'All offices' }, ...offices.map((office) => ({ value: office.id, label: office.name }))]} />
          </div>
          <div className="space-y-2">
            <Label>Status</Label>
            <FilterDropdown ariaLabel="Filter accessories by status" value={statusFilter} onChange={(value) => { setStatusFilter(value); setCurrentPage(1) }} options={ACCESSORY_STATUS_OPTIONS} />
          </div>
          <div className="space-y-2">
            <Label>Assigned To</Label>
            <SmartEmployeeLookup
              value={assignedToFilter}
              onChange={(employeeId) => {
                setAssignedToFilter(employeeId)
                setCurrentPage(1)
              }}
              context="accessories-assignee-filter"
              ariaLabel="Filter accessories by assignee"
              placeholder="All assignees"
              type="all"
              clearable
            />
          </div>
        </div>

        {!data ? (
          <div className="rounded-lg border border-border/80 bg-card px-4 py-12 text-center text-sm text-muted-foreground">Loading accessories...</div>
        ) : inventoryView === 'products' ? (
          <><div className="overflow-x-auto rounded-lg border border-border/80 bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>Accessory product</TableHead><TableHead>Category</TableHead><TableHead className="min-w-[300px]">Total Units</TableHead>{costSettings.enabled && <TableHead>Stock Value</TableHead>}<TableHead>Office Scope</TableHead></TableRow></TableHeader>
              <TableBody>{paginatedAccessoryProducts.map((product) => {
                const representative = product.representative
                return <TableRow key={product.key} className="cursor-pointer hover:bg-muted/40" onClick={() => { setSelectedProductPage(1); setSelectedProductKey(product.key) }}><TableCell className="font-medium"><div className="flex min-w-0 items-center gap-2">{representative ? <AccessoryThumb accessory={representative} /> : null}<span className="truncate">{product.name}</span></div></TableCell><TableCell className="text-muted-foreground"><div className="flex items-center gap-2"><CategoryIcon icon={representative?.accessoryCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={product.category} className="h-7 w-7" /><span>{product.category}</span></div></TableCell><TableCell><StockDistribution label="units" total={product.counts.total} segments={[{ label: 'In stock', value: product.counts.inStock, color: 'bg-emerald-500' }, { label: 'Assigned', value: product.counts.assigned, color: 'bg-blue-500' }, { label: 'Needs retrieval', value: product.counts.needsRetrieval, color: 'bg-amber-500' }, { label: 'Recovered', value: product.counts.recovered, color: 'bg-cyan-500' }, { label: 'Retired', value: product.counts.retired, color: 'bg-slate-500' }]} /></TableCell>{costSettings.enabled && <TableCell>{product.activeValue.toLocaleString()} {costSettings.currency}</TableCell>}<TableCell className="text-muted-foreground">{product.officeCount === 1 ? representative?.office.name || '1 office' : `${product.officeCount} offices`}</TableCell></TableRow>
              })}</TableBody>
            </Table>
          </div>
          <Pagination page={accessoryProductPage} totalPages={accessoryProductTotalPages} total={data?.pageInfo.totalItems ?? 0} onPageChange={setCurrentPage} disabled={isFetching && isPlaceholderData} /></>
        ) : <>
        <div className="space-y-2 md:hidden">
          {paginatedAccessories.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border/80 px-3 py-8 text-center text-sm text-muted-foreground">No accessories found.</div>
          ) : null}
          {paginatedAccessories.map((accessory) => {
            const assignment = accessory.assignments[0]
            return (
              <article key={accessory.id} className="rounded-lg border border-border/80 bg-card p-3 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <AccessoryThumb accessory={accessory} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{accessory.name}</div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">{accessoryCategoryName(accessory)}</div>
                    </div>
                  </div>
                  <DetailPill variant={accessory.status === 'IN_STOCK' ? 'success' : 'info'}>
                    {statusLabel(accessory.status)}
                  </DetailPill>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-3 text-xs">
                  <div>
                    <div className="text-muted-foreground">Office</div>
                    <div className="truncate font-medium">{accessory.office.name}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Identity</div>
                    <div className="truncate font-medium">{accessory.assetTag || accessory.serialNumber || '-'}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-muted-foreground">Assigned to</div>
                    <div className="truncate font-medium">
                      {assignment?.employee ? assignment.employee.name : '-'}
                    </div>
                  </div>
                </div>
                <AccessoryActions accessory={accessory} variant="outline" onAction={openActionPanel} onDelete={confirmDeleteAccessory} deletePending={deleteAccessoryMutation.isPending} />
              </article>
            )
          })}
        </div>

        <div className="hidden rounded-lg border border-border/80 bg-card md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Office</TableHead>
                <TableHead>Asset Tag</TableHead>
                <TableHead>Serial</TableHead>
                <TableHead>Status</TableHead>
                {costSettings.enabled && <TableHead>Cost</TableHead>}
                <TableHead>Assigned To</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedAccessories.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">No accessories found.</TableCell>
                </TableRow>
              ) : null}
              {paginatedAccessories.map((accessory) => {
                const assignment = accessory.assignments[0]
                return (
                  <TableRow key={accessory.id}>
                    <TableCell className="font-medium">
                      <div className="flex min-w-0 items-center gap-3">
                        <AccessoryThumb accessory={accessory} />
                        <span className="truncate">{accessory.name}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-2">
                        <CategoryIcon icon={accessory.accessoryCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={accessoryCategoryName(accessory)} className="h-7 w-7" />
                        <span className="truncate">{accessoryCategoryName(accessory)}</span>
                      </div>
                    </TableCell>
                    <TableCell>{accessory.office.name}</TableCell>
                    <TableCell>{accessory.assetTag || '-'}</TableCell>
                    <TableCell>{accessory.serialNumber || '-'}</TableCell>
                    <TableCell>
                      <DetailPill variant={accessory.status === 'IN_STOCK' ? 'success' : 'info'}>
                        {statusLabel(accessory.status)}
                      </DetailPill>
                    </TableCell>
                    {costSettings.enabled && <TableCell>{accessory.unitCost == null ? '-' : `${accessory.unitCost.toLocaleString()} ${costSettings.currency}`}</TableCell>}
                    <TableCell>
                      {assignment?.employee ? (
                        <Link href={`/employees?selected=${assignment.employee.id}`} className="text-primary hover:underline">
                          {assignment.employee.name}
                        </Link>
                      ) : '-'}
                    </TableCell>
                    <TableCell className="text-right">
                      <AccessoryActions accessory={accessory} onAction={openActionPanel} onDelete={confirmDeleteAccessory} deletePending={deleteAccessoryMutation.isPending} />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        <Pagination
          page={page}
          totalPages={totalPages}
          total={data?.pageInfo.totalItems ?? 0}
          onPageChange={setCurrentPage}
          disabled={isFetching && isPlaceholderData}
        />
        </>}
      </section>

      <DetailSidePanel size="workspace" open={Boolean(selectedAccessoryProduct)} onOpenChange={(open) => { if (!open) { setSelectedProductKey(null); setProductFilters({ assetTag: '', serial: '', office: '', assignedTo: '', status: '' }); setSelectedProductPage(1) } }} title={selectedAccessoryProduct?.name || 'Accessory product'} description={`${selectedProductData?.pageInfo.totalItems ?? selectedAccessoryProduct?.counts.total ?? 0} matching physical units · ${selectedAccessoryProduct?.counts.total ?? 0} total`}>
        <div className="mb-4 grid gap-3 rounded-lg border border-border/80 bg-muted/20 p-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="space-y-1.5"><Label>Asset Tag</Label><Input value={productFilters.assetTag} onChange={(event) => { setSelectedProductPage(1); setProductFilters((current) => ({ ...current, assetTag: event.target.value })) }} placeholder="Search asset tag" /></div>
          <div className="space-y-1.5"><Label>Serial</Label><Input value={productFilters.serial} onChange={(event) => { setSelectedProductPage(1); setProductFilters((current) => ({ ...current, serial: event.target.value })) }} placeholder="Search serial" /></div>
          <div className="space-y-1.5"><Label>Office</Label><FilterDropdown ariaLabel="Filter accessory units by office" value={productFilters.office} onChange={(office) => { setSelectedProductPage(1); setProductFilters((current) => ({ ...current, office })) }} options={[{ value: '', label: 'All offices' }, ...offices.map((office) => ({ value: office.id, label: office.name }))]} /></div>
          <div className="space-y-1.5"><Label>Assigned To</Label><SmartEmployeeLookup value={productFilters.assignedTo} onChange={(assignedTo) => { setSelectedProductPage(1); setProductFilters((current) => ({ ...current, assignedTo })) }} context="accessory-product-assignee-filter" ariaLabel="Filter accessory units by assignee" placeholder="All assignees" type="all" clearable /></div>
          <div className="space-y-1.5"><Label>Status</Label><FilterDropdown ariaLabel="Filter accessory units by status" value={productFilters.status} onChange={(status) => { setSelectedProductPage(1); setProductFilters((current) => ({ ...current, status })) }} options={ACCESSORY_STATUS_OPTIONS} /></div>
        </div>
        <div className="relative overflow-x-auto rounded-md border border-border/80"><Table className="table-fixed"><TableHeader><TableRow><TableHead className="w-[14%]">Identifiers</TableHead><TableHead className="w-[28%]">Office</TableHead><TableHead className="w-[24%]">Assigned To</TableHead><TableHead className="w-[16%]">Status</TableHead><TableHead className="w-[18%] text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{paginatedSelectedAccessories.map((item) => { const assignee = item.assignments[0]?.employee; return <TableRow key={item.id}><TableCell><AccessoryIdentityDetailsTooltip accessory={item} /></TableCell><TableCell>{item.office.name}</TableCell><TableCell>{assignee ? <EmployeeRecordLink employeeId={assignee.id} name={assignee.name} /> : '-'}</TableCell><TableCell><DetailPill variant={item.status === 'IN_STOCK' ? 'success' : 'info'}>{statusLabel(item.status)}</DetailPill></TableCell><TableCell className="text-right"><AccessoryActions accessory={item} onAction={openActionPanel} onDelete={confirmDeleteAccessory} deletePending={deleteAccessoryMutation.isPending} /></TableCell></TableRow> })}{!selectedProductFetching && paginatedSelectedAccessories.length === 0 ? <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">No matching accessory units.</TableCell></TableRow> : null}</TableBody></Table>{selectedProductFetching && !selectedProductPlaceholder ? <div className="absolute inset-0 flex items-center justify-center bg-background/70 text-sm text-muted-foreground">Loading accessory units…</div> : null}</div>
        {(selectedProductData?.pageInfo.totalItems ?? 0) > 0 && <SharedPagination page={activeSelectedProductPage} pageCount={selectedProductPageCount} pageSize={PAGE_SIZE} totalItems={selectedProductData?.pageInfo.totalItems ?? 0} itemLabel="accessory units" onPageChange={setSelectedProductPage} disabled={selectedProductFetching && selectedProductPlaceholder} className="mt-4" />}
      </DetailSidePanel>

      <InventoryCategoryManager
        open={categoryPanelOpen}
        onOpenChange={setCategoryPanelOpen}
        endpoint="/api/accessory-categories"
        queryKey={['accessory-categories']}
        title="Manage Accessory Categories"
        description="Create reusable accessory categories and assign icons."
      />

      <DetailSidePanel
        open={addPanelOpen}
        onOpenChange={(open) => { setAddPanelOpen(open); if (!open) setAccessoryUnits([]) }}
        title="Add Accessory"
        description="Create an assignable accessory record for an office."
        size="wide"
      >
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Name"><Input list="accessory-products" value={form.name} onChange={(event) => { const name = event.target.value; const existing = accessoryNameSuggestions.find((item) => item.name.toLowerCase() === name.trim().toLowerCase()); setForm({ ...form, name, assetTag: '', ...(existing ? { categoryId: existing.categoryId || '', category: accessoryCategoryName(existing), unitCost: existing.unitCost == null ? form.unitCost : String(existing.unitCost) } : {}) }); setAccessoryUnits([]) }} placeholder="Search or enter an accessory name" /><datalist id="accessory-products">{accessoryNameSuggestions.map((item) => <option key={`${item.name}-${item.categoryId || item.category}`} value={item.name}>{accessoryCategoryName(item)}</option>)}</datalist></Field>
            <Field label="Category">
              <FilterDropdown
                ariaLabel="Select accessory category"
                value={form.categoryId}
                onChange={(value) => {
                  const category = categoryById.get(value)
                  setForm({ ...form, categoryId: value, category: category?.name || '' })
                  setAccessoryUnits([])
                }}
                options={categoryOptions}
              />
            </Field>
            <Field label="Office">
              <Select value={form.officeId} onChange={(event) => { setForm({ ...form, officeId: event.target.value }); setAccessoryUnits([]) }}>
                <option value="">Select office</option>
                {offices.map((office) => <option key={office.id} value={office.id}>{office.name}</option>)}
              </Select>
            </Field>
            <Field label="Quantity"><Input type="number" min={1} max={100} value={form.quantity} onChange={(event) => { setForm({ ...form, quantity: event.target.value }); setAccessoryUnits([]) }} /></Field>
            {costSettings.enabled && <Field label={`Cost per unit (${costSettings.currency}, optional)`}><Input type="number" min="0" step="0.01" value={form.unitCost} onChange={(event) => setForm({ ...form, unitCost: event.target.value })} /></Field>}
            <Field label="Image">
              <label className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 text-sm shadow-sm hover:bg-accent">
                <ImageIcon className="h-4 w-4 text-muted-foreground" />
                <span className="truncate">{imageFile?.name || 'Upload image'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => setImageFile(event.target.files?.[0] || null)} />
              </label>
            </Field>
          </div>
          <div className="flex flex-col gap-3 rounded-lg border border-border/80 bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-medium">Prepare {Math.max(1, Number(form.quantity || 1))} {Number(form.quantity || 1) === 1 ? 'unit' : 'units'}</div>
              <p className="mt-0.5 text-xs text-muted-foreground">Generate an identity for every physical accessory, then optionally enter each serial number.</p>
            </div>
            <Button type="button" variant="outline" onClick={() => void prepareAccessoryUnits()} disabled={!form.name || !form.categoryId || !form.officeId || preparingAccessoryUnits}>
              {preparingAccessoryUnits ? 'Preparing...' : accessoryUnits.length === Math.max(1, Number(form.quantity || 1)) ? 'Prepare Again' : 'Prepare Units'}
            </Button>
          </div>
          <InventoryUnitDraftEditor units={accessoryUnits} noun="accessory" onChange={setAccessoryUnits} />
          {new Set(accessoryUnits.map((unit) => unit.assetTag.trim().toLowerCase())).size !== accessoryUnits.length ? <p className="text-sm text-destructive">Every prepared unit must have a unique asset tag.</p> : null}
          <div className="flex justify-end border-t border-border/70 pt-4">
            <Button onClick={() => createMutation.mutate()} disabled={!form.name || !form.categoryId || !form.officeId || Number(form.quantity || 0) < 1 || accessoryUnits.length !== Math.max(1, Number(form.quantity || 1)) || accessoryUnits.some((unit) => !unit.assetTag.trim()) || new Set(accessoryUnits.map((unit) => unit.assetTag.trim().toLowerCase())).size !== accessoryUnits.length || createMutation.isPending || preparingAccessoryUnits}>
              <Plus className="h-4 w-4" />
              Add {Math.max(1, Number(form.quantity || 1))} {Number(form.quantity || 1) === 1 ? 'Accessory' : 'Accessories'}
            </Button>
          </div>
        </div>
      </DetailSidePanel>

      <DetailSidePanel
        open={Boolean(activeActionPanel && (panelAccessory || deepLinkedHistoryId))}
        onOpenChange={(open) => {
          if (!open) closeActionPanel()
        }}
        title={activeActionPanel === 'history' ? 'Accessory history' : panelAccessory ? `${panelAccessory.name}` : 'Accessory'}
        description={
          activeActionPanel === 'history'
            ? `Timeline and status events for ${panelAccessory?.assetTag || panelAccessory?.serialNumber || panelAccessory?.name || 'accessory'}`
            : actionPanel === 'recover'
              ? 'Recover this accessory back to stock'
              : actionPanel === 'transfer' || actionPanel === 'assign'
                ? actionPanel === 'assign' ? 'Assign this accessory to an employee' : 'Transfer this accessory to another employee'
                : 'Edit accessory details'
        }
        size="standard"
      >
        {activeActionPanel === 'history' ? (
          <div className="space-y-4">
            {selectedAccessoryDetailLoading ? (
              <div className="rounded-lg border border-border/80 bg-muted/30 p-4 text-sm text-muted-foreground">Loading history...</div>
            ) : selectedAccessoryDetailError ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">Unable to load this accessory history.</div>
            ) : selectedAccessoryDetail ? (
              <AccessoryHistoryTimeline accessory={selectedAccessoryDetail} auditLogs={selectedAccessoryAuditLogs} />
            ) : (
              <div className="rounded-lg border border-border/80 bg-muted/30 p-4 text-sm text-muted-foreground">No assignment history yet.</div>
            )}
          </div>
        ) : null}

        {selectedAccessory && actionPanel === 'recover' ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-border/80 bg-muted/30 p-4 text-sm">
              Recover from <span className="font-medium">{selectedAccessory.assignments[0]?.employee.name || 'current assignee'}</span> and mark the accessory as in stock.
            </div>
            <Field label="Recovery notes">
              <Input value={actionNotes} onChange={(event) => setActionNotes(event.target.value)} placeholder="Optional notes" />
            </Field>
            <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button variant="outline" onClick={closeActionPanel}>Cancel</Button>
              <Button
                onClick={() => submitAccessoryAction({ action: 'recover', notes: actionNotes || null }, 'Accessory recovered')}
                disabled={accessoryActionMutation.isPending}
              >
                Recover
              </Button>
            </div>
          </div>
        ) : null}

        {selectedAccessory && (actionPanel === 'transfer' || actionPanel === 'assign') ? (
          <div className="space-y-4">
            <Field label="Destination employee">
              <SmartEmployeeLookup
                value={transferEmployeeId}
                onChange={(employeeId, employee) => {
                  setTransferEmployeeId(employeeId)
                  setSelectedTransferEmployee(employee)
                }}
                context={actionPanel === 'assign' ? 'assign-accessory' : 'transfer-accessory'}
                excludeId={selectedAccessory.assignments[0]?.employee.id}
                placeholder="Select or search active employees…"
              />
            </Field>
            {selectedTransferEmployee ? (
              <div className="rounded-md border border-border/80 bg-muted/20 px-3 py-2 text-sm">
                {actionPanel === 'assign' ? 'Assign to ' : 'Transfer to '}<span className="font-medium">{selectedTransferEmployee.label}</span>
                {selectedTransferEmployee.description ? <span className="text-muted-foreground"> / {selectedTransferEmployee.description}</span> : null}
              </div>
            ) : null}
            <Field label="Transfer notes">
              <Input value={actionNotes} onChange={(event) => setActionNotes(event.target.value)} placeholder="Optional notes" />
            </Field>
            <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button variant="outline" onClick={closeActionPanel}>Cancel</Button>
              <Button
                onClick={() => submitAccessoryAction({ action: 'transfer', employeeId: transferEmployeeId, notes: actionNotes || null }, actionPanel === 'assign' ? 'Accessory assigned' : 'Accessory transferred')}
                disabled={!transferEmployeeId || accessoryActionMutation.isPending}
              >
                {actionPanel === 'assign' ? 'Assign' : 'Transfer'}
              </Button>
            </div>
          </div>
        ) : null}

        {selectedAccessory && actionPanel === 'edit' ? (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Name"><Input value={editForm.name} onChange={(event) => setEditForm({ ...editForm, name: event.target.value })} /></Field>
              <Field label="Category">
                <FilterDropdown
                  ariaLabel="Select accessory category"
                  value={editForm.categoryId}
                  onChange={(value) => {
                    const category = categoryById.get(value)
                    setEditForm({ ...editForm, categoryId: value, category: category?.name || '' })
                  }}
                  options={categoryOptions}
                />
              </Field>
              <Field label="Office">
                <Select value={editForm.officeId} onChange={(event) => setEditForm({ ...editForm, officeId: event.target.value })}>
                  <option value="">Select office</option>
                  {offices.map((office) => <option key={office.id} value={office.id}>{office.name}</option>)}
                </Select>
              </Field>
              <AssetTagField value={editForm.assetTag} editable onChange={(assetTag) => setEditForm({ ...editForm, assetTag })} />
              <Field label="Serial Number"><Input value={editForm.serialNumber} onChange={(event) => setEditForm({ ...editForm, serialNumber: event.target.value })} /></Field>
              <Field label="Image">
                <label className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 text-sm shadow-sm hover:bg-accent">
                  <ImageIcon className="h-4 w-4 text-muted-foreground" />
                  <span className="truncate">{editImageFile?.name || selectedAccessory.imageFileName || 'Upload image'}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => setEditImageFile(event.target.files?.[0] || null)} />
                </label>
              </Field>
            </div>
            <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button variant="outline" onClick={closeActionPanel}>Cancel</Button>
              <Button
                onClick={async () => {
                  submitAccessoryAction({ action: 'update', ...editForm }, 'Accessory updated')
                  if (selectedAccessory && editImageFile) {
                    const formData = new FormData()
                    formData.append('image', editImageFile)
                    const response = await fetch(`/api/accessories/${selectedAccessory.id}/image`, { method: 'POST', body: formData })
                    const payload = await response.json().catch(() => ({}))
                    if (!response.ok) toast.showError(payload.error || 'Failed to upload accessory image')
                    await queryClient.invalidateQueries({ queryKey: ['accessories'] })
                  }
                }}
                disabled={!editForm.name || !editForm.categoryId || !editForm.officeId || accessoryActionMutation.isPending}
              >
                Save
              </Button>
            </div>
          </div>
        ) : null}
      </DetailSidePanel>
    </div>
  )
}

function StatCard({ icon: Icon, label, value }: { icon: typeof Package; label: string; value: number }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-border/70 bg-muted/25 px-3 py-2.5 shadow-sm">
      <Icon className="h-4 w-4 text-muted-foreground" />
      <div>
        <div className="metric-number text-xl font-semibold">{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </div>
    </div>
  )
}

function AccessoryThumb({ accessory }: { accessory: Accessory }) {
  if (accessory.imagePath) {
    return (
      <span className="flex h-9 w-9 shrink-0 overflow-hidden rounded-md border border-border/80 bg-muted/30">
        <Image src={`/api/accessories/${accessory.id}/image`} alt="" width={36} height={36} unoptimized className="h-full w-full object-cover" />
      </span>
    )
  }

  return <CategoryIcon icon={accessory.accessoryCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={accessoryCategoryName(accessory)} className="h-9 w-9" />
}

function Pagination({ page, totalPages, total, onPageChange, disabled = false }: { page: number; totalPages: number; total: number; onPageChange: (page: number) => void; disabled?: boolean }) {
  return <SharedPagination page={page} pageCount={totalPages} totalItems={total} pageSize={PAGE_SIZE} itemLabel="items" onPageChange={onPageChange} disabled={disabled} />
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
    </div>
  )
}
