'use client'


import React, { Suspense, useDeferredValue, useEffect, useState, useRef, useMemo, useCallback } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  ClockCounterClockwise,
  DownloadSimple,
  ArrowCounterClockwise,
  FloppyDisk,
  MagnifyingGlass,
  Package,
  PencilSimple,
  Plus,
  Trash,
  UserPlus,
  X,
} from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { EquipmentNotes } from '@/components/equipment/equipment-notes'
import { useCostSettings } from '@/lib/hooks/use-cost-settings'
import { searchPlaceholder } from '@/lib/search-contracts'
import { EquipmentMaintenancePanel } from '@/components/equipment/equipment-maintenance-panel'
import { useRouter } from 'next/navigation'
import { EquipmentHistoryModal } from '@/components/equipment/equipment-history-modal'
import { useActionDialogs } from '@/components/providers/action-dialogs-provider'
import { CopyButton } from '@/components/ui/copy-button'
import { AssetTagField } from '@/components/inventory/asset-tag-field'
import { useQuery } from '@tanstack/react-query'
import { AssignEquipmentToOfficeDialog } from '@/components/dialogs/assign-equipment-to-office-dialog'
import { useUrlParams } from '@/lib/url-params'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { DetailPill, type DetailPillVariant } from '@/components/ui/detail-pill'
import {
  formatEquipmentStatusLabel,
  getEffectiveEquipmentStatus,
  shouldDisplayImei,
  shouldDisplaySerialNumber,
} from '@/lib/equipment-display'
import { CategoryIcon } from '@/components/categories/category-icon'
import { defaultCategoryIconKey } from '@/lib/category-icons'
import { cn } from '@/lib/utils'
import { StockDistribution } from '@/components/inventory/stock-distribution'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { AssetIdentifiersViewButton } from '@/components/history/equipment-identity-tooltip'
import { SmartEmployeeLookup } from '@/components/ui/smart-employee-lookup'

const EquipmentCatalogSettings = dynamic(() => import('@/app/(dashboard)/manage/custom-equipment/page'), { ssr: false })

interface Equipment {
  id: string
  equipmentType: {
    id: string
    name: string
    category: string
    isCustom: boolean
    imagePath?: string | null
    imageFileName?: string | null
    imageMimeType?: string | null
    equipmentCategory?: {
      id: string
      name: string
      requiresSerialNumber: boolean
      requiresImei: boolean
      iconType?: 'POOL' | 'CUSTOM_SVG'
      iconKey?: string | null
      iconSvg?: string | null
    } | null
  }
  assetTag: string | null
  publicQrToken: string | null
  serialNumber: string | null
  imei: string | null
  status: string
  lifecycleStage: string
  lifecycleStartDate: string | null
  supplier?: string | null
  purchaseCost?: number | null
  currency?: string | null
  invoices?: Array<{ id: string; fileName: string; fileSize: number; mimeType: string; createdAt: string }>
  office: { id: string; name: string }
  cpu: string | null
  ram: string | null
  storage: string | null
  gpu: string | null
  customCpu: string | null
  customRam: string | null
  customStorage: string | null
  customGpu: string | null
  createdAt: string
  assignments: Array<{
    id: string
    employee: { id: string; name: string; endDate?: string | null }
  }>
  officeAssignment?: {
    id: string
    office: { id: string; name: string }
    assignedDate: string
  } | null
}

interface Office {
  id: string
  name: string
}

interface EquipmentType {
  id: string
  name: string
  category: string
  isCustom: boolean
  defaultCpu: string | null
  defaultRam: string | null
  defaultStorage: string | null
  defaultGpu: string | null
}

interface EquipmentStats {
  total: number
  inStock: number
  assigned: number
  transferred: number
  recovered: number
  retired: number
  officeEquipment: number
  officeName?: string
}

interface EquipmentGroup {
  equipmentTypeId: string
  equipmentTypeName: string
  equipmentTypeCategory: string
  status: string
  items: Equipment[]
  quantity: number
  specsDisplay: string // Display string for specs (e.g., "Ultra 7/32/512/Integrated")
  specsKey?: string
  equipmentType?: Equipment['equipmentType']
  statusCounts?: Record<string, number>
}

interface EquipmentPageResponse {
  equipment: Equipment[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
}

interface EquipmentProductsResponse {
  products: Array<{
    key: string
    equipmentType: Equipment['equipmentType']
    specsKey: string
    specsDisplay: string
    quantity: number
    statusCounts: Record<string, number>
  }>
  total: number
}

type EquipmentSortKey = 'type' | 'category' | 'status' | 'office' | 'serial' | 'assignee' | 'created'
type SortDirection = 'asc' | 'desc'

interface EquipmentFilters {
  equipment: string
  category: string
  status: string
  office: string
  serialImei: string
  assignedTo: string
  specs: string
}

const EQUIPMENT_STATUS_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'IN_STOCK', label: 'In Stock' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'NEEDS_RETRIEVAL', label: 'Needs Retrieval' },
  { value: 'IN_REPAIR', label: 'In Repair' },
  { value: 'RECOVERED', label: 'Recovered' },
  { value: 'RETIRED', label: 'Retired' },
  { value: 'OFFICE_EQUIPMENT', label: 'Office Equipment' },
] as const

const LIFECYCLE_STAGE_OPTIONS = [
  'ORDERED',
  'RECEIVED',
  'IN_PREP',
  'READY',
  'ASSIGNED',
  'IN_REPAIR',
  'LOST',
  'STOLEN',
  'RETIRED',
  'DISPOSED',
] as const

const EQUIPMENT_DATE_FORMATTER = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
})

const emptyEquipmentFilters: EquipmentFilters = {
  equipment: '',
  category: '',
  status: 'ALL',
  office: '',
  serialImei: '',
  assignedTo: '',
  specs: '',
}

const matchesTextFilter = (value: string | null | undefined, filter: string) => {
  const query = filter.trim().toLowerCase()
  if (!query) return true
  return String(value || '').toLowerCase().includes(query)
}

const getSpecsEntries = (eq: Equipment): Array<[string, string]> => {
  const entries: Array<[string, string]> = []

  if (eq.equipmentType.isCustom) {
    if (eq.customCpu) entries.push(['CPU', eq.customCpu])
    if (eq.customRam) entries.push(['RAM', eq.customRam])
    if (eq.customStorage) entries.push(['Storage', eq.customStorage])
    if (eq.customGpu) entries.push(['GPU', eq.customGpu])
  } else if (eq.equipmentType.category === 'Laptops' || eq.equipmentType.category === 'Laptop' || eq.equipmentType.category === 'Workstations' || eq.equipmentType.category === 'Workstation') {
    if (eq.cpu) entries.push(['CPU', eq.cpu])
    if (eq.ram) entries.push(['RAM', eq.ram])
    if (eq.storage) entries.push(['Storage', eq.storage])
    if (eq.gpu) entries.push(['GPU', eq.gpu])
  } else if (eq.equipmentType.category === 'Phones' || eq.equipmentType.category === 'Phone') {
    const storage = eq.storage || eq.customStorage
    if (storage) entries.push(['Storage', storage])
  }

  return entries
}

const getSpecsDisplay = (eq: Equipment): string => {
  return getSpecsEntries(eq).map(([, value]) => value).join('/')
}

const isCustomPcBuild = (eq: Equipment): boolean =>
  eq.equipmentType.name.trim().replace(/\s+/g, ' ').toUpperCase() === 'CUSTOM PC BUILD'

const isCustomPcBuildName = (name: string): boolean =>
  name.trim().replace(/\s+/g, ' ').toUpperCase() === 'CUSTOM PC BUILD'

const getGroupKey = (eq: Equipment, status: string): string => {
  const specsKey = getSpecsDisplay(eq)
  return `${eq.equipmentType.id}-${status === 'OFFICE_EQUIPMENT' ? 'OFFICE_EQUIPMENT' : eq.status}-${specsKey}`
}

const getEquipmentStatusPill = (status: string): { label: string; variant: DetailPillVariant } => {
  const statusConfig: Record<string, { label: string; variant: DetailPillVariant }> = {
    IN_STOCK: { label: 'In Stock', variant: 'success' },
    ASSIGNED: { label: 'Assigned', variant: 'info' },
    TRANSFERRED: { label: 'Needs Retrieval', variant: 'warning' },
    NEEDS_RETRIEVAL: { label: 'Needs Retrieval', variant: 'warning' },
    IN_REPAIR: { label: 'In Repair', variant: 'warning' },
    RECOVERED: { label: 'Recovered', variant: 'warning' },
    RETIRED: { label: 'Retired', variant: 'neutral' },
    OFFICE_EQUIPMENT: { label: 'Office Equipment', variant: 'emphasis' },
  }
  return statusConfig[status] || { label: formatEquipmentStatusLabel(status), variant: 'neutral' }
}

const getStatusBadge = (status: string) => {
  const config = getEquipmentStatusPill(status)
  return (
    <DetailPill variant={config.variant} className="gap-1.5 py-1">
      {config.label}
    </DetailPill>
  )
}

const formatLifecycleStage = (stage: string | null | undefined) => {
  return stage ? stage.replace(/_/g, ' ') : '-'
}

const formatEquipmentDate = (value: string | Date | null | undefined) => {
  if (!value) return '-'
  return EQUIPMENT_DATE_FORMATTER.format(new Date(value))
}

const getEquipmentLifecycleEndDate = (value: string | Date | null | undefined) => {
  if (!value) return null
  const lifecycleEnd = new Date(value)
  if (Number.isNaN(lifecycleEnd.getTime())) return null
  lifecycleEnd.setUTCFullYear(lifecycleEnd.getUTCFullYear() + 4)
  return lifecycleEnd
}

const getEquipmentThumb = (equipmentType: Equipment['equipmentType'], className = 'h-8 w-8') => {
  if (equipmentType.imagePath) {
    return (
      <span className={`${className} inline-flex shrink-0 overflow-hidden rounded-md border border-border/70 bg-muted/35`}>
        <Image src={`/api/equipment-types/${equipmentType.id}/image`} alt="" width={32} height={32} unoptimized className="h-full w-full object-cover" />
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

const formatSpecs = (eq: Equipment): string => {
  const specs = getSpecsDisplay(eq)
  return specs || '-'
}

function EquipmentProductSpecsPopover({ equipment }: { equipment: Equipment }) {
  const [open, setOpen] = useState(false)
  const contentId = React.useId()
  const entries = getSpecsEntries(equipment)

  if (entries.length === 0) {
    return <span className="text-xs text-muted-foreground">Not applied</span>
  }

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            aria-expanded={open}
            aria-controls={contentId}
            onClick={(event) => {
              event.stopPropagation()
              setOpen((current) => !current)
            }}
          >
            View
            <span className="sr-only"> specifications for {equipment.equipmentType.name}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent
          id={contentId}
          aria-label="Equipment specifications"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={16}
          className="z-[10050] w-72 rounded-lg p-3"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="mb-2 text-xs font-semibold">Applied specifications</div>
          <div className="space-y-2">
            {entries.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 border-t border-border/60 pt-2 text-xs first:border-0 first:pt-0">
                <span className="text-muted-foreground">{label}</span>
                <span className="break-words font-medium">{value}</span>
              </div>
            ))}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

function EquipmentIdentityDetailsTooltip({ equipment }: { equipment: Equipment }) {
  return (
    <AssetIdentifiersViewButton
      name={equipment.equipmentType.name}
      identifiers={{ assetTag: equipment.assetTag, serialNumber: equipment.serialNumber, imei: equipment.imei }}
    />
  )
}

async function fetchEquipmentPage(params: URLSearchParams): Promise<EquipmentPageResponse> {
  const response = await fetch(`/api/equipment?${params.toString()}`)
  if (!response.ok) throw new Error('Failed to fetch equipment')
  return response.json()
}

async function fetchEquipmentProducts(params: URLSearchParams): Promise<EquipmentProductsResponse> {
  const response = await fetch(`/api/equipment/products?${params.toString()}`)
  if (!response.ok) throw new Error('Failed to fetch equipment products')
  return response.json()
}

function useInventoryEquipmentPageContent() {
  const costSettings = useCostSettings()
  const router = useRouter()
  const searchParams = useSearchParams()
  const urlParams = useUrlParams()
  const toast = useToast()
  const { openAssignEquipmentDialog, openRecoverDialog, openAddEquipmentDialog } = useActionDialogs()
  // Support both 'office' (new) and 'officeId' (backward compatibility)
  const [selectedOfficeId, setSelectedOfficeId] = useState<string>(() => searchParams.get('office') || searchParams.get('officeId') || '')
  const [selectedStatus, setSelectedStatus] = useState<string>(() => searchParams.get('status') || 'ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const [equipmentFilters, setEquipmentFilters] = useState<EquipmentFilters>({
    ...emptyEquipmentFilters,
    status: searchParams.get('status') || 'ALL',
  })
  const [sortKey, setSortKey] = useState<EquipmentSortKey>('created')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [currentPage, setCurrentPage] = useState(1)
  const [inventoryView, setInventoryView] = useState<'products' | 'units'>('products')
  const equipmentPageSize = DEFAULT_PAGE_SIZE

  const commonEquipmentParams = useMemo(() => {
    const params = new URLSearchParams()
    if (selectedOfficeId) params.set('officeId', selectedOfficeId)
    if (deferredSearchQuery.trim()) params.set('search', deferredSearchQuery.trim())
    if (equipmentFilters.equipment) params.set('equipmentTypeId', equipmentFilters.equipment)
    if (equipmentFilters.category) params.set('category', equipmentFilters.category)
    if (equipmentFilters.status && equipmentFilters.status !== 'ALL') params.set('status', equipmentFilters.status)
    if (equipmentFilters.office) params.set('officeName', equipmentFilters.office)
    if (equipmentFilters.assignedTo) params.set('assignedTo', equipmentFilters.assignedTo)
    if (equipmentFilters.specs) params.set('specsKey', equipmentFilters.specs)
    return params
  }, [deferredSearchQuery, equipmentFilters, selectedOfficeId])

  const productQuery = useQuery<EquipmentProductsResponse>({
    queryKey: ['equipment', 'inventory', 'products', commonEquipmentParams.toString()],
    queryFn: () => fetchEquipmentProducts(commonEquipmentParams),
    enabled: inventoryView === 'products',
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  })

  const unitParams = useMemo(() => {
    const params = new URLSearchParams(commonEquipmentParams)
    params.set('page', String(currentPage))
    params.set('limit', String(equipmentPageSize))
    params.set('sort', sortKey)
    params.set('direction', sortDirection)
    return params
  }, [commonEquipmentParams, currentPage, equipmentPageSize, sortDirection, sortKey])

  const unitQuery = useQuery<EquipmentPageResponse>({
    queryKey: ['equipment', 'inventory', 'units', unitParams.toString()],
    queryFn: () => fetchEquipmentPage(unitParams),
    enabled: inventoryView === 'units',
    placeholderData: (previous) => previous,
    staleTime: 30_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  })
  const equipment = unitQuery.data?.equipment || []
  const loading = inventoryView === 'products' ? productQuery.isLoading : unitQuery.isLoading
  const [catalogSettingsOpen, setCatalogSettingsOpen] = useState(false)
  const { data: offices = [], refetch: refetchOffices } = useQuery<Office[]>({
    queryKey: ['offices'],
    queryFn: async () => {
      try {
        const res = await fetch('/api/offices')
        if (!res.ok) {
          throw new Error('Failed to fetch offices')
        }
        const data = await res.json()
        return Array.isArray(data) ? data : []
      } catch (error) {
        console.error('Failed to fetch offices:', error)
        toast.showError('Failed to load offices')
        return []
      }
    },
  })
  const { data: stats = null, refetch: refetchStats } = useQuery<EquipmentStats | null>({
    queryKey: ['equipment', 'stats', selectedOfficeId],
    queryFn: async () => {
      const url = selectedOfficeId 
        ? `/api/equipment/stats?officeId=${selectedOfficeId}`
        : '/api/equipment/stats'

      const res = await fetch(url)
      if (!res.ok) {
        throw new Error('Failed to fetch statistics')
      }

      const data = await res.json()
      if (selectedOfficeId && data.officeId) {
        return {
          total: data.total,
          inStock: data.inStock,
          assigned: data.assigned,
          transferred: data.transferred,
          recovered: data.recovered,
          retired: data.retired || 0,
          officeEquipment: data.officeEquipment || 0,
          officeName: data.officeName,
        }
      }
      if (data.summary) {
        return {
          total: data.summary.total,
          inStock: data.summary.inStock,
          assigned: data.summary.assigned,
          transferred: data.summary.transferred,
          recovered: data.summary.recovered,
          retired: data.summary.retired || 0,
          officeEquipment: data.summary.officeEquipment || 0,
        }
      }
      return null
    },
  })
  const [selectedGroupOverride, setSelectedGroup] = useState<EquipmentGroup | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingEquipment, setEditingEquipment] = useState<Equipment | null>(null)
  const [editingEquipmentType, setEditingEquipmentType] = useState<EquipmentType | null>(null)
  const [equipmentTypeImageFile, setEquipmentTypeImageFile] = useState<File | null>(null)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [editFormData, setEditFormData] = useState({
    assetTag: '',
    serialNumber: '',
    imei: '',
    officeId: '',
    status: '',
    lifecycleStage: 'READY',
    statusReason: '',
    lifecycleStartDate: '',
    cpu: '',
    ram: '',
    storage: '',
    gpu: '',
    customCpu: '',
    customRam: '',
    customStorage: '',
    customGpu: '',
  })
  const [saving, setSaving] = useState(false)
  const [historyModalOpen, setHistoryModalOpen] = useState(false)
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null)
  const [modalSpecFilters, setModalSpecFilters] = useState({
    cpu: '',
    ram: '',
    storage: '',
    gpu: '',
  })
  const [groupUnitFilters, setGroupUnitFilters] = useState({ status: '', office: '', assetTag: '', serial: '', assignee: '' })
  const [groupUnitPage, setGroupUnitPage] = useState(1)
  const [assignOfficeDialogOpen, setAssignOfficeDialogOpen] = useState(false)
  const [transfersMap, setTransfersMap] = useState<Map<string, { fromEmployee: { id: string; name: string }; toEmployee: { id: string; name: string } }>>(new Map())
  const [recoveriesMap, setRecoveriesMap] = useState<Map<string, { fromEmployee: { id: string; name: string } | null; recoveredBy: { id: string; name: string } | null }>>(new Map())
  const [loadingTransfers, setLoadingTransfers] = useState(false)
  const [loadingRecoveries, setLoadingRecoveries] = useState(false)
  const equipmentIdFromUrl = searchParams.get('equipmentId') || searchParams.get('id')
  const assetTagFromUrl = searchParams.get('assetTag')
  const hasEquipmentDetailSelection = Boolean(equipmentIdFromUrl || assetTagFromUrl)
  const equipmentDetailQuery = useQuery<Equipment | null>({
    queryKey: ['equipment', 'detail', equipmentIdFromUrl || assetTagFromUrl],
    enabled: hasEquipmentDetailSelection,
    queryFn: async () => {
      if (equipmentIdFromUrl) {
        const response = await fetch(`/api/equipment/${encodeURIComponent(equipmentIdFromUrl)}`)
        if (!response.ok) return null
        return response.json()
      }
      const params = new URLSearchParams({ page: '1', limit: '1', assetTag: assetTagFromUrl || '' })
      const result = await fetchEquipmentPage(params)
      return result.equipment[0] || null
    },
    staleTime: 30_000,
  })
  // React Query retains the previous successful response after a query becomes disabled.
  // Never let retained data keep the detail panel open after its URL selection is cleared.
  const selectedEquipmentDetail = hasEquipmentDetailSelection ? equipmentDetailQuery.data || null : null

  const fetchOffices = useCallback(() => {
    void refetchOffices()
  }, [refetchOffices])

  const fetchStats = useCallback(() => {
    void refetchStats()
  }, [refetchStats])

  const fetchEquipment = useCallback(async () => {
    await Promise.all([
      productQuery.refetch(),
      unitQuery.refetch(),
      equipmentDetailQuery.refetch(),
    ])
  }, [equipmentDetailQuery, productQuery, unitQuery])

  // Listen for equipment changes
  useEffect(() => {
    const handleEquipmentChange = () => {
      // Refresh equipment list when equipment is added/recovered/transferred
      fetchEquipment()
      fetchStats()
    }

    window.addEventListener('equipmentChanged', handleEquipmentChange)

    return () => {
      window.removeEventListener('equipmentChanged', handleEquipmentChange)
    }
  }, [fetchEquipment, fetchStats, selectedOfficeId])

  // Update URL when office or status changes
  useEffect(() => {
    urlParams.updateUrl({
      office: selectedOfficeId || null,
      officeId: null, // Remove old parameter if present
      status: selectedStatus !== 'ALL' ? selectedStatus : null,
    })
  }, [selectedOfficeId, selectedStatus, urlParams])
  
  // Listen for offices changes to update dropdowns
  useEffect(() => {
    const handleOfficesChange = () => {
      fetchOffices()
    }

    window.addEventListener('officesChanged', handleOfficesChange)

    return () => {
      window.removeEventListener('officesChanged', handleOfficesChange)
    }
  }, [fetchOffices])

  const clearEquipmentDetailUrl = useCallback(() => {
    const params = new URLSearchParams(searchParams.toString())
    params.delete('equipmentId')
    params.delete('id')
    params.delete('assetTag')
    params.delete('panel')
    const query = params.toString()
    router.replace(query ? `/inventory/equipment?${query}` : '/inventory/equipment', { scroll: false })
  }, [router, searchParams])

  const openEquipmentDetail = useCallback((item: Equipment) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('equipmentId', item.id)
    params.set('panel', 'detail')
    params.delete('id')
    params.delete('assetTag')
    router.replace(`/inventory/equipment?${params.toString()}`, { scroll: false })
  }, [router, searchParams])

  const productGroups = useMemo<EquipmentGroup[]>(() => (
    productQuery.data?.products.map((product) => ({
      equipmentTypeId: product.equipmentType.id,
      equipmentTypeName: product.equipmentType.name,
      equipmentTypeCategory: product.equipmentType.category,
      equipmentType: product.equipmentType,
      status: 'ALL',
      items: [],
      quantity: product.quantity,
      specsDisplay: product.specsDisplay,
      specsKey: product.specsKey,
      statusCounts: product.statusCounts,
    })) || []
  ), [productQuery.data?.products])

  const groupTypeIdFromUrl = searchParams.get('groupTypeId')
  const selectedGroupFromUrl = useMemo(() => {
    if (!groupTypeIdFromUrl || productGroups.length === 0) {
      return null
    }

    return productGroups.find((group) => group.equipmentTypeId === groupTypeIdFromUrl) || null
  }, [groupTypeIdFromUrl, productGroups])
  const selectedGroupBase = selectedGroupOverride ?? selectedGroupFromUrl
  const detailsDialogOpen = dialogOpen || Boolean(selectedGroupFromUrl)
  const groupUnitParams = useMemo(() => {
    if (!selectedGroupBase) return null
    const params = new URLSearchParams(commonEquipmentParams)
    params.set('equipmentTypeId', selectedGroupBase.equipmentTypeId)
    if (selectedGroupBase.specsKey) params.set('specsKey', selectedGroupBase.specsKey)
    params.set('page', String(groupUnitPage))
    params.set('limit', String(DEFAULT_PAGE_SIZE))
    if (groupUnitFilters.status && groupUnitFilters.status !== 'ALL') params.set('status', groupUnitFilters.status)
    if (groupUnitFilters.office) params.set('officeName', groupUnitFilters.office)
    if (groupUnitFilters.assetTag) params.set('assetTag', groupUnitFilters.assetTag)
    if (groupUnitFilters.serial) params.set('serialImei', groupUnitFilters.serial)
    if (groupUnitFilters.assignee) params.set('assignedTo', groupUnitFilters.assignee)
    return params
  }, [commonEquipmentParams, groupUnitFilters, groupUnitPage, selectedGroupBase])
  const groupUnitQuery = useQuery<EquipmentPageResponse>({
    queryKey: ['equipment', 'product-units', groupUnitParams?.toString()],
    queryFn: () => fetchEquipmentPage(groupUnitParams!),
    enabled: detailsDialogOpen && Boolean(groupUnitParams),
    placeholderData: (previous) => previous,
    staleTime: 30_000,
  })
  const selectedGroup = useMemo(() => selectedGroupBase ? {
    ...selectedGroupBase,
    items: groupUnitQuery.data?.equipment || [],
  } : null, [groupUnitQuery.data?.equipment, selectedGroupBase])

  const handleDetailsDialogOpenChange = (open: boolean) => {
    setDialogOpen(open)
    if (!open) {
      setSelectedGroup(null)
      setModalSpecFilters({ cpu: '', ram: '', storage: '', gpu: '' }) // Reset filters when closing
      setGroupUnitFilters({ status: '', office: '', assetTag: '', serial: '', assignee: '' })
      setGroupUnitPage(1)
      setTransfersMap(new Map()) // Clear transfers map
      setRecoveriesMap(new Map()) // Clear recoveries map

      if (groupTypeIdFromUrl) {
        const newParams = new URLSearchParams(searchParams.toString())
        newParams.delete('groupTypeId')
        // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- This only clears a consumed modal-opening query param when the modal closes.
        router.replace(`/inventory/equipment?${newParams.toString()}`, { scroll: false })
      }
    }
  }

  const handleGroupClick = (group: EquipmentGroup) => {
    setSelectedGroup(group)
    setModalSpecFilters({ cpu: '', ram: '', storage: '', gpu: '' }) // Reset filters when opening modal
    setGroupUnitFilters({ status: '', office: '', assetTag: '', serial: '', assignee: '' })
    setGroupUnitPage(1)
    setDialogOpen(true)
  }

  const fetchTransfersForGroup = async (items: Equipment[]) => {
    setLoadingTransfers(true)
    try {
      const equipmentIds = items.map(item => item.id)
      const transfersMap = new Map<string, { fromEmployee: { id: string; name: string }; toEmployee: { id: string; name: string } }>()
      
      // Fetch transfers for all equipment items
      const transferEntries = await Promise.all(
        equipmentIds.map((equipmentId) =>
          fetch(`/api/transfers?equipmentId=${equipmentId}`)
            .then((res) => {
              if (!res.ok) return null
              return res.json()
            })
            .then((transfers) => {
              if (!transfers || transfers.length === 0) return null
              const latestTransfer = transfers[0] // Already sorted by transferDate desc
              return {
                equipmentId,
                fromEmployee: {
                  id: latestTransfer.fromEmployee.id,
                  name: latestTransfer.fromEmployee.name,
                },
                toEmployee: {
                  id: latestTransfer.toEmployee.id,
                  name: latestTransfer.toEmployee.name,
                },
              }
            })
            .catch((error) => {
              console.error(`Failed to fetch transfers for equipment ${equipmentId}:`, error)
              return null
            })
        )
      )
      transferEntries.forEach((transfer) => {
        if (transfer) {
          transfersMap.set(transfer.equipmentId, {
            fromEmployee: transfer.fromEmployee,
            toEmployee: transfer.toEmployee,
          })
        }
      })
      setTransfersMap(transfersMap)
    } catch (error) {
      console.error('Failed to fetch transfers:', error)
    } finally {
      setLoadingTransfers(false)
    }
  }

  const fetchRecoveriesForGroup = async (items: Equipment[]) => {
    setLoadingRecoveries(true)
    try {
      const equipmentIds = items.map(item => item.id)
      const equipmentIdSet = new Set(equipmentIds)
      const recoveriesMap = new Map<string, { fromEmployee: { id: string; name: string } | null; recoveredBy: { id: string; name: string } | null }>()
      
      // Fetch all recovery audit logs at once
      const res = await fetch(`/api/audit?entity=Equipment&action=RECOVER&entityIds=${encodeURIComponent(Array.from(equipmentIdSet).join(','))}&limit=${Math.max(1, equipmentIdSet.size)}&enriched=true`)
      if (res.ok) {
        const data = await res.json()
        const logs = data.logs || []
        
        // Filter logs for our equipment IDs and get the most recent recovery for each
        const equipmentRecoveries = new Map<string, any>()
        logs.forEach((log: any) => {
          if (log.entityId && equipmentIdSet.has(log.entityId)) {
            const existing = equipmentRecoveries.get(log.entityId)
            if (!existing || new Date(log.createdAt) > new Date(existing.createdAt)) {
              equipmentRecoveries.set(log.entityId, log)
            }
          }
        })
        
        // Extract employee IDs to fetch
        const employeeIds = new Set<string>()
        equipmentRecoveries.forEach((log) => {
          try {
            const details = log.details ? (typeof log.details === 'string' ? JSON.parse(log.details) : log.details) : {}
            if (details.fromEmployeeId) {
              employeeIds.add(details.fromEmployeeId)
            }
          } catch (e) {
            // Skip invalid JSON
          }
        })
        
        // Fetch all employees at once
        const employeeMap = new Map<string, { id: string; name: string }>()
        if (employeeIds.size > 0) {
          try {
            const empRes = await fetch(`/api/lookups/employees?type=all&ids=${encodeURIComponent(Array.from(employeeIds).join(','))}`)
            if (empRes.ok) {
              const payload = await empRes.json()
              const employees = payload.items || []
              employees.forEach((emp: any) => {
                if (employeeIds.has(emp.id)) {
                  employeeMap.set(emp.id, { id: emp.id, name: emp.label })
                }
              })
            }
          } catch (error) {
            console.error('Failed to fetch employees:', error)
          }
        }
        
        // Build recoveries map
        equipmentRecoveries.forEach((log, equipmentId) => {
          try {
            const details = log.details ? (typeof log.details === 'string' ? JSON.parse(log.details) : log.details) : {}
            const fromEmployee = details.fromEmployeeId && employeeMap.has(details.fromEmployeeId)
              ? employeeMap.get(details.fromEmployeeId)!
              : null
            const recoveredBy = log.user ? { id: log.user.id || '', name: log.user.name || log.user.username || 'Unknown' } : null
            recoveriesMap.set(equipmentId, { fromEmployee, recoveredBy })
          } catch (e) {
            // Skip invalid JSON
          }
        })
      }
      
      setRecoveriesMap(recoveriesMap)
    } catch (error) {
      console.error('Failed to fetch recoveries:', error)
    } finally {
      setLoadingRecoveries(false)
    }
  }

  // Get unique spec values from the selected group's items
  const getAvailableSpecs = useCallback((type: 'CPU' | 'RAM' | 'STORAGE' | 'GPU'): string[] => {
    if (!selectedGroup) return []
    const specs = new Set<string>()
    selectedGroup.items.forEach(item => {
      let value: string | null = null
      if (type === 'CPU') {
        value = item.cpu || item.customCpu
      } else if (type === 'RAM') {
        value = item.ram || item.customRam
      } else if (type === 'STORAGE') {
        value = item.storage || item.customStorage
      } else if (type === 'GPU') {
        value = item.gpu || item.customGpu
      }
      if (value && value.trim()) {
        specs.add(value.trim())
      }
    })
    return Array.from(specs).sort()
  }, [selectedGroup]) // eslint-disable-line react-doctor/exhaustive-deps

  // Check which specific specs have multiple different values (need filtering)
  // Only show filters if there are 2+ different values for that spec type
  const availableSpecTypes = useMemo(() => {
    if (!selectedGroup) return { cpu: false, ram: false, storage: false, gpu: false }
    const cpuSpecs = getAvailableSpecs('CPU')
    const ramSpecs = getAvailableSpecs('RAM')
    const storageSpecs = getAvailableSpecs('STORAGE')
    const gpuSpecs = getAvailableSpecs('GPU')
    return { 
      cpu: cpuSpecs.length > 1, 
      ram: ramSpecs.length > 1, 
      storage: storageSpecs.length > 1, 
      gpu: gpuSpecs.length > 1 
    }
  }, [selectedGroup, getAvailableSpecs]) // eslint-disable-line react-doctor/exhaustive-deps

  const hasAnySpecs = useMemo(() => {
    return availableSpecTypes.cpu || availableSpecTypes.ram || availableSpecTypes.storage || availableSpecTypes.gpu
  }, [availableSpecTypes])

  // Filter items in the modal based on selected specs
  const filteredModalItems = useMemo(() => {
    if (!selectedGroup) return []
    return selectedGroup.items
  }, [selectedGroup])

  const groupUnitTotal = groupUnitQuery.data?.pagination.total || selectedGroup?.quantity || 0
  const groupUnitPageCount = Math.max(1, groupUnitQuery.data?.pagination.totalPages || 1)
  const activeGroupUnitPage = Math.min(groupUnitPage, groupUnitPageCount)
  const paginatedModalItems = filteredModalItems

  const groupUnitFilterOptions = useMemo(() => {
    return {
      offices: offices.map((office) => office.name).sort((a, b) => a.localeCompare(b)),
    }
  }, [offices])

  const handleEdit = async (eq: Equipment) => {
    setEditingEquipment(eq)
    setEquipmentTypeImageFile(null)
    
    // Fetch the equipment type to check if it has predefined specs
    try {
      const res = await fetch(`/api/equipment-types/${eq.equipmentType.id}`)
      if (res.ok) {
        const equipmentType = await res.json()
        setEditingEquipmentType(equipmentType)
      } else {
        setEditingEquipmentType(null)
      }
    } catch (error) {
      console.error('Failed to fetch equipment type:', error)
      setEditingEquipmentType(null)
    }
    
    setEditFormData({
      assetTag: eq.assetTag || '',
      serialNumber: eq.serialNumber || '',
      imei: eq.imei || '',
      officeId: eq.office.id,
      status: eq.status,
      lifecycleStage: eq.lifecycleStage || 'READY',
      statusReason: '',
      lifecycleStartDate: eq.lifecycleStartDate ? new Date(eq.lifecycleStartDate).toISOString().split('T')[0] : '',
      cpu: eq.cpu || '',
      ram: eq.ram || '',
      storage: eq.storage || '',
      gpu: eq.gpu || '',
      customCpu: eq.customCpu || '',
      customRam: eq.customRam || '',
      customStorage: eq.customStorage || '',
      customGpu: eq.customGpu || '',
    })
    setEditDialogOpen(true)
  }

  const handleSaveEdit = async () => {
    if (!editingEquipment) return

    setSaving(true)
    try {
      const updateData: any = {}
      
      // Only include fields that have changed or are not empty
      if (editFormData.serialNumber !== (editingEquipment.serialNumber || '')) {
        updateData.serialNumber = editFormData.serialNumber || null
      }
      if (editFormData.assetTag !== (editingEquipment.assetTag || '')) {
        updateData.assetTag = editFormData.assetTag || null
      }
      if (editFormData.imei !== (editingEquipment.imei || '')) {
        updateData.imei = editFormData.imei || null
      }
      // Office changes should be done via Transfer Equipment, not Edit Equipment
      // Assignment, recovery, maintenance, and retirement workflows own status changes.
      // Generic equipment edits intentionally leave status untouched.
      if (editFormData.lifecycleStage !== (editingEquipment.lifecycleStage || 'READY')) {
        updateData.lifecycleStage = editFormData.lifecycleStage
      }
      if (editFormData.lifecycleStartDate) {
        updateData.lifecycleStartDate = editFormData.lifecycleStartDate
      } else if (editFormData.lifecycleStartDate === '' && editingEquipment.lifecycleStartDate) {
        updateData.lifecycleStartDate = null
      }
      
      // Handle specs based on equipment type
      // Skip updating specs if this is a Custom equipment type with predefined specs
      const hasPredefinedSpecs = editingEquipmentType && (
        editingEquipmentType.defaultCpu || 
        editingEquipmentType.defaultRam || 
        editingEquipmentType.defaultStorage || 
        editingEquipmentType.defaultGpu
      )
      
      const isCustom = editingEquipment.equipmentType.isCustom
      const category = editingEquipment.equipmentType.category
      
      if (isCustom && !hasPredefinedSpecs) {
        // Only allow editing specs if it's Custom but doesn't have predefined specs
        if (editFormData.customCpu !== (editingEquipment.customCpu || '')) {
          updateData.customCpu = editFormData.customCpu || null
        }
        if (editFormData.customRam !== (editingEquipment.customRam || '')) {
          updateData.customRam = editFormData.customRam || null
        }
        if (editFormData.customStorage !== (editingEquipment.customStorage || '')) {
          updateData.customStorage = editFormData.customStorage || null
        }
        if (editFormData.customGpu !== (editingEquipment.customGpu || '')) {
          updateData.customGpu = editFormData.customGpu || null
        }
      } else if (category === 'Laptops' || category === 'Laptop' || category === 'Workstations' || category === 'Workstation') {
        if (editFormData.cpu !== (editingEquipment.cpu || '')) {
          updateData.cpu = editFormData.cpu || null
        }
        if (editFormData.ram !== (editingEquipment.ram || '')) {
          updateData.ram = editFormData.ram || null
        }
        if (editFormData.storage !== (editingEquipment.storage || '')) {
          updateData.storage = editFormData.storage || null
        }
        if (editFormData.gpu !== (editingEquipment.gpu || '')) {
          updateData.gpu = editFormData.gpu || null
        }
      }

      const res = await fetch(`/api/equipment/${editingEquipment.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updateData),
      })

      if (res.ok) {
        if (equipmentTypeImageFile) {
          const uploadData = new FormData()
          uploadData.append('image', equipmentTypeImageFile)
          const uploadResponse = await fetch(`/api/equipment-types/${editingEquipment.equipmentType.id}/image`, { method: 'POST', body: uploadData })
          const uploadPayload = await uploadResponse.json().catch(() => ({}))
          if (!uploadResponse.ok) throw new Error(uploadPayload.error || 'Equipment updated, but the product image could not be uploaded')
        }
        toast.showSuccess('Equipment updated successfully')
        setEditDialogOpen(false)
        setEditingEquipment(null)
        fetchEquipment()
        fetchStats()
        // Update selected group if item was in it
        if (selectedGroup) {
          const updatedItems = selectedGroup.items.map(item => 
            item.id === editingEquipment.id 
              ? { ...item, ...updateData }
              : item
          )
          setSelectedGroup({ ...selectedGroup, items: updatedItems })
        }
      } else {
        const errorData = await res.json()
        // Extract error message safely
        const errorMessage = typeof errorData.error === 'string' 
          ? errorData.error 
          : errorData.error?.message || 'Failed to update equipment'
        toast.showError(errorMessage)
      }
    } catch (error) {
      console.error('Failed to update equipment:', error)
      toast.showError('Failed to update equipment')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    toast.showConfirm(
      'Are you sure you want to delete this equipment? This action cannot be undone.',
      async () => {
        try {
          const res = await fetch(`/api/equipment/${id}`, { method: 'DELETE' })
          if (res.ok) {
            toast.showSuccess('Equipment deleted successfully')
            fetchEquipment()
            fetchStats()
            // Close dialog if the deleted item was in the selected group
            if (selectedGroup && selectedGroup.items.some(item => item.id === id)) {
              const updatedItems = selectedGroup.items.filter(item => item.id !== id)
              if (selectedGroup.quantity <= 1) {
                setDialogOpen(false)
                setSelectedGroup(null)
              } else {
                setSelectedGroup({ ...selectedGroup, items: updatedItems, quantity: selectedGroup.quantity - 1 })
              }
            }
          } else {
            const error = await res.json()
            toast.showError(error.error || 'Failed to delete equipment')
          }
        } catch (error) {
          console.error('Failed to delete equipment:', error)
          toast.showError('Failed to delete equipment')
        }
      }
    )
  }


  const selectedOffice = offices.find((o) => o.id === selectedOfficeId)
  const needsRetrievalCount = useMemo(
    () => stats?.transferred || 0,
    [stats?.transferred],
  )

  const getEquipmentOfficeName = useCallback((eq: Equipment) => {
    return eq.officeAssignment?.office?.name || eq.office?.name || '-'
  }, [])

  const getEquipmentAssignee = useCallback((eq: Equipment) => {
    const employeeNames = eq.assignments?.flatMap((assignment) => assignment.employee?.name ? [assignment.employee.name] : []) || []
    return employeeNames.length > 0 ? employeeNames.join(', ') : '-'
  }, [])

  const renderEquipmentAssignees = useCallback((eq: Equipment) => {
    const assignments = eq.assignments?.filter((assignment) => assignment.employee?.id) || []
    if (assignments.length === 0) return '-'

    return (
      <span className="inline-flex min-w-0 flex-wrap gap-x-1 gap-y-0.5">
        {assignments.map((assignment, index) => (
          <React.Fragment key={assignment.id || assignment.employee.id}>
            {index > 0 ? <span>,</span> : null}
            <Link
              href={`/employees/${assignment.employee.id}`}
              className="truncate text-primary hover:underline"
              onClick={(event) => event.stopPropagation()}
            >
              {assignment.employee.name}
            </Link>
          </React.Fragment>
        ))}
      </span>
    )
  }, [])

  const handleSort = (nextSortKey: EquipmentSortKey) => {
    setCurrentPage(1)
    if (sortKey === nextSortKey) {
      setSortDirection((direction) => (direction === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(nextSortKey)
    setSortDirection('asc')
  }

  const getSortIndicator = (key: EquipmentSortKey) => {
    if (sortKey !== key) return ''
    return sortDirection === 'asc' ? ' ↑' : ' ↓'
  }

  const filteredEquipment = equipment

  const equipmentFilterOptions = useMemo(() => {
    const equipmentMap = new Map<string, string>()
    const categorySet = new Set<string>()
    const specsMap = new Map<string, string>()

    for (const group of productGroups) {
      equipmentMap.set(group.equipmentTypeId, group.equipmentTypeName)
      categorySet.add(group.equipmentTypeCategory)
      if (group.specsKey && group.specsDisplay) specsMap.set(group.specsKey, group.specsDisplay)
    }

    const sorted = (values: Set<string>) => Array.from(values).filter(Boolean).sort((a, b) => a.localeCompare(b))
    return {
      equipment: Array.from(equipmentMap, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)),
      categories: sorted(categorySet),
      offices: offices.map((office) => office.name).sort((a, b) => a.localeCompare(b)),
      specs: Array.from(specsMap, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)),
    }
  }, [offices, productGroups])

  const equipmentTotalItems = unitQuery.data?.pagination.total || 0
  const equipmentTotalPages = Math.max(1, unitQuery.data?.pagination.totalPages || 1)
  const activeEquipmentPage = Math.min(currentPage, equipmentTotalPages)
  const paginatedEquipment = filteredEquipment

  const productTotalPages = Math.max(1, Math.ceil(productGroups.length / equipmentPageSize))
  const activeProductPage = Math.min(currentPage, productTotalPages)
  const paginatedProducts = productGroups.slice((activeProductPage - 1) * equipmentPageSize, activeProductPage * equipmentPageSize)

  const setEquipmentFilter = (key: keyof EquipmentFilters, value: string) => {
    setCurrentPage(1)
    setEquipmentFilters((filters) => ({ ...filters, [key]: value }))
    if (key === 'status') {
      setSelectedStatus(value)
    }
  }

  return (
    <div className="w-full space-y-5 md:space-y-6">
      {/* Compact Header with Office Selector */}
      <div className="border-b border-border/70 pb-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-primary/15 bg-primary/10 text-primary">
              <Package className="h-4 w-4" weight="fill" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Equipment inventory</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {selectedOffice ? selectedOffice.name : 'All offices'} asset groups and lifecycle state
              </p>
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* Compact Statistics Bar */}
      {stats && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/10 px-3 py-2.5 lg:gap-3 lg:px-4 lg:py-3">
            <Package className="h-4 w-4 text-primary" />
            <div>
              <div className="metric-number text-xl font-semibold lg:text-2xl">{stats.inStock}</div>
              <div className="text-xs text-muted-foreground">In Stock</div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-card px-3 py-2.5 lg:gap-3 lg:px-4 lg:py-3">
            <Package className="h-4 w-4 text-muted-foreground" />
            <div>
              <div className="metric-number text-xl font-semibold lg:text-2xl">{stats.assigned}</div>
              <div className="text-xs text-muted-foreground">Assigned</div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-card px-3 py-2.5 lg:gap-3 lg:px-4 lg:py-3">
            <Package className="h-4 w-4 text-muted-foreground" />
            <div>
              <div className="metric-number text-xl font-semibold lg:text-2xl">{needsRetrievalCount}</div>
              <div className="text-xs text-muted-foreground">Needs Retrieval</div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-card px-3 py-2.5 lg:gap-3 lg:px-4 lg:py-3">
            <Package className="h-4 w-4 text-muted-foreground" />
            <div>
              <div className="metric-number text-xl font-semibold lg:text-2xl">{stats.recovered}</div>
              <div className="text-xs text-muted-foreground">Recovered</div>
            </div>
          </div>
          <div className="col-span-2 flex items-center gap-2 rounded-lg border border-border/80 bg-card px-3 py-2.5 lg:col-span-1 lg:gap-3 lg:px-4 lg:py-3">
            <Package className="h-4 w-4 text-muted-foreground" />
            <div>
              <div className="metric-number text-xl font-semibold lg:text-2xl">{stats.retired || 0}</div>
              <div className="text-xs text-muted-foreground">Retired</div>
            </div>
          </div>
        </div>
      )}

      <section className="space-y-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{inventoryView === 'products' ? 'Products' : 'All units'}</h2>
            <p className="text-sm text-muted-foreground">
              {inventoryView === 'products' ? productGroups.length : equipmentTotalItems} result{(inventoryView === 'products' ? productGroups.length : equipmentTotalItems) === 1 ? '' : 's'} across {selectedOffice ? selectedOffice.name : 'all offices'}
            </p>
          </div>
          <div className="flex w-fit items-center gap-1 rounded-md border border-border/80 bg-muted/25 p-1">
            <Button size="sm" variant={inventoryView === 'products' ? 'default' : 'ghost'} onClick={() => { setInventoryView('products'); setCurrentPage(1) }}>Products</Button>
            <Button size="sm" variant={inventoryView === 'units' ? 'default' : 'ghost'} onClick={() => { setInventoryView('units'); setCurrentPage(1) }}>All Units</Button>
            <Button size="sm" variant="outline" onClick={() => setCatalogSettingsOpen(true)}>Catalog Settings</Button>
            <Button size="sm" className="bg-foreground text-background hover:bg-foreground/85" onClick={() => { clearEquipmentDetailUrl(); openAddEquipmentDialog() }}><Plus className="h-4 w-4" /> Add Equipment</Button>
          </div>
          {equipmentFilters.status === 'OFFICE_EQUIPMENT' && selectedOfficeId ? (
            <Button className="w-fit" onClick={() => setAssignOfficeDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              Assign to office
            </Button>
          ) : null}
        </div>

        <div className="grid gap-2 border-y border-border/70 bg-background py-3 md:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7">
          <div className="space-y-2">
            <Label>Search</Label>
            <div className="relative">
              <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(event) => {
                  setCurrentPage(1)
                  setSearchQuery(event.target.value)
                }}
                className="pl-9"
                placeholder={searchPlaceholder('equipment')}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Equipment</Label>
            <FilterDropdown
              ariaLabel="Filter equipment by equipment type"
              value={equipmentFilters.equipment}
              onChange={(value) => setEquipmentFilter('equipment', value)}
              options={[{ value: '', label: 'All equipment' }, ...equipmentFilterOptions.equipment]}
            />
          </div>
          <div className="space-y-2">
            <Label>Category</Label>
            <FilterDropdown ariaLabel="Filter equipment by category" value={equipmentFilters.category} onChange={(value) => setEquipmentFilter('category', value)} options={[{ value: '', label: 'All categories' }, ...equipmentFilterOptions.categories.map((value) => ({ value, label: value }))]} />
          </div>
          <div className="space-y-2">
            <Label>Status</Label>
            <FilterDropdown ariaLabel="Filter equipment by status" value={equipmentFilters.status} onChange={(value) => setEquipmentFilter('status', value)} options={EQUIPMENT_STATUS_FILTERS} />
          </div>
          <div className="space-y-2">
            <Label>Office</Label>
            <FilterDropdown ariaLabel="Filter equipment by office" value={equipmentFilters.office} onChange={(value) => setEquipmentFilter('office', value)} options={[{ value: '', label: 'All offices' }, ...equipmentFilterOptions.offices.map((value) => ({ value, label: value }))]} />
          </div>
          <div className="space-y-2">
            <Label>Assignee</Label>
            <SmartEmployeeLookup
              value={equipmentFilters.assignedTo}
              onChange={(employeeId) => setEquipmentFilter('assignedTo', employeeId)}
              context="equipment-assignee-filter"
              ariaLabel="Filter equipment by assignee"
              placeholder="All assignees"
              type="all"
              clearable
            />
          </div>
          <div className="space-y-2">
            <Label>Specs</Label>
            <FilterDropdown ariaLabel="Filter equipment by specs" value={equipmentFilters.specs} onChange={(value) => setEquipmentFilter('specs', value)} options={[{ value: '', label: 'All specs' }, ...equipmentFilterOptions.specs]} />
          </div>
          </div>

        <div>
          {inventoryView === 'products' ? (
            productGroups.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">{loading ? 'Loading equipment...' : 'No equipment products found.'}</div>
            ) : (
              <>
                <div className="overflow-x-auto border-y border-border/80">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead>Product / Model</TableHead>
                        <TableHead>Specs</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead className="min-w-[300px]">Total Units</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedProducts.map((group) => {
                        const statusCount = (status: string) => group.statusCounts?.[status] || 0
                        return (
                          <TableRow key={`${group.equipmentTypeId}-${group.specsKey || group.specsDisplay}`} className="cursor-pointer hover:bg-muted/45" onClick={() => handleGroupClick(group)}>
                            <TableCell className="font-medium"><div className="flex min-w-0 items-center gap-2">{group.equipmentType ? getEquipmentThumb(group.equipmentType, 'h-9 w-9') : null}<span className="truncate">{group.equipmentTypeName}</span></div></TableCell>
                            <TableCell>
                              {isCustomPcBuildName(group.equipmentTypeName) ? (
                                <span className="text-sm font-medium text-muted-foreground">Multiple</span>
                              ) : (
                                group.specsDisplay || '-'
                              )}
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">{group.equipmentTypeCategory}</TableCell>
                            <TableCell><StockDistribution label="units" total={group.quantity} segments={[
                              { label: 'In stock', value: statusCount('IN_STOCK'), color: 'bg-emerald-500' },
                              { label: 'Assigned', value: statusCount('ASSIGNED'), color: 'bg-blue-500' },
                              { label: 'Office equipment', value: statusCount('OFFICE_EQUIPMENT'), color: 'bg-violet-500' },
                              { label: 'Needs retrieval', value: statusCount('NEEDS_RETRIEVAL'), color: 'bg-amber-500' },
                              { label: 'In repair', value: statusCount('IN_REPAIR'), color: 'bg-orange-500' },
                              { label: 'Recovered', value: statusCount('RECOVERED'), color: 'bg-cyan-500' },
                              { label: 'Retired', value: statusCount('RETIRED'), color: 'bg-slate-500' },
                            ]} /></TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
                <SharedPagination page={activeProductPage} pageCount={productTotalPages} pageSize={equipmentPageSize} totalItems={productGroups.length} itemLabel="product configurations" onPageChange={setCurrentPage} className="mt-4" />
              </>
            )
          ) : loading ? (
            <div className="py-12 text-center text-muted-foreground">
              <Package className="mx-auto mb-3 h-12 w-12 opacity-50" />
              <p className="text-sm">Loading equipment...</p>
            </div>
          ) : filteredEquipment.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              <Package className="mx-auto mb-3 h-12 w-12 opacity-50" />
              <p className="text-sm">No equipment found</p>
            </div>
          ) : (
            <>
              <div className="space-y-2 md:hidden">
                {paginatedEquipment.map((eq) => (
                  <button
                    key={`${eq.id}-mobile`}
                    type="button"
                    onClick={() => openEquipmentDetail(eq)}
                    className="w-full rounded-lg border border-border/80 bg-background p-3 text-left shadow-sm transition hover:border-primary/35 hover:bg-accent/30"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-2">
                          {getEquipmentThumb(eq.equipmentType, 'h-7 w-7')}
                          <span className="truncate text-sm font-semibold">{eq.equipmentType.name}</span>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {eq.equipmentType.category} · {getEquipmentOfficeName(eq)}
                        </div>
                      </div>
                      {getStatusBadge(getEffectiveEquipmentStatus(eq))}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-3 text-xs">
                      <div>
                        <div className="text-muted-foreground">Serial / IMEI</div>
                        <div className="truncate font-medium">{eq.serialNumber || eq.imei || '-'}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Assigned to</div>
                        <div className="truncate font-medium">{getEquipmentAssignee(eq)}</div>
                      </div>
                      <div className="col-span-2">
                        <div className="text-muted-foreground">Specs</div>
                        <div className="font-medium"><EquipmentProductSpecsPopover equipment={eq} /></div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              <div className="hidden overflow-x-auto border-y border-border/80 md:block">
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="w-[16%]">
                        <button type="button" onClick={() => handleSort('type')} className="text-xs font-semibold">
                          Equipment{getSortIndicator('type')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[11%]">
                        <button type="button" onClick={() => handleSort('category')} className="text-xs font-semibold">
                          Category{getSortIndicator('category')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[10%]">
                        <button type="button" onClick={() => handleSort('status')} className="text-xs font-semibold">
                          Status{getSortIndicator('status')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[12%]">
                        <button type="button" onClick={() => handleSort('office')} className="text-xs font-semibold">
                          Office{getSortIndicator('office')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[12%] text-xs font-semibold">Asset Tag</TableHead>
                      <TableHead className="w-[13%]">
                        <button type="button" onClick={() => handleSort('serial')} className="text-xs font-semibold">
                          Serial / IMEI{getSortIndicator('serial')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[12%]">
                        <button type="button" onClick={() => handleSort('assignee')} className="text-xs font-semibold">
                          Assigned to{getSortIndicator('assignee')}
                        </button>
                      </TableHead>
                      <TableHead className="w-[14%] text-xs font-semibold">Specs</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedEquipment.map((eq) => (
                      <TableRow
                        key={eq.id}
                        className="cursor-pointer hover:bg-muted/45"
                        onClick={() => openEquipmentDetail(eq)}
                      >
                        <TableCell>
                          <div className="flex min-w-0 items-center gap-2">
                            {getEquipmentThumb(eq.equipmentType)}
                            <span className="truncate text-sm font-medium">{eq.equipmentType.name}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          <div className="flex min-w-0 items-center gap-2">
                            <CategoryIcon
                              icon={eq.equipmentType.equipmentCategory || { iconType: 'POOL', iconKey: defaultCategoryIconKey(eq.equipmentType.category) }}
                              fallbackName={eq.equipmentType.category}
                              className="h-7 w-7"
                            />
                            <span className="truncate">{eq.equipmentType.category}</span>
                          </div>
                        </TableCell>
                        <TableCell>{getStatusBadge(getEffectiveEquipmentStatus(eq))}</TableCell>
                        <TableCell className="truncate text-sm text-muted-foreground">{getEquipmentOfficeName(eq)}</TableCell>
                        <TableCell><div className="flex min-w-0 items-center gap-1.5 text-sm tabular-nums"><span className="truncate">{eq.assetTag || '-'}</span>{eq.assetTag ? <CopyButton text={eq.assetTag} variant="ghost" size="icon" className="h-4 w-4 shrink-0 opacity-60 hover:opacity-100" /> : null}</div></TableCell>
                        <TableCell>
                          <div className="flex min-w-0 items-center gap-1.5 text-sm tabular-nums">
                            <span className="truncate">{eq.serialNumber || eq.imei || '-'}</span>
                            {(eq.serialNumber || eq.imei) && (
                              <CopyButton
                                text={eq.serialNumber || eq.imei || ''}
                                variant="ghost"
                                size="icon"
                                className="h-4 w-4 shrink-0 opacity-60 hover:opacity-100"
                              />
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="truncate text-sm text-muted-foreground">{renderEquipmentAssignees(eq)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          <EquipmentProductSpecsPopover equipment={eq} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <SharedPagination page={activeEquipmentPage} pageCount={equipmentTotalPages} pageSize={equipmentPageSize} totalItems={equipmentTotalItems} itemLabel="equipment" onPageChange={setCurrentPage} className="mt-4" />
            </>
          )}
        </div>
      </section>

      <DetailSidePanel open={catalogSettingsOpen} onOpenChange={setCatalogSettingsOpen} title="Equipment catalog settings" description="Manage product models, categories, and specification fields." size="workspace">
        <EquipmentCatalogSettings />
      </DetailSidePanel>

      <DetailSidePanel
        open={!!selectedEquipmentDetail}
        size="standard"
        onOpenChange={(open) => {
          if (!open) {
            clearEquipmentDetailUrl()
          }
        }}
        title={selectedEquipmentDetail?.equipmentType.name || 'Equipment details'}
        description={
          selectedEquipmentDetail ? (
            <span>
              {selectedEquipmentDetail.equipmentType.category} - {getEquipmentOfficeName(selectedEquipmentDetail)}
            </span>
          ) : undefined
        }
        actions={
          selectedEquipmentDetail ? (
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSelectedEquipmentId(selectedEquipmentDetail.id)
                  setHistoryModalOpen(true)
                }}
              >
                <ClockCounterClockwise className="h-4 w-4" />
                History
              </Button>
              <Button size="sm" variant="outline" onClick={() => handleEdit(selectedEquipmentDetail)}>
                <PencilSimple className="h-4 w-4" />
                Edit
              </Button>
            </div>
          ) : null
        }
      >
        {selectedEquipmentDetail ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-x-6 gap-y-4 border-y border-border/70 py-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Lifecycle start</div>
                <div className="mt-1 text-sm font-medium">
                  {formatEquipmentDate(selectedEquipmentDetail.lifecycleStartDate)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Lifecycle end</div>
                <div className="mt-1 text-sm font-medium">
                  {formatEquipmentDate(getEquipmentLifecycleEndDate(selectedEquipmentDetail.lifecycleStartDate))}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Status</div>
                <div className="mt-1">{getStatusBadge(getEffectiveEquipmentStatus(selectedEquipmentDetail))}</div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Supplier</div>
                <div className="mt-1 truncate text-sm font-medium">{selectedEquipmentDetail.supplier || '-'}</div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Office</div>
                <div className="mt-1 truncate text-sm font-medium">{getEquipmentOfficeName(selectedEquipmentDetail)}</div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Assigned to</div>
                <div className="mt-1 truncate text-sm font-medium">{renderEquipmentAssignees(selectedEquipmentDetail)}</div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Asset tag</div>
                <div className="mt-1 flex items-center gap-1 text-sm font-medium">
                  <span className="truncate">{selectedEquipmentDetail.assetTag || '-'}</span>
                  {selectedEquipmentDetail.assetTag ? <CopyButton text={selectedEquipmentDetail.assetTag} size="icon" variant="ghost" className="h-6 w-6 shrink-0" /> : null}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">
                  {shouldDisplaySerialNumber(selectedEquipmentDetail) ? 'Serial number' : shouldDisplayImei(selectedEquipmentDetail) ? 'IMEI' : 'Serial number'}
                </div>
                <div className="mt-1 flex items-center gap-1 text-sm font-medium">
                  <span className="truncate">
                    {shouldDisplaySerialNumber(selectedEquipmentDetail)
                      ? selectedEquipmentDetail.serialNumber || '-'
                      : shouldDisplayImei(selectedEquipmentDetail)
                        ? selectedEquipmentDetail.imei || '-'
                        : '-'}
                  </span>
                  {shouldDisplaySerialNumber(selectedEquipmentDetail) && selectedEquipmentDetail.serialNumber ? <CopyButton text={selectedEquipmentDetail.serialNumber} size="icon" variant="ghost" className="h-6 w-6 shrink-0" /> : null}
                  {!shouldDisplaySerialNumber(selectedEquipmentDetail) && shouldDisplayImei(selectedEquipmentDetail) && selectedEquipmentDetail.imei ? <CopyButton text={selectedEquipmentDetail.imei} size="icon" variant="ghost" className="h-6 w-6 shrink-0" /> : null}
                </div>
                {shouldDisplaySerialNumber(selectedEquipmentDetail) && shouldDisplayImei(selectedEquipmentDetail) && selectedEquipmentDetail.imei ? (
                  <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <span className="truncate">IMEI: {selectedEquipmentDetail.imei}</span>
                    <CopyButton text={selectedEquipmentDetail.imei} size="icon" variant="ghost" className="h-5 w-5 shrink-0" />
                  </div>
                ) : null}
              </div>
              {costSettings.enabled && <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Cost</div>
                <div className="mt-1 text-sm font-medium tabular-nums">
                  {selectedEquipmentDetail.purchaseCost == null
                    ? '-'
                    : `${selectedEquipmentDetail.purchaseCost.toLocaleString()} ${costSettings.currency}`}
                </div>
              </div>}
            </div>

            {selectedEquipmentDetail.invoices && selectedEquipmentDetail.invoices.length > 0 ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-muted/25 p-3">
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">Attached documents</div>
                  <div className="mt-1 text-sm font-medium">
                    {selectedEquipmentDetail.invoices.length} document{selectedEquipmentDetail.invoices.length === 1 ? '' : 's'}
                  </div>
                </div>
                <Button asChild variant="outline" size="sm">
                  <a href={`/api/equipment/${selectedEquipmentDetail.id}/invoices/download`} download>
                    <DownloadSimple className="h-4 w-4" />
                    Download
                  </a>
                </Button>
              </div>
            ) : null}

            <div className="rounded-lg border border-border/80 bg-muted/25 p-3">
              <div className="text-xs text-muted-foreground">Specifications</div>
              <div className="mt-1 text-sm font-medium">{formatSpecs(selectedEquipmentDetail)}</div>
            </div>

            <EquipmentMaintenancePanel
              equipmentId={selectedEquipmentDetail.id}
              onChanged={() => {
                fetchEquipment()
                fetchStats()
              }}
            />

            <EquipmentNotes equipmentId={selectedEquipmentDetail.id} />

            <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-4">
              {selectedEquipmentDetail.status === 'IN_STOCK' ? (
                <Button
                  variant="outline"
                  onClick={() => openAssignEquipmentDialog({ equipmentId: selectedEquipmentDetail.id })}
                >
                  <UserPlus className="h-4 w-4" />
                  Assign
                </Button>
              ) : null}
              {selectedEquipmentDetail.status === 'ASSIGNED' || getEffectiveEquipmentStatus(selectedEquipmentDetail) === 'NEEDS_RETRIEVAL' ? (
                <Button
                  variant="outline"
                  onClick={() => openRecoverDialog({ equipmentIds: [selectedEquipmentDetail.id] })}
                >
                  <ArrowCounterClockwise className="h-4 w-4" />
                  Recover
                </Button>
              ) : null}
              <Button
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => handleDelete(selectedEquipmentDetail.id)}
              >
                <Trash className="h-4 w-4" />
                Delete
              </Button>
            </div>
          </div>
        ) : null}
      </DetailSidePanel>

      <DetailSidePanel
        open={detailsDialogOpen}
        size="workspace"
        onOpenChange={handleDetailsDialogOpenChange}
        title={selectedGroup?.equipmentTypeName || 'Equipment details'}
        description={
          <span>
            {groupUnitTotal} equipment item{groupUnitTotal !== 1 ? 's' : ''}
            {groupUnitTotal !== selectedGroup?.quantity && ` (filtered from ${selectedGroup?.quantity})`}
          </span>
        }
      >

          <div className="mb-4 grid gap-3 rounded-lg border border-border/80 bg-muted/20 p-3 md:grid-cols-2 xl:grid-cols-5">
            <div className="space-y-1.5"><Label>Asset Tag</Label><Input value={groupUnitFilters.assetTag} onChange={(event) => { setGroupUnitPage(1); setGroupUnitFilters((current) => ({ ...current, assetTag: event.target.value })) }} placeholder="Search asset tag" /></div>
            <div className="space-y-1.5"><Label>Serial / IMEI</Label><Input value={groupUnitFilters.serial} onChange={(event) => { setGroupUnitPage(1); setGroupUnitFilters((current) => ({ ...current, serial: event.target.value })) }} placeholder="Search serial or IMEI" /></div>
            <div className="space-y-1.5"><Label>Office</Label><FilterDropdown ariaLabel="Filter product units by office" value={groupUnitFilters.office} onChange={(value) => { setGroupUnitPage(1); setGroupUnitFilters((current) => ({ ...current, office: value })) }} options={[{ value: '', label: 'All offices' }, ...groupUnitFilterOptions.offices.map((value) => ({ value, label: value }))]} /></div>
            <div className="space-y-1.5"><Label>Assigned To</Label><SmartEmployeeLookup value={groupUnitFilters.assignee} onChange={(value) => { setGroupUnitPage(1); setGroupUnitFilters((current) => ({ ...current, assignee: value })) }} context="equipment-product-units" ariaLabel="Filter product units by assignee" placeholder="All assignees" type="all" clearable /></div>
            <div className="space-y-1.5"><Label>Status</Label><FilterDropdown ariaLabel="Filter product units by status" value={groupUnitFilters.status} onChange={(value) => { setGroupUnitPage(1); setGroupUnitFilters((current) => ({ ...current, status: value })) }} options={EQUIPMENT_STATUS_FILTERS} /></div>
          </div>

          {/* Specification Filters - Only show filters for specs that exist */}
          {hasAnySpecs && (
            <div className="mt-4 p-3 border rounded-lg bg-muted/30">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
                {availableSpecTypes.cpu && (
                  <div>
                    <Label htmlFor="modal-filter-cpu" className="text-sm mb-2 block">CPU</Label>
                    <Select
                      id="modal-filter-cpu"
                      value={modalSpecFilters.cpu}
                      onChange={(e) => { setGroupUnitPage(1); setModalSpecFilters({ ...modalSpecFilters, cpu: e.target.value }) }}
                      className="h-10 w-full"
                    >
                      <option value="">All CPUs</option>
                      {getAvailableSpecs('CPU').map((cpu) => (
                        <option key={cpu} value={cpu}>
                          {cpu}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                {availableSpecTypes.ram && (
                  <div>
                    <Label htmlFor="modal-filter-ram" className="text-sm mb-2 block">RAM</Label>
                    <Select
                      id="modal-filter-ram"
                      value={modalSpecFilters.ram}
                      onChange={(e) => { setGroupUnitPage(1); setModalSpecFilters({ ...modalSpecFilters, ram: e.target.value }) }}
                      className="h-10 w-full"
                    >
                      <option value="">All RAM</option>
                      {getAvailableSpecs('RAM').map((ram: string) => (
                        <option key={ram} value={ram}>
                          {ram}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                {availableSpecTypes.storage && (
                  <div>
                    <Label htmlFor="modal-filter-storage" className="text-sm mb-2 block">Storage</Label>
                    <Select
                      id="modal-filter-storage"
                      value={modalSpecFilters.storage}
                      onChange={(e) => { setGroupUnitPage(1); setModalSpecFilters({ ...modalSpecFilters, storage: e.target.value }) }}
                      className="h-10 w-full"
                    >
                      <option value="">All Storage</option>
                      {getAvailableSpecs('STORAGE').map((storage: string) => (
                        <option key={storage} value={storage}>
                          {storage}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                {availableSpecTypes.gpu && (
                  <div>
                    <Label htmlFor="modal-filter-gpu" className="text-sm mb-2 block">GPU</Label>
                    <Select
                      id="modal-filter-gpu"
                      value={modalSpecFilters.gpu}
                      onChange={(e) => { setGroupUnitPage(1); setModalSpecFilters({ ...modalSpecFilters, gpu: e.target.value }) }}
                      className="h-10 w-full"
                    >
                      <option value="">All GPUs</option>
                      {getAvailableSpecs('GPU').map((gpu: string) => (
                        <option key={gpu} value={gpu}>
                          {gpu}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                {(modalSpecFilters.cpu || modalSpecFilters.ram || modalSpecFilters.storage || modalSpecFilters.gpu) && (
                  <div className="flex items-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => { setGroupUnitPage(1); setModalSpecFilters({ cpu: '', ram: '', storage: '', gpu: '' }) }}
                      className="h-10 px-3"
                    >
                      <X className="h-4 w-4 mr-1" />
                      Clear
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="mt-4">
            <div className="space-y-2 md:hidden">
              {filteredModalItems.length === 0 ? (
                <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
                  {groupUnitQuery.isFetching || loadingTransfers || loadingRecoveries ? 'Loading...' : 'No equipment items match the selected filters'}
                </div>
              ) : (
                paginatedModalItems.map((item) => {
                  const currentAssignment = item.assignments?.[0] || null
                  const transferInfo = item.status === 'TRANSFERRED'
                    ? transfersMap.get(item.id)
                    : null
                  const recoveryInfo = item.status === 'RECOVERED'
                    ? recoveriesMap.get(item.id)
                    : null
                  const isPhone = selectedGroup?.equipmentTypeCategory === 'Phone' || selectedGroup?.equipmentTypeCategory === 'Phones'
                  const specsValue = isPhone ? (item.storage || item.customStorage || '-') : null

                  return (
                    <div key={item.id} className="rounded-lg border bg-card p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{item.equipmentType.name}</div>
                          <div className="mt-1 break-words text-xs text-muted-foreground">
                            {isPhone ? specsValue : <EquipmentProductSpecsPopover equipment={item} />}
                          </div>
                        </div>
                        <div className="shrink-0 text-xs text-muted-foreground">
                          {formatEquipmentDate(item.createdAt)}
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-muted-foreground">
                        <div className="flex min-w-0 items-center justify-between gap-2">
                          <span className="shrink-0">Identifiers</span>
                          <EquipmentIdentityDetailsTooltip equipment={item} />
                        </div>
                        {selectedGroup?.status === 'ASSIGNED' && (
                          <div>
                            Assigned to{' '}
                            {currentAssignment?.employee ? (
                              <a href={`/employees/${currentAssignment.employee.id}`} className="text-primary hover:underline">
                                {currentAssignment.employee.name}
                              </a>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </div>
                        )}
                        {selectedGroup?.status === 'TRANSFERRED' && (
                          <div className="space-y-1">
                            <div>
                              From{' '}
                              {transferInfo?.fromEmployee ? (
                                <a href={`/employees/${transferInfo.fromEmployee.id}`} className="text-primary hover:underline">
                                  {transferInfo.fromEmployee.name}
                                </a>
                              ) : loadingTransfers ? 'Loading...' : '-'}
                            </div>
                            <div>
                              To{' '}
                              {transferInfo?.toEmployee ? (
                                <a href={`/employees/${transferInfo.toEmployee.id}`} className="text-primary hover:underline">
                                  {transferInfo.toEmployee.name}
                                </a>
                              ) : loadingTransfers ? 'Loading...' : '-'}
                            </div>
                          </div>
                        )}
                        {selectedGroup?.status === 'RECOVERED' && (
                          <div className="space-y-1">
                            <div>
                              From{' '}
                              {recoveryInfo?.fromEmployee ? (
                                <a href={`/employees/${recoveryInfo.fromEmployee.id}`} className="text-primary hover:underline">
                                  {recoveryInfo.fromEmployee.name}
                                </a>
                              ) : loadingRecoveries ? 'Loading...' : '-'}
                            </div>
                            <div>Recovered by {recoveryInfo?.recoveredBy ? recoveryInfo.recoveredBy.name : loadingRecoveries ? 'Loading...' : '-'}</div>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1">
                        {item.status === 'IN_STOCK' && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 flex-1"
                            onClick={() => openAssignEquipmentDialog({ equipmentId: item.id })}
                          >
                            <UserPlus className="h-3.5 w-3.5 mr-1.5" />
                            Assign
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 flex-1"
                          onClick={() => {
                            setSelectedEquipmentId(item.id)
                            setHistoryModalOpen(true)
                          }}
                        >
                          <ClockCounterClockwise className="mr-1.5 h-3.5 w-3.5" />
                          History
                        </Button>
                        <Button variant="outline" size="sm" className="h-8 flex-1" onClick={() => handleEdit(item)}>
                          <PencilSimple className="mr-1.5 h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 flex-1 text-destructive hover:text-destructive"
                          onClick={() => handleDelete(item.id)}
                        >
                          <Trash className="mr-1.5 h-3.5 w-3.5" />
                          Delete
                        </Button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
            <div className="hidden rounded-md border md:block">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="text-xs font-semibold">Equipment Type</TableHead>
                    <TableHead className="text-xs font-semibold">Identifiers</TableHead>
                    {(selectedGroup?.equipmentTypeCategory === 'Phone' || selectedGroup?.equipmentTypeCategory === 'Phones') ? (
                      <TableHead className="text-xs font-semibold">Storage</TableHead>
                    ) : (
                      <TableHead className="text-xs font-semibold">Specs</TableHead>
                    )}
                    <TableHead className="text-xs font-semibold">Office</TableHead>
                    <TableHead className="text-xs font-semibold">Assigned to</TableHead>
                    <TableHead className="text-xs font-semibold">Status</TableHead>
                    <TableHead className="text-xs font-semibold">Supplier</TableHead>
                    {costSettings.enabled && <TableHead className="text-xs font-semibold">Cost</TableHead>}
                    {selectedGroup?.status === 'TRANSFERRED' && (
                      <>
                        <TableHead className="text-xs font-semibold">Transferred From</TableHead>
                        <TableHead className="text-xs font-semibold">Transferred To</TableHead>
                      </>
                    )}
                    {selectedGroup?.status === 'RECOVERED' && (
                      <>
                        <TableHead className="text-xs font-semibold">Recovered From</TableHead>
                        <TableHead className="text-xs font-semibold">Recovered By</TableHead>
                      </>
                    )}
                    <TableHead className="text-xs font-semibold">Date Created</TableHead>
                    <TableHead className="text-xs font-semibold w-[100px]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredModalItems.length === 0 ? (
                    <TableRow>
                      <TableCell 
                        colSpan={
                          9 + (costSettings.enabled ? 1 : 0) + // Equipment Type, Identifiers, Specs/Storage, Office, Assigned to, Status, Supplier, Date Created, Actions
                          (selectedGroup?.status === 'ASSIGNED' ? 1 : 0) +
                          (selectedGroup?.status === 'TRANSFERRED' ? 2 : 0) +
                          (selectedGroup?.status === 'RECOVERED' ? 2 : 0)
                        } 
                        className="text-center py-8 text-muted-foreground"
                      >
                        {groupUnitQuery.isFetching || loadingTransfers || loadingRecoveries ? 'Loading...' : 'No equipment items match the selected filters'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedModalItems.map((item) => {
                      // Get current assignment for ASSIGNED status (most recent assignment)
                      const currentAssignment = selectedGroup?.status === 'ASSIGNED' 
                        ? item.assignments?.[0] // First assignment is the most recent (ordered by assignedDate desc)
                        : null
                      
                      // Get transfer info for TRANSFERRED status
                      const transferInfo = selectedGroup?.status === 'TRANSFERRED' 
                        ? transfersMap.get(item.id)
                        : null
                      
                      // Get recovery info for RECOVERED status
                      const recoveryInfo = selectedGroup?.status === 'RECOVERED'
                        ? recoveriesMap.get(item.id)
                        : null
                      
                      return (
                        <TableRow key={item.id}>
                          <TableCell className="py-2 text-sm">
                            {item.equipmentType.name}
                          </TableCell>
                          <TableCell className="py-2 text-sm"><EquipmentIdentityDetailsTooltip equipment={item} /></TableCell>
                          {(selectedGroup?.equipmentTypeCategory === 'Phone' || selectedGroup?.equipmentTypeCategory === 'Phones') ? (
                            <TableCell className="py-2 text-sm text-muted-foreground">
                              {(item.storage || item.customStorage) || '-'}
                            </TableCell>
                          ) : (
                            <TableCell className="py-2 text-sm text-muted-foreground">
                              <EquipmentProductSpecsPopover equipment={item} />
                            </TableCell>
                          )}
                          <TableCell className="py-2 text-sm">{item.officeAssignment?.office?.name || item.office?.name || '-'}</TableCell>
                          <TableCell className="py-2 text-sm">
                              {item.assignments?.[0]?.employee ? (
                                <a
                                  href={`/employees/${item.assignments[0].employee.id}`}
                                  className="text-primary hover:underline"
                                >
                                  {item.assignments[0].employee.name}
                                </a>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                          </TableCell>
                          <TableCell className="py-2 text-sm">{getStatusBadge(getEffectiveEquipmentStatus(item))}</TableCell>
                          <TableCell className="py-2 text-sm text-muted-foreground">{item.supplier || '-'}</TableCell>
                          {costSettings.enabled && <TableCell className="py-2 text-sm tabular-nums">{item.purchaseCost == null ? '-' : `${item.purchaseCost.toLocaleString()} ${costSettings.currency}`}</TableCell>}
                          {selectedGroup?.status === 'TRANSFERRED' && (
                            <>
                              <TableCell className="py-2 text-sm">
                                {transferInfo?.fromEmployee ? (
                                  <a
                                    href={`/employees/${transferInfo.fromEmployee.id}`}
                                    className="text-primary hover:underline"
                                  >
                                    {transferInfo.fromEmployee.name}
                                  </a>
                                ) : loadingTransfers ? (
                                  <span className="text-muted-foreground text-xs">Loading...</span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                              <TableCell className="py-2 text-sm">
                                {transferInfo?.toEmployee ? (
                                  <a
                                    href={`/employees/${transferInfo.toEmployee.id}`}
                                    className="text-primary hover:underline"
                                  >
                                    {transferInfo.toEmployee.name}
                                  </a>
                                ) : loadingTransfers ? (
                                  <span className="text-muted-foreground text-xs">Loading...</span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                            </>
                          )}
                          {selectedGroup?.status === 'RECOVERED' && (
                            <>
                              <TableCell className="py-2 text-sm">
                                {recoveryInfo?.fromEmployee ? (
                                  <a
                                    href={`/employees/${recoveryInfo.fromEmployee.id}`}
                                    className="text-primary hover:underline"
                                  >
                                    {recoveryInfo.fromEmployee.name}
                                  </a>
                                ) : loadingRecoveries ? (
                                  <span className="text-muted-foreground text-xs">Loading...</span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                              <TableCell className="py-2 text-sm">
                                {recoveryInfo?.recoveredBy ? (
                                  recoveryInfo.recoveredBy.name
                                ) : loadingRecoveries ? (
                                  <span className="text-muted-foreground text-xs">Loading...</span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                            </>
                          )}
                          <TableCell className="py-2 text-sm">
                            {formatEquipmentDate(item.createdAt)}
                          </TableCell>
                          <TableCell className="py-2">
                            <div className="flex gap-1">
                              {item.invoices && item.invoices.length > 0 ? (
                                <Button asChild variant="ghost" size="sm" className="h-7 w-7 p-0" title={`Download ${item.invoices.length} document${item.invoices.length === 1 ? '' : 's'}`}>
                                  <a href={`/api/equipment/${item.id}/invoices/download`} download aria-label={`Download documents for ${item.assetTag || item.equipmentType.name}`}><DownloadSimple className="h-3.5 w-3.5" /></a>
                                </Button>
                              ) : null}
                              {item.status === 'IN_STOCK' && (
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  className="h-7 w-7 p-0" 
                                  onClick={() => openAssignEquipmentDialog({ equipmentId: item.id })}
                                  title="Assign Equipment"
                                >
                                  <UserPlus className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                className="h-7 w-7 p-0" 
                                onClick={() => {
                                  setSelectedEquipmentId(item.id)
                                  setHistoryModalOpen(true)
                                }}
                                title="View History"
                              >
                                <ClockCounterClockwise className="h-3.5 w-3.5" />
                              </Button>
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                className="h-7 w-7 p-0" 
                                onClick={() => handleEdit(item)}
                                title="Edit"
                              >
                                <PencilSimple className="h-3.5 w-3.5" />
                              </Button>
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                className="h-7 w-7 p-0 text-destructive hover:text-destructive" 
                                onClick={() => handleDelete(item.id)}
                                title="Delete"
                              >
                                <Trash className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            {filteredModalItems.length > 0 && (
              <SharedPagination
                page={activeGroupUnitPage}
                pageCount={groupUnitPageCount}
                pageSize={DEFAULT_PAGE_SIZE}
                totalItems={groupUnitTotal}
                itemLabel="equipment items"
                onPageChange={setGroupUnitPage}
                className="mt-4"
              />
            )}
          </div>
      </DetailSidePanel>

      <DetailSidePanel
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        title="Edit Equipment"
        description={editingEquipment ? `${editingEquipment.equipmentType.name} - ${editingEquipment.serialNumber || 'No Serial Number'}` : undefined}
        size="standard"
      >
          
          {/* View History Button - positioned below header to avoid overlap */}
          {editingEquipment && (
            <div className="flex justify-end mb-4 -mt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditDialogOpen(false)
                  setSelectedEquipmentId(editingEquipment.id)
                  setHistoryModalOpen(true)
                }}
              >
                <ClockCounterClockwise className="mr-2 h-4 w-4" />
                View History
              </Button>
            </div>
          )}
          
          {editingEquipment && (
            <div className="space-y-4 mt-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <AssetTagField value={editFormData.assetTag} editable onChange={(assetTag) => setEditFormData({ ...editFormData, assetTag })} />
                <div className="space-y-2">
                  <Label htmlFor="lifecycleStage">Lifecycle Stage</Label>
                  <Select
                    id="lifecycleStage"
                    value={editFormData.lifecycleStage}
                    onChange={(e) => setEditFormData({ ...editFormData, lifecycleStage: e.target.value })}
                  >
                    {LIFECYCLE_STAGE_OPTIONS.map((stage) => (
                      <option key={stage} value={stage}>
                        {formatLifecycleStage(stage)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* For Phones: Row 1: Status, Lifecycle Start Date */}
              {(editingEquipment.equipmentType.category === 'Phone' || editingEquipment.equipmentType.category === 'Phones') ? (
                <>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="status">Status</Label>
                      <Input
                        id="status"
                        value={formatEquipmentStatusLabel(editFormData.status)}
                        disabled
                      />
                      <p className="text-xs text-muted-foreground">
                        Use the assignment, recovery, maintenance, or retirement workflow to change status.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="lifecycleStartDate">Lifecycle Start Date (Optional)</Label>
                      <Input
                        id="lifecycleStartDate"
                        type="date"
                        value={editFormData.lifecycleStartDate}
                        onChange={(e) => setEditFormData({ ...editFormData, lifecycleStartDate: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        Equipment lifecycle is 4 years from this date. Alerts will be sent at 3, 3.5, 3.75, and 4 years.
                      </p>
                    </div>
                  </div>

                  {/* Row 2: Serial Number, IMEI */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="serialNumber">Serial Number</Label>
                      <Input
                        id="serialNumber"
                        value={editFormData.serialNumber}
                        onChange={(e) => setEditFormData({ ...editFormData, serialNumber: e.target.value })}
                        placeholder="Enter serial number"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="imei">IMEI</Label>
                      <Input
                        id="imei"
                        value={editFormData.imei}
                        onChange={(e) => setEditFormData({ ...editFormData, imei: e.target.value })}
                        placeholder="Enter IMEI"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* For non-phones: Row 1: Status, Serial Number */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="status">Status</Label>
                      <Input
                        id="status"
                        value={formatEquipmentStatusLabel(editFormData.status)}
                        disabled
                      />
                      <p className="text-xs text-muted-foreground">
                        Use the assignment, recovery, maintenance, or retirement workflow to change status.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="serialNumber">Serial Number</Label>
                      <Input
                        id="serialNumber"
                        value={editFormData.serialNumber}
                        onChange={(e) => setEditFormData({ ...editFormData, serialNumber: e.target.value })}
                        placeholder="Enter serial number"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-2 rounded-lg border border-border/80 bg-muted/20 p-3">
                <Label htmlFor="equipment-product-image">Product image</Label>
                <Input id="equipment-product-image" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setEquipmentTypeImageFile(event.target.files?.[0] || null)} />
                <p className="text-xs text-muted-foreground">Optional. The image belongs to the product/model and will be used for every unit of {editingEquipment.equipmentType.name}.</p>
              </div>

              {/* Specifications (skip for phones) */}
              {(editingEquipment.equipmentType.category !== 'Phone' && editingEquipment.equipmentType.category !== 'Phones') && (() => {
                // Check if this is a Custom equipment type with predefined specs
                const hasPredefinedSpecs = editingEquipmentType && (
                  editingEquipmentType.defaultCpu || 
                  editingEquipmentType.defaultRam || 
                  editingEquipmentType.defaultStorage || 
                  editingEquipmentType.defaultGpu
                )
                
                // If Custom equipment type with predefined specs, show specs as read-only
                if (editingEquipment.equipmentType.isCustom && hasPredefinedSpecs) {
                  return (
                    <div className="space-y-4 p-4 border rounded-lg bg-muted/30">
                      <p className="text-sm text-muted-foreground mb-2">
                        This equipment was created from a Custom equipment type with predefined specifications. Specs cannot be modified.
                      </p>
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">CPU</Label>
                          <div className="text-sm font-medium">{editFormData.customCpu || '-'}</div>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">RAM</Label>
                          <div className="text-sm font-medium">{editFormData.customRam || '-'}</div>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Storage</Label>
                          <div className="text-sm font-medium">{editFormData.customStorage || '-'}</div>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">GPU</Label>
                          <div className="text-sm font-medium">{editFormData.customGpu || '-'}</div>
                        </div>
                      </div>
                    </div>
                  )
                }
                
                // Regular Custom equipment (no predefined specs) - allow editing
                if (editingEquipment.equipmentType.isCustom) {
                  return (
                    <>
                      {/* Row 2: CPU, RAM */}
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="customCpu">CPU</Label>
                          <Input
                            id="customCpu"
                            value={editFormData.customCpu}
                            onChange={(e) => setEditFormData({ ...editFormData, customCpu: e.target.value })}
                            placeholder="e.g., Intel Core i7-13700K"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="customRam">RAM</Label>
                          <Input
                            id="customRam"
                            value={editFormData.customRam}
                            onChange={(e) => setEditFormData({ ...editFormData, customRam: e.target.value })}
                            placeholder="e.g., 32GB DDR5"
                          />
                        </div>
                      </div>
                      {/* Row 3: Storage, GPU */}
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="customStorage">Storage</Label>
                          <Input
                            id="customStorage"
                            value={editFormData.customStorage}
                            onChange={(e) => setEditFormData({ ...editFormData, customStorage: e.target.value })}
                            placeholder="e.g., 1TB NVMe SSD"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="customGpu">GPU</Label>
                          <Input
                            id="customGpu"
                            value={editFormData.customGpu}
                            onChange={(e) => setEditFormData({ ...editFormData, customGpu: e.target.value })}
                            placeholder="e.g., NVIDIA RTX 4070"
                          />
                        </div>
                      </div>
                    </>
                  )
                }
                
                // Laptop/Workstation - allow editing
                if (editingEquipment.equipmentType.category === 'Laptops' || editingEquipment.equipmentType.category === 'Laptop' || editingEquipment.equipmentType.category === 'Workstations' || editingEquipment.equipmentType.category === 'Workstation') {
                  return (
                    <>
                      {/* Row 2: CPU, RAM */}
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="cpu">CPU</Label>
                          <Input
                            id="cpu"
                            value={editFormData.cpu}
                            onChange={(e) => setEditFormData({ ...editFormData, cpu: e.target.value })}
                            placeholder="e.g., Intel Core i7"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="ram">RAM</Label>
                          <Input
                            id="ram"
                            value={editFormData.ram}
                            onChange={(e) => setEditFormData({ ...editFormData, ram: e.target.value })}
                            placeholder="e.g., 16GB"
                          />
                        </div>
                      </div>
                      {/* Row 3: Storage, GPU */}
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="storage">Storage</Label>
                          <Input
                            id="storage"
                            value={editFormData.storage}
                            onChange={(e) => setEditFormData({ ...editFormData, storage: e.target.value })}
                            placeholder="e.g., 512GB SSD"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="gpu">GPU</Label>
                          <Input
                            id="gpu"
                            value={editFormData.gpu}
                            onChange={(e) => setEditFormData({ ...editFormData, gpu: e.target.value })}
                            placeholder="e.g., RTX 4090, AMD RX 7800 XT"
                          />
                        </div>
                      </div>
                    </>
                  )
                }
                
                return null
              })()}

              {/* Status Reason (if status is being changed) */}
              {editFormData.status !== editingEquipment.status && (
                <div className="space-y-2">
                  <Label htmlFor="statusReason">Status Change Reason (Optional)</Label>
                  <Input
                    id="statusReason"
                    value={editFormData.statusReason}
                    onChange={(e) => setEditFormData({ ...editFormData, statusReason: e.target.value })}
                    placeholder="e.g., Missing, Lost, Stolen, Damaged, Under Repair, Recovered"
                  />
                </div>
              )}

              {/* Lifecycle Start Date (for non-phones) */}
              {editingEquipment.equipmentType.category !== 'Phone' && editingEquipment.equipmentType.category !== 'Phones' && (
                <div className="space-y-2">
                  <Label htmlFor="lifecycleStartDate">Lifecycle Start Date (Optional)</Label>
                  <Input
                    id="lifecycleStartDate"
                    type="date"
                    value={editFormData.lifecycleStartDate}
                    onChange={(e) => setEditFormData({ ...editFormData, lifecycleStartDate: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">
                    Equipment lifecycle is 4 years from this date. Alerts will be sent at 3, 3.5, 3.75, and 4 years.
                  </p>
                </div>
              )}

              {/* Equipment Notes Section */}
              <div className="pt-4 border-t">
                <EquipmentNotes equipmentId={editingEquipment.id} />
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
                <Button
                  variant="outline"
                  onClick={() => {
                    setEditDialogOpen(false)
                    setEditingEquipment(null)
                    setEditingEquipmentType(null)
                  }}
                  disabled={saving}
                >
                  <X className="h-4 w-4 mr-2" />
                  Cancel
                </Button>
                <Button
                  onClick={handleSaveEdit}
                  disabled={saving}
                >
                  <FloppyDisk className="mr-2 h-4 w-4" />
                  {saving ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </div>
          )}
      </DetailSidePanel>

      {/* Equipment History Modal */}
      <EquipmentHistoryModal
        equipmentId={selectedEquipmentId}
        open={historyModalOpen}
        onOpenChange={setHistoryModalOpen}
      />

      {/* Assign Equipment to Office Dialog */}
      {selectedOfficeId && (
        <AssignEquipmentToOfficeDialog
          open={assignOfficeDialogOpen}
          onOpenChange={setAssignOfficeDialogOpen}
          officeId={selectedOfficeId}
          officeName={offices.find(o => o.id === selectedOfficeId)?.name || ''}
          onSuccess={() => {
            fetchEquipment()
            fetchStats()
          }}
        />
      )}
    </div>
  )
}

function InventoryEquipmentPageContent() {
  return useInventoryEquipmentPageContent()
}

export default function InventoryEquipmentPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <InventoryEquipmentPageContent />
    </Suspense>
  )
}
