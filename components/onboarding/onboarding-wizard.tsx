'use client'

import { useDeferredValue, useState, useEffect, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isLicenseAssignable } from '@/lib/license-availability'
import { Button } from '@/components/ui/button'
import { DetailSidePanel, DetailSidePanelSections } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { CaretLeft, CaretRight, Check, FileText, MagnifyingGlass, Package, SpinnerGap, User, X } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { useSmartDefaults } from '@/lib/hooks/use-smart-defaults'
import { useFormValidation } from '@/lib/hooks/use-form-validation'
import { useAutoSave } from '@/lib/hooks/use-auto-save'
import { useSmartSuggestions } from '@/lib/hooks/use-smart-suggestions'
import { useWorkflowFieldSettings } from '@/lib/hooks/use-workflow-field-settings'
import { formatTicketInput, validateTicketFormat } from '@/lib/utils/validation'
import { WizardStepIndicator } from '@/components/workflow/wizard-step-indicator'
import { WorkflowCompletionDialog } from '@/components/workflow/workflow-completion-dialog'
import { DateInput } from '@/components/ui/date-input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useLicenseInventorySettings } from '@/lib/hooks/use-license-inventory-settings'
import { SearchableCombobox } from '@/components/ui/searchable-combobox'
import { searchPlaceholder } from '@/lib/search-contracts'

const ChevronLeft = CaretLeft
const ChevronRight = CaretRight
const Loader2 = SpinnerGap
const Search = MagnifyingGlass

interface OnboardingWizardProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess?: () => void
}

interface Step1Data {
  name: string
  jobTitle: string
  department: string
  officeId: string
  entity: string
  startDate: string
  onboardingTicket: string
  remoteWork: string
  lineManager: string
}

interface Step2Data {
  selectedEquipment: Array<{ equipmentId: string; purchaseTicket?: string }>
  selectedAccessories: Array<{ accessoryId: string }>
  newEquipment: Array<{
    localId?: string
    category: string
    equipmentTypeId: string
    cpu?: string
    ram?: string
    storage?: string
    gpu?: string
    customCpu?: string
    customRam?: string
    customStorage?: string
    customGpu?: string
    purchaseTicket: string
  }>
}

interface Step3Data {
  selectedLicenses: Array<{ licenseId: string }>
}

interface Office {
  id: string
  name: string
}

interface LineManagerSearchResult {
  id: string
  name: string
  jobTitle?: string | null
  office: string
}

interface EquipmentType {
  id: string
  name: string
  category: string
  defaultCpu?: string | null
  defaultRam?: string | null
  defaultStorage?: string | null
  defaultGpu?: string | null
}

interface Equipment {
  id: string
  assetTag: string | null
  serialNumber: string | null
  imei: string | null
  equipmentType: EquipmentType
  office: Office
  status: string
  cpu?: string | null
  ram?: string | null
  storage?: string | null
  gpu?: string | null
  customCpu?: string | null
  customRam?: string | null
  customStorage?: string | null
  customGpu?: string | null
}

type AssignmentInventoryKind = 'equipment' | 'accessory'

interface AssignmentInventoryRow {
  id: string
  kind: AssignmentInventoryKind
  name: string
  category: string
  assetTag: string | null
  serialNumber: string | null
  imei: string | null
  specs: string
}

interface License {
  id: string
  name: string
  category: { id: string; name: string }
  status: string
  licenseKey: string | null
  expirationDate?: string | null
  startDate?: string | null
  product?: { id: string; name: string } | null
  assignedEmployees: Array<{ id: string }>
}

const formatEquipmentSpecs = (eq: Equipment): string => {
  const specs: string[] = []
  const ram = eq.customRam || eq.ram
  const storage = eq.customStorage || eq.storage
  const cpu = eq.customCpu || eq.cpu
  const gpu = eq.customGpu || eq.gpu

  if (ram) specs.push(`${ram} RAM`)
  if (storage) specs.push(`${storage} SSD`)
  if (cpu) specs.push(cpu)
  if (gpu) specs.push(gpu)

  return specs.length > 0 ? specs.join(', ') : ''
}

const createLocalEquipmentId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`

function AssignmentInventoryTable({
  rows,
  selectedEquipmentIds,
  selectedAccessoryIds,
  onToggle,
  emptyMessage,
}: {
  rows: AssignmentInventoryRow[]
  selectedEquipmentIds: Set<string>
  selectedAccessoryIds: Set<string>
  onToggle: (row: AssignmentInventoryRow, selected: boolean) => void
  emptyMessage: string
}) {
  if (rows.length === 0) {
    return <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{emptyMessage}</div>
  }

  return (
    <div className="max-h-72 overflow-auto rounded-lg border border-border/80">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40">
            <TableHead className="w-20">Action</TableHead>
            <TableHead>Product</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Asset Tag</TableHead>
            <TableHead>Serial / IMEI</TableHead>
            <TableHead>Specs</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const selected = row.kind === 'equipment' ? selectedEquipmentIds.has(row.id) : selectedAccessoryIds.has(row.id)
            return (
              <TableRow key={`${row.kind}-${row.id}`}>
                <TableCell>
                  <Button
                    type="button"
                    size="sm"
                    variant={selected ? 'secondary' : 'outline'}
                    disabled={selected}
                    onClick={() => onToggle(row, true)}
                    aria-label={`${selected ? 'Added' : 'Add'} ${row.name} ${row.assetTag || row.serialNumber || ''}`.trim()}
                  >
                    {selected ? 'Added' : 'Add'}
                  </Button>
                </TableCell>
                <TableCell><div className="font-medium">{row.name}</div><div className="text-xs capitalize text-muted-foreground">{row.kind}</div></TableCell>
                <TableCell>{row.category}</TableCell>
                <TableCell className="font-mono text-xs">{row.assetTag || '-'}</TableCell>
                <TableCell className="text-xs"><div>{row.serialNumber ? `S/N: ${row.serialNumber}` : '-'}</div>{row.imei ? <div className="text-muted-foreground">IMEI: {row.imei}</div> : null}</TableCell>
                <TableCell className="max-w-52 text-xs text-muted-foreground">{row.specs || '-'}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

interface OnboardingDraft {
  step1?: Step1Data
  step2?: Step2Data
  step3?: Step3Data
  currentStep?: number
  addedInventoryRows?: AssignmentInventoryRow[]
}

const ONBOARDING_DRAFT_STORAGE_KEY = 'StockIMS_draft_onboarding-wizard'

const createDefaultStep1Data = (today: string): Step1Data => ({
  name: '',
  jobTitle: '',
  department: '',
  officeId: '',
  entity: '',
  startDate: today,
  onboardingTicket: '',
  remoteWork: '',
  lineManager: '',
})

const readOnboardingDraft = (): OnboardingDraft | null => {
  if (typeof window === 'undefined') {
    return null
  }

  try {
    const savedDraft = localStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY)
    return savedDraft ? JSON.parse(savedDraft) as OnboardingDraft : null
  } catch (error) {
    console.error('Failed to restore onboarding draft:', error)
    return null
  }
}


function useOnboardingWizard({ open, onOpenChange, onSuccess}: OnboardingWizardProps) {
  const licenseInventorySettings = useLicenseInventorySettings()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { getDefaultOffice, getTodayDate, setLastUsedOffice, sortEquipmentTypesByRecent } = useSmartDefaults()
  const { validateTicket, validateRequiredField, validateDates, errors, clearErrors } = useFormValidation()
  const [initialDraft] = useState<OnboardingDraft | null>(() => readOnboardingDraft())
  const [currentStep, setCurrentStep] = useState(() => initialDraft?.currentStep || 1)
  const [submitting, setSubmitting] = useState(false)
  const [completion, setCompletion] = useState<{
    employeeId: string
    employeeName: string
    documentId?: string | null
    documentFileName?: string | null
    documentError?: string | null
  } | null>(null)
  const [equipmentViewTab, setEquipmentViewTab] = useState<'search' | 'inventory' | 'add'>('search')
  const [lineManagerQuery, setLineManagerQuery] = useState(() => initialDraft?.step1?.lineManager || '')
  const [debouncedLineManagerQuery, setDebouncedLineManagerQuery] = useState('')
  const [lineManagerResultsOpen, setLineManagerResultsOpen] = useState(false)
  const [equipmentSearchQuery, setEquipmentSearchQuery] = useState('')
  const [addedInventoryRows, setAddedInventoryRows] = useState<AssignmentInventoryRow[]>(() => initialDraft?.addedInventoryRows || [])
  const deferredEquipmentSearch = useDeferredValue(equipmentSearchQuery)
  const [inventoryKind, setInventoryKind] = useState<AssignmentInventoryKind>('equipment')
  const [inventoryCategory, setInventoryCategory] = useState('')
  const [inventoryProduct, setInventoryProduct] = useState('')
  const [accessoryProductFilter, setAccessoryProductFilter] = useState('')
  const [licenseSearchQuery, setLicenseSearchQuery] = useState<string>('')
  const deferredLicenseSearch = useDeferredValue(licenseSearchQuery)
  const [licenseCategoryFilter, setLicenseCategoryFilter] = useState<string>('')
  const [selectedLicenseProductId, setSelectedLicenseProductId] = useState<string | null>(null)
  const [licenseStatusFilter, setLicenseStatusFilter] = useState('')
  const [licenseKeyFilter, setLicenseKeyFilter] = useState('')
  const [licenseStartFilter, setLicenseStartFilter] = useState('')
  const [licenseExpiryFilter, setLicenseExpiryFilter] = useState('')
  const [equipmentOfficeId, setEquipmentOfficeId] = useState<string>('')
  const [newEquipmentForm, setNewEquipmentForm] = useState({
    category: '',
    equipmentTypeId: '',
    cpu: '',
    ram: '',
    storage: '',
    gpu: '',
    customCpu: '',
    customRam: '',
    customStorage: '',
    customGpu: '',
    purchaseTicket: '',
  })
  const [step1Data, setStep1Data] = useState<Step1Data>(() => ({
    ...createDefaultStep1Data(getTodayDate()),
    ...(initialDraft?.step1 || {}),
  }))

  const [step2Data, setStep2Data] = useState<Step2Data>(() => initialDraft?.step2 || {
    selectedEquipment: [],
    selectedAccessories: [],
    newEquipment: [],
  })

  const [step3Data, setStep3Data] = useState<Step3Data>(() => initialDraft?.step3 || {
    selectedLicenses: [],
  })

  const autoSaveData = useMemo(() => ({
    step1: step1Data,
    step2: step2Data,
    step3: step3Data,
    currentStep,
    addedInventoryRows,
  }), [addedInventoryRows, currentStep, step1Data, step2Data, step3Data])

  const { clearDraft, markSubmitting, markSubmitted } = useAutoSave('onboarding-wizard', autoSaveData, open)

  const { suggestions, loading: loadingSuggestions } = useSmartSuggestions(step1Data.jobTitle)
  const workflowSettings = useWorkflowFieldSettings('quick_onboarding', open)
  const isFieldEnabled = workflowSettings.isEnabled
  const isFieldRequired = workflowSettings.isRequired
  const equipmentStepEnabled = isFieldEnabled('equipment_assignment')
  const licenseStepEnabled = isFieldEnabled('license_assignment')
  const visibleSteps = useMemo(() => {
    return [
      1,
      ...(equipmentStepEnabled ? [2] : []),
      ...(licenseStepEnabled ? [3] : []),
      4,
    ]
  }, [equipmentStepEnabled, licenseStepEnabled])
  const currentVisibleStep = visibleSteps.includes(currentStep)
    ? currentStep
    : visibleSteps.find((step) => step > currentStep) ?? visibleSteps[visibleSteps.length - 1] ?? 1
  const currentStepIndex = Math.max(visibleSteps.indexOf(currentVisibleStep), 0)
  const currentStepNumber = currentStepIndex + 1
  const totalVisibleSteps = visibleSteps.length
  const isLastVisibleStep = currentVisibleStep === visibleSteps[visibleSteps.length - 1]
  const progressStepLabels = visibleSteps.map((step) => (
    step === 1 ? 'Basic Info' :
    step === 2 ? workflowSettings.label('equipment_assignment', 'Equipment') :
    step === 3 ? workflowSettings.label('license_assignment', 'Licenses') :
    'Review'
  ))

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedLineManagerQuery(lineManagerQuery.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [lineManagerQuery])
  const getStepTitle = (step: number) => (
    step === 1 ? 'Basic Information' :
    step === 2 ? workflowSettings.label('equipment_assignment', 'Equipment Assignment') :
    step === 3 ? workflowSettings.label('license_assignment', 'License Assignment') :
    'Review & Complete'
  )
  const goToNextStep = () => {
    const nextIndex = Math.min(currentStepIndex + 1, visibleSteps.length - 1)
    setCurrentStep(visibleSteps[nextIndex])
  }
  const goToPreviousStep = () => {
    const nextIndex = Math.max(currentStepIndex - 1, 0)
    setCurrentStep(visibleSteps[nextIndex])
  }

  const { data: offices = [], isLoading: loadingOffices } = useQuery<Office[]>({
    queryKey: ['offices'],
    queryFn: async () => {
      const res = await fetch('/api/offices')
      if (!res.ok) {
        throw new Error('Failed to fetch offices')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : Array.isArray(data?.offices) ? data.offices : []
    },
    enabled: open,
  })

  const { data: lineManagerResults = [], isFetching: loadingLineManagers } = useQuery<LineManagerSearchResult[]>({
    queryKey: ['employees', 'search', 'line-manager', debouncedLineManagerQuery],
    queryFn: async () => {
      const response = await fetch(`/api/search/employees?q=${encodeURIComponent(debouncedLineManagerQuery)}&type=active&picker=line-manager`)
      if (!response.ok) throw new Error('Failed to search employees')
      const data = await response.json()
      return Array.isArray(data.results) ? data.results : []
    },
    enabled: open && lineManagerResultsOpen,
  })

  const { data: allEquipment = [], isLoading: loadingEquipment } = useQuery<Equipment[]>({
    queryKey: ['onboarding', 'equipment', 'in-stock', equipmentOfficeId || step1Data.officeId, deferredEquipmentSearch],
    queryFn: async () => {
      const params = new URLSearchParams({ status: 'IN_STOCK', limit: '20', page: '1' })
      const officeId = equipmentOfficeId || step1Data.officeId
      if (officeId) params.set('officeId', officeId)
      if (deferredEquipmentSearch.trim()) params.set('search', deferredEquipmentSearch.trim())
      const response = await fetch(`/api/equipment?${params}`)
      if (!response.ok) {
        throw new Error('Failed to fetch equipment')
      }
      const payload = await response.json()
      return Array.isArray(payload.equipment) ? payload.equipment : []
    },
    enabled: open && Boolean(equipmentOfficeId || step1Data.officeId),
  })

  const { data: allAccessories = [], isLoading: loadingAccessories } = useQuery<Accessory[]>({
    queryKey: ['onboarding', 'accessories', 'in-stock', equipmentOfficeId || step1Data.officeId, deferredEquipmentSearch],
    queryFn: async () => {
      const params = new URLSearchParams({ paged: 'true', view: 'units', status: 'IN_STOCK', pageSize: '20' })
      const officeId = equipmentOfficeId || step1Data.officeId
      if (officeId) params.set('officeId', officeId)
      if (deferredEquipmentSearch.trim()) params.set('search', deferredEquipmentSearch.trim())
      const res = await fetch(`/api/accessories?${params}`)
      if (!res.ok) throw new Error('Failed to fetch accessories')
      const data = await res.json()
      return Array.isArray(data.items) ? data.items : []
    },
    enabled: open && Boolean(equipmentOfficeId || step1Data.officeId),
  })

  const { data: allLicenses = [], isLoading: loadingLicenses } = useQuery<License[]>({
    queryKey: ['onboarding', 'licenses', deferredLicenseSearch, licenseCategoryFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ page: '1', pageSize: '20', status: 'IN_STOCK' })
      if (deferredLicenseSearch.trim()) params.set('search', deferredLicenseSearch.trim())
      if (licenseCategoryFilter) params.set('category', licenseCategoryFilter)
      const res = await fetch(`/api/licenses/inventory?${params}`)
      if (!res.ok) {
        throw new Error('Failed to fetch licenses')
      }
      const data = await res.json()
      return Array.isArray(data?.licenses) ? data.licenses : []
    },
    enabled: open,
  })

  const { data: equipmentTypes = [], isLoading: loadingEquipmentTypes } = useQuery<EquipmentType[]>({
    queryKey: ['equipment-types'],
    queryFn: async () => {
      const res = await fetch('/api/equipment-types')
      if (!res.ok) {
        throw new Error('Failed to fetch equipment types')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
    enabled: open,
  })

  const { data: equipmentSpecs = [], isLoading: loadingEquipmentSpecs } = useQuery<Array<{ id: string; type: 'CPU' | 'RAM' | 'STORAGE' | 'GPU'; value: string; order: number }>>({
    queryKey: ['equipment-specs'],
    queryFn: async () => {
      const res = await fetch('/api/equipment-specs')
      if (!res.ok) throw new Error('Failed to fetch equipment specs')
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
    enabled: open,
  })

  const { data: equipmentCategories = [], isLoading: loadingEquipmentCategories } = useQuery<Array<{ id: string; name: string; assignmentType: string }>>({
    queryKey: ['equipment-categories'],
    queryFn: async () => {
      const res = await fetch('/api/equipment-categories')
      if (!res.ok) throw new Error('Failed to fetch equipment categories')
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
    enabled: open,
  })

  const loadingData = loadingEquipment || loadingAccessories || loadingLicenses || loadingEquipmentTypes || loadingEquipmentSpecs || loadingEquipmentCategories

  useEffect(() => {
    if (!open || offices.length === 0) return

    setStep1Data(prev => {
      if (prev.officeId && offices.some(o => o.id === prev.officeId)) {
        return prev
      }
      const defaultOffice = getDefaultOffice()
      if (defaultOffice && offices.some(o => o.id === defaultOffice)) {
        return { ...prev, officeId: defaultOffice }
      }
      return prev
    })
  }, [getDefaultOffice, offices, open])

  // Listen for category, equipment type, specs, offices, and license categories changes
  useEffect(() => {
    const handleEquipmentTypeChange = () => {
      void queryClient.invalidateQueries({ queryKey: ['equipment-types'] })
    }
    const handleOfficesChange = () => {
      void queryClient.invalidateQueries({ queryKey: ['offices'] })
    }
    const handleLicenseCategoriesChange = () => {
      // License categories are fetched as part of licenses, so refetch licenses
      void queryClient.invalidateQueries({ queryKey: ['onboarding', 'licenses'] })
    }

    window.addEventListener('equipmentTypesChanged', handleEquipmentTypeChange)
    window.addEventListener('officesChanged', handleOfficesChange)
    window.addEventListener('licenseCategoriesChanged', handleLicenseCategoriesChange)

    return () => {
      window.removeEventListener('equipmentTypesChanged', handleEquipmentTypeChange)
      window.removeEventListener('officesChanged', handleOfficesChange)
      window.removeEventListener('licenseCategoriesChanged', handleLicenseCategoriesChange)
    }
  }, [queryClient])

  const filteredEquipment = useMemo(() => {
    // Use equipmentOfficeId if set (for browsing other offices), otherwise use employee's office
    const officeIdToUse = equipmentOfficeId || step1Data.officeId
    if (!officeIdToUse || !Array.isArray(allEquipment)) return []
    const equipmentInOffice = allEquipment.filter(eq => eq.office.id === officeIdToUse && eq.status === 'IN_STOCK')
    // Sort by recently used equipment types
    return sortEquipmentTypesByRecent(equipmentInOffice)
  }, [allEquipment, step1Data.officeId, equipmentOfficeId, sortEquipmentTypesByRecent])

  const filteredAccessories = useMemo(() => {
    const officeId = equipmentOfficeId || step1Data.officeId
    return allAccessories.filter((item) => item.office.id === officeId && item.status === 'IN_STOCK')
  }, [allAccessories, equipmentOfficeId, step1Data.officeId])
  const availableAccessories = useMemo(() => filteredAccessories.filter((item) => !accessoryProductFilter || item.name === accessoryProductFilter), [accessoryProductFilter, filteredAccessories])
  const accessoryProducts = useMemo(() => Array.from(new Set(filteredAccessories.map((item) => item.name))).sort(), [filteredAccessories])

  const equipmentRows = useMemo<AssignmentInventoryRow[]>(() => filteredEquipment.map((item) => ({
    id: item.id,
    kind: 'equipment',
    name: item.equipmentType.name,
    category: item.equipmentType.category || 'Uncategorized',
    assetTag: item.assetTag,
    serialNumber: item.serialNumber,
    imei: item.imei,
    specs: formatEquipmentSpecs(item),
  })), [filteredEquipment])

  const accessoryRows = useMemo<AssignmentInventoryRow[]>(() => filteredAccessories.map((item) => ({
    id: item.id,
    kind: 'accessory',
    name: item.name,
    category: item.accessoryCategory?.name || item.category || 'Uncategorized',
    assetTag: item.assetTag,
    serialNumber: item.serialNumber,
    imei: null,
    specs: '',
  })), [filteredAccessories])

  const equipmentSearchResults = useMemo(() => {
    const query = equipmentSearchQuery.trim().toLowerCase()
    if (!query) return []
    return [...equipmentRows, ...accessoryRows].filter((item) => (
      item.assetTag?.toLowerCase().includes(query) ||
      item.serialNumber?.toLowerCase().includes(query) ||
      item.imei?.toLowerCase().includes(query)
    ))
  }, [accessoryRows, equipmentRows, equipmentSearchQuery])

  const inventoryRows = inventoryKind === 'equipment' ? equipmentRows : accessoryRows
  const inventoryCategories = useMemo(() => Array.from(new Set(inventoryRows.map((item) => item.category))).sort(), [inventoryRows])
  const inventoryProducts = useMemo(() => Array.from(inventoryRows.reduce((products, item) => {
    if (item.category === inventoryCategory) products.add(item.name)
    return products
  }, new Set<string>())).sort(), [inventoryCategory, inventoryRows])
  const inventoryResults = useMemo(() => {
    if (!inventoryCategory || !inventoryProduct) return []
    return inventoryRows.filter((item) => item.category === inventoryCategory && item.name === inventoryProduct)
  }, [inventoryCategory, inventoryProduct, inventoryRows])

  const selectedEquipmentIds = useMemo(() => new Set(step2Data.selectedEquipment.map((item) => item.equipmentId)), [step2Data.selectedEquipment])
  const selectedAccessoryIds = useMemo(() => new Set((step2Data.selectedAccessories || []).map((item) => item.accessoryId)), [step2Data.selectedAccessories])
  const toggleAssignmentInventoryRow = (row: AssignmentInventoryRow, selected: boolean) => {
    setAddedInventoryRows((previous) => selected
      ? previous.some((item) => item.kind === row.kind && item.id === row.id) ? previous : [...previous, row]
      : previous.filter((item) => item.kind !== row.kind || item.id !== row.id))
    setStep2Data((previous) => {
      if (row.kind === 'equipment') {
        return {
          ...previous,
          selectedEquipment: selected
            ? previous.selectedEquipment.some((item) => item.equipmentId === row.id) ? previous.selectedEquipment : [...previous.selectedEquipment, { equipmentId: row.id }]
            : previous.selectedEquipment.filter((item) => item.equipmentId !== row.id),
        }
      }
      const accessories = previous.selectedAccessories || []
      return {
        ...previous,
        selectedAccessories: selected
          ? accessories.some((item) => item.accessoryId === row.id) ? accessories : [...accessories, { accessoryId: row.id }]
          : accessories.filter((item) => item.accessoryId !== row.id),
      }
    })
  }

  const availableLicenses = useMemo(() => {
    const now = Date.now()
    let licenses = allLicenses.filter((license) => isLicenseAssignable(license, now))
    if (licenseSearchQuery.trim()) {
      const query = licenseSearchQuery.toLowerCase().trim()
      licenses = licenses.filter(license => {
        return license.name.toLowerCase().includes(query) ||
          license.category.name.toLowerCase().includes(query) ||
          Boolean(license.licenseKey?.toLowerCase().includes(query))
      })
    }

    if (licenseCategoryFilter) {
      licenses = licenses.filter((license) => license.category.id === licenseCategoryFilter)
    }

    return licenses
  }, [allLicenses, licenseCategoryFilter, licenseSearchQuery])

  const licenseProducts = useMemo(() => Array.from(availableLicenses.reduce((products, license) => {
    const id = license.product?.id || `legacy:${license.name}`
    const current = products.get(id) || { id, name: license.product?.name || license.name, category: license.category, licenses: [] as License[] }
    current.licenses.push(license)
    products.set(id, current)
    return products
  }, new Map<string, { id: string; name: string; category: License['category']; licenses: License[] }>()).values()), [availableLicenses])

  const filteredLicenses = useMemo(() => {
    const product = licenseProducts.find((item) => item.id === selectedLicenseProductId)
    if (!product) return []
    return product.licenses.filter((license) => {
      if (licenseKeyFilter && !(license.licenseKey || 'Seat').toLowerCase().includes(licenseKeyFilter.toLowerCase())) return false
      if (licenseStatusFilter && license.status !== licenseStatusFilter) return false
      if (licenseStartFilter && (!license.startDate || license.startDate.slice(0, 10) < licenseStartFilter)) return false
      if (licenseExpiryFilter && (!license.expirationDate || license.expirationDate.slice(0, 10) > licenseExpiryFilter)) return false
      return true
    })
  }, [licenseExpiryFilter, licenseKeyFilter, licenseProducts, licenseStartFilter, licenseStatusFilter, selectedLicenseProductId])

  const handleNext = async () => {
    clearErrors()
    let isValid = true

    if (currentVisibleStep === 1) {
      // Validate step 1
      if (!validateRequiredField(step1Data.name, 'name', workflowSettings.label('employee_name', 'Name'))) {
        isValid = false
      }
      if (isFieldEnabled('job_title') && isFieldRequired('job_title') && !validateRequiredField(step1Data.jobTitle, 'jobTitle', workflowSettings.label('job_title', 'Job Title'))) {
        isValid = false
      }
      if (isFieldEnabled('department') && isFieldRequired('department') && !validateRequiredField(step1Data.department, 'department', workflowSettings.label('department', 'Department'))) {
        isValid = false
      }
      if (!validateRequiredField(step1Data.officeId, 'officeId', workflowSettings.label('office', 'Office'))) {
        isValid = false
      }
      if (isFieldEnabled('entity') && isFieldRequired('entity') && !validateRequiredField(step1Data.entity, 'entity', workflowSettings.label('entity', 'Entity'))) {
        isValid = false
      }
      if (!validateRequiredField(step1Data.startDate, 'startDate', workflowSettings.label('start_date', 'Start Date'))) {
        isValid = false
      }
      if (isFieldEnabled('remote_work') && isFieldRequired('remote_work') && !validateRequiredField(step1Data.remoteWork, 'remoteWork', workflowSettings.label('remote_work', 'Remote Work'))) {
        isValid = false
      }
      if (isFieldEnabled('line_manager') && isFieldRequired('line_manager') && !validateRequiredField(step1Data.lineManager, 'lineManager', workflowSettings.label('line_manager', 'Line Manager'))) {
        return false
      }
      if (isFieldEnabled('onboarding_ticket') && isFieldRequired('onboarding_ticket') && !validateRequiredField(step1Data.onboardingTicket, 'onboardingTicket', workflowSettings.label('onboarding_ticket', 'Onboarding Ticket'))) {
        isValid = false
      }
      // Validate ticket format if provided
      if (isFieldEnabled('onboarding_ticket') && step1Data.onboardingTicket) {
        const validationError = validateTicketFormat(step1Data.onboardingTicket, 'onboarding')
        validateTicket(step1Data.onboardingTicket, 'onboarding', 'onboardingTicket')
        if (validationError) {
          isValid = false
        }
      }
      if (!isValid) {
        toast.showWarning('Please correct the errors in Basic Information.')
        return
      }
      setLastUsedOffice(step1Data.officeId)
    } else if (currentVisibleStep === 2) {
      // No specific validation for equipment selection, it's optional
    } else if (currentVisibleStep === 3) {
      // No specific validation for license selection, it's optional
    }

    if (isValid) {
      goToNextStep()
    }
  }

  const handleBack = () => {
    goToPreviousStep()
  }

  const handleSubmit = async () => {
    markSubmitting()
    setSubmitting(true)
    try {
      const res = await fetch('/api/employees/onboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee: {
            name: step1Data.name,
            jobTitle: isFieldEnabled('job_title') ? step1Data.jobTitle : '',
            department: isFieldEnabled('department') ? step1Data.department || null : null,
            officeId: step1Data.officeId,
            entity: isFieldEnabled('entity') ? step1Data.entity || null : null,
            startDate: step1Data.startDate,
            onboardingTicket: isFieldEnabled('onboarding_ticket') ? step1Data.onboardingTicket || null : null,
            remoteWork: isFieldEnabled('remote_work') ? step1Data.remoteWork || null : null,
            lineManager: isFieldEnabled('line_manager') ? step1Data.lineManager || null : null,
          },
          equipment: equipmentStepEnabled ? step2Data.selectedEquipment : [],
          accessories: equipmentStepEnabled ? step2Data.selectedAccessories : [],
          newEquipment: equipmentStepEnabled && step2Data.newEquipment.length > 0
            ? step2Data.newEquipment.map(({ localId, ...equipment }) => equipment)
            : undefined,
          licenses: licenseStepEnabled ? step3Data.selectedLicenses : [],
        }),
      })

      if (res.ok) {
        const responseData = await res.json()
        toast.showSuccess('Employee onboarded successfully!')
        setCompletion({
          employeeId: responseData.employee.id,
          employeeName: responseData.employee.name,
          documentId: responseData.workflowDocument?.id || null,
          documentFileName: responseData.workflowDocument?.fileName || null,
          documentError: responseData.workflowDocumentError || null,
        })
        onSuccess?.()
        handleDialogOpenChange(false)
        markSubmitted()
      } else {
        const errorData = await res.json()
        toast.showError(errorData.error || 'Failed to onboard employee.')
      }
    } catch (error) {
      console.error('Error onboarding employee:', error)
      toast.showError('An unexpected error occurred during onboarding.')
    } finally {
      setSubmitting(false)
    }
  }

  const resetWizard = () => {
    setCurrentStep(1)
    setStep1Data({
      name: '',
      jobTitle: '',
      department: '',
      officeId: '',
      entity: '',
      startDate: getTodayDate(),
      onboardingTicket: '',
      remoteWork: '',
      lineManager: '',
    })
    setStep2Data({ selectedEquipment: [], selectedAccessories: [], newEquipment: [] })
    setStep3Data({ selectedLicenses: [] })
    clearDraft()
    clearErrors()
    setEquipmentViewTab('search')
    setLineManagerQuery('')
    setDebouncedLineManagerQuery('')
    setLineManagerResultsOpen(false)
    setEquipmentSearchQuery('')
    setAddedInventoryRows([])
    setInventoryKind('equipment')
    setInventoryCategory('')
    setInventoryProduct('')
    setAccessoryProductFilter('')
    setLicenseSearchQuery('')
    setLicenseCategoryFilter('')
    setEquipmentOfficeId('')
  }

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetWizard()
    }
    onOpenChange(nextOpen)
  }

  return (
    <>
    <DetailSidePanel
      open={open}
      onOpenChange={handleDialogOpenChange}
      title="Onboard Employee"
      description={`Step ${currentStepNumber} of ${totalVisibleSteps}: ${getStepTitle(currentVisibleStep)}`}
      size="standard"
      contentClassName="px-3 py-3 sm:px-4 sm:py-4"
    >

        <div className="mb-6 rounded-lg border border-border/70 bg-muted/15 px-3 py-4">
          <WizardStepIndicator steps={progressStepLabels} currentIndex={currentStepIndex} />
        </div>

        {/* Step Content */}
        <div className="space-y-4">
          {loadingData ? (
            <div className="text-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-4" />
              <p className="text-muted-foreground">Loading data...</p>
            </div>
          ) : (
            <>
              {currentVisibleStep === 1 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="name">{workflowSettings.requiredLabel('employee_name', 'Name')}</Label>
                      <Input
                        id="name"
                        value={step1Data.name}
                        onChange={(e) => setStep1Data({ ...step1Data, name: e.target.value })}
                        placeholder="Employee name"
                      />
                      {errors.name && <p className="text-destructive text-xs">{errors.name}</p>}
                      {workflowSettings.field('employee_name')?.helperText && (
                        <p className="text-xs text-muted-foreground">{workflowSettings.field('employee_name')?.helperText}</p>
                      )}
                    </div>
                    {isFieldEnabled('job_title') && (
                      <div className="space-y-2">
                        <Label htmlFor="jobTitle">{workflowSettings.requiredLabel('job_title', 'Job Title')}</Label>
                        <Input
                          id="jobTitle"
                          value={step1Data.jobTitle}
                          onChange={(e) => setStep1Data({ ...step1Data, jobTitle: e.target.value })}
                          placeholder="e.g., Software Engineer"
                        />
                        {errors.jobTitle && <p className="text-destructive text-xs">{errors.jobTitle}</p>}
                        {workflowSettings.field('job_title')?.helperText && (
                          <p className="text-xs text-muted-foreground">{workflowSettings.field('job_title')?.helperText}</p>
                        )}
                      </div>
                    )}
                    {isFieldEnabled('line_manager') && (
                      <div className="space-y-2">
                        <Label htmlFor="lineManager">{workflowSettings.requiredLabel('line_manager', 'Line Manager')}</Label>
                        <SearchableCombobox
                          id="lineManager"
                          value={step1Data.lineManager}
                          options={[
                            ...(step1Data.lineManager && !lineManagerResults.some((manager) => manager.name === step1Data.lineManager)
                              ? [{ value: step1Data.lineManager, label: step1Data.lineManager }]
                              : []),
                            ...lineManagerResults.map((manager) => ({
                              value: manager.name,
                              label: manager.name,
                              description: [manager.jobTitle, manager.office].filter(Boolean).join(' · '),
                            })),
                          ]}
                          onChange={(nextValue) => {
                            setStep1Data((current) => ({ ...current, lineManager: String(nextValue) }))
                            setLineManagerQuery('')
                          }}
                          ariaLabel="Line manager"
                          placeholder="Select a line manager"
                          searchPlaceholder={searchPlaceholder('activeEmployees')}
                          emptyText="No active employees found"
                          loading={loadingLineManagers}
                          filterOptions={false}
                          searchValue={lineManagerQuery}
                          onSearchValueChange={(value) => {
                            setLineManagerQuery(value)
                          }}
                          open={lineManagerResultsOpen}
                          onOpenChange={setLineManagerResultsOpen}
                        />
                        {step1Data.lineManager ? (
                          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            <Check className="h-3.5 w-3.5" weight="bold" />
                            Completed · {step1Data.lineManager}
                          </div>
                        ) : null}
                        {errors.lineManager && <p className="text-destructive text-xs">{errors.lineManager}</p>}
                        {workflowSettings.field('line_manager')?.helperText && (
                          <p className="text-xs text-muted-foreground">{workflowSettings.field('line_manager')?.helperText}</p>
                        )}
                      </div>
                    )}
                    {isFieldEnabled('department') && (
                      <div className="space-y-2">
                        <Label htmlFor="department">{workflowSettings.requiredLabel('department', 'Department')}</Label>
                        <Input
                          id="department"
                          value={step1Data.department}
                          onChange={(event) => setStep1Data({ ...step1Data, department: event.target.value })}
                          placeholder="e.g., Information Technology"
                        />
                        {errors.department && <p className="text-destructive text-xs">{errors.department}</p>}
                        {workflowSettings.field('department')?.helperText && (
                          <p className="text-xs text-muted-foreground">{workflowSettings.field('department')?.helperText}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="officeId">{workflowSettings.requiredLabel('office', 'Office')}</Label>
                      {loadingOffices ? (
                        <div className="flex h-10 w-full items-center rounded-md border border-input bg-background px-3 py-2 text-sm text-muted-foreground">
                          Loading offices...
                        </div>
                      ) : (
                        <FilterDropdown
                          ariaLabel="Select employee office"
                          value={step1Data.officeId || ''}
                          onChange={(selectedOfficeId) => {
                            setStep1Data({ ...step1Data, officeId: selectedOfficeId })
                            if (selectedOfficeId) {
                              setLastUsedOffice(selectedOfficeId)
                            }
                          }}
                          options={[{ value: '', label: 'Select office' }, ...offices.map((office) => ({ value: office.id, label: office.name }))]}
                        />
                      )}
                      {offices.length === 0 && !loadingOffices && (
                        <p className="text-destructive text-xs">No offices available. Please contact an administrator.</p>
                      )}
                      {errors.officeId && <p className="text-destructive text-xs">{errors.officeId}</p>}
                      {workflowSettings.field('office')?.helperText && (
                        <p className="text-xs text-muted-foreground">{workflowSettings.field('office')?.helperText}</p>
                      )}
                    </div>
                    {isFieldEnabled('entity') && (
                      <div className="space-y-2">
                        <Label htmlFor="entity">{workflowSettings.requiredLabel('entity', 'Entity')}</Label>
                        <Input
                          id="entity"
                          value={step1Data.entity}
                          onChange={(e) => setStep1Data({ ...step1Data, entity: e.target.value })}
                          placeholder="e.g., Example Company"
                        />
                        {errors.entity && <p className="text-destructive text-xs">{errors.entity}</p>}
                        {workflowSettings.field('entity')?.helperText && (
                          <p className="text-xs text-muted-foreground">{workflowSettings.field('entity')?.helperText}</p>
                        )}
                      </div>
                    )}
                    <div className="space-y-2">
                      <Label htmlFor="startDate">{workflowSettings.requiredLabel('start_date', 'Start Date')}</Label>
                      <Input
                        id="startDate"
                        type="date"
                        value={step1Data.startDate}
                        onChange={(e) => setStep1Data({ ...step1Data, startDate: e.target.value })}
                      />
                      {errors.startDate && <p className="text-destructive text-xs">{errors.startDate}</p>}
                      {workflowSettings.field('start_date')?.helperText && (
                        <p className="text-xs text-muted-foreground">{workflowSettings.field('start_date')?.helperText}</p>
                      )}
                    </div>
                    {isFieldEnabled('remote_work') && (
                      <div className="space-y-2">
                        <Label htmlFor="remoteWork">{workflowSettings.requiredLabel('remote_work', 'Remote Work')}</Label>
                        <FilterDropdown
                          ariaLabel="Select remote work mode"
                          value={step1Data.remoteWork}
                          onChange={(value) => setStep1Data({ ...step1Data, remoteWork: value })}
                          options={[
                            { value: '', label: 'Select option' },
                            { value: 'Yes', label: 'Yes' },
                            { value: 'No', label: 'No' },
                            { value: 'Hybrid', label: 'Hybrid' },
                          ]}
                        />
                        {errors.remoteWork && <p className="text-destructive text-xs">{errors.remoteWork}</p>}
                        {workflowSettings.field('remote_work')?.helperText && (
                          <p className="text-xs text-muted-foreground">{workflowSettings.field('remote_work')?.helperText}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {isFieldEnabled('onboarding_ticket') && (
                    <div className="space-y-2">
                      <Label htmlFor="onboardingTicket">{workflowSettings.requiredLabel('onboarding_ticket', 'Onboarding Ticket')} (REQ-XXXX)</Label>
                      <Input
                        id="onboardingTicket"
                        value={step1Data.onboardingTicket}
                        onChange={(e) => setStep1Data({ ...step1Data, onboardingTicket: formatTicketInput(e.target.value, 'onboarding') })}
                        onBlur={() => {
                          if (step1Data.onboardingTicket) {
                            validateTicket(step1Data.onboardingTicket, 'onboarding', 'onboardingTicket')
                          }
                        }}
                        placeholder="REQ-1234"
                      />
                      {errors.onboardingTicket && <p className="text-destructive text-xs">{errors.onboardingTicket}</p>}
                      {workflowSettings.field('onboarding_ticket')?.helperText && (
                        <p className="text-xs text-muted-foreground">{workflowSettings.field('onboarding_ticket')?.helperText}</p>
                      )}
                    </div>
                  )}

                  {suggestions.equipment.length > 0 && (
                    <div className="p-4 bg-muted/50 rounded-lg border">
                      <div className="text-sm font-semibold mb-2">Suggested Equipment:</div>
                      <div className="text-xs text-muted-foreground">
                        {suggestions.equipment.map((s) => (
                          <div key={`${s.equipmentType}-${s.specs || ''}-${s.count || ''}`}>
                            {s.count && s.count > 1 ? `${s.count}x ` : ''}{s.equipmentType}
                            {s.specs && ` (${s.specs})`}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {currentVisibleStep === 2 && (
                <div className="space-y-4">
                  {!step1Data.officeId ? (
                    <div className="text-center py-8 text-muted-foreground">
                      Please complete Step 1 first to select an office.
                    </div>
                  ) : (
                    <>
                      {/* Office Selector for Equipment - shown when no equipment or explicitly requested */}
                      <div className="space-y-2">
                        <Label htmlFor="equipmentOffice">Select Office for Equipment</Label>
                        {loadingOffices ? (
                          <div className="flex h-10 w-full items-center rounded-md border border-input bg-background px-3 py-2 text-sm text-muted-foreground">
                            Loading offices...
                          </div>
                        ) : (
                          <FilterDropdown
                            ariaLabel="Select office for equipment"
                            value={equipmentOfficeId || step1Data.officeId || ''}
                            onChange={(selectedOfficeId) => {
                              setEquipmentOfficeId(selectedOfficeId === step1Data.officeId ? '' : selectedOfficeId)
                            }}
                            options={[
                              { value: step1Data.officeId, label: offices.find(o => o.id === step1Data.officeId)?.name || 'Employee Office' },
                              ...offices.reduce<Array<{ value: string; label: string }>>((options, office) => {
                                if (office.id !== step1Data.officeId) {
                                  options.push({ value: office.id, label: office.name })
                                }
                                return options
                              }, []),
                            ]}
                          />
                        )}
                        <p className="text-xs text-muted-foreground">
                          {equipmentOfficeId 
                            ? `Browsing equipment from ${offices.find(o => o.id === equipmentOfficeId)?.name || 'selected office'}.`
                            : `Showing equipment from employee's office (${offices.find(o => o.id === step1Data.officeId)?.name || 'selected office'}).`}
                        </p>
                      </div>


                      {suggestions.equipment.length > 0 && (
                        <div className="p-4 bg-muted/50 rounded-lg border">
                          <div className="text-sm font-semibold mb-2">Suggested Equipment for {step1Data.jobTitle}:</div>
                          <div className="space-y-2 text-xs text-muted-foreground mb-3">
                            {Object.entries(
                              suggestions.equipment.reduce((acc: Record<string, typeof suggestions.equipment>, item) => {
                                const category = item.category || 'Other'
                                if (!acc[category]) acc[category] = []
                                acc[category].push(item)
                                return acc
                              }, {})
                            ).map(([category, items]) => (
                              <div key={category}>
                                <div className="font-semibold text-foreground">{category}:</div>
                                <div className="mt-1 space-y-1">
                                  {items.map((s) => (
                                    <div key={`${category}-${s.equipmentType}-${s.specs || ''}-${s.usedBy ?? s.count ?? 0}`}>
                                      {s.equipmentType}
                                {s.specs && ` (${s.specs})`}
                                      {` | Used by ${s.usedBy ?? s.count ?? 0} ${((s.usedBy ?? s.count ?? 0) === 1) ? 'Employee' : 'Employees'}`}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              const newSelectedEquipment = [...step2Data.selectedEquipment]
                              suggestions.equipment.forEach(sugg => {
                                const matchingEquipment = filteredEquipment.find(eq =>
                                  eq.equipmentType.name === sugg.equipmentType &&
                                  !newSelectedEquipment.some(se => se.equipmentId === eq.id)
                                )
                                if (matchingEquipment) {
                                  newSelectedEquipment.push({ equipmentId: matchingEquipment.id })
                                }
                              })
                              setStep2Data(prev => ({ ...prev, selectedEquipment: newSelectedEquipment }))
                              toast.showInfo('Suggested equipment added to selection.')
                            }}
                          >
                            Auto-select Suggested
                          </Button>
                        </div>
                      )}

                      <div className="space-y-3">
                        <Label>Select Equipment (Optional)</Label>
                        
                        {/* Tabs */}
                        <div className="border-b border-border">
                          <div className="flex gap-1">
                            <button type="button"
                              onClick={() => setEquipmentViewTab('search')}
                              className={`
                                px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px
                                ${equipmentViewTab === 'search'
                                  ? 'border-primary text-foreground'
                                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                                }
                              `}
                            >
                              Search
                            </button>
                            <button type="button"
                              onClick={() => setEquipmentViewTab('inventory')}
                              className={`
                                px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px
                                ${equipmentViewTab === 'inventory'
                                  ? 'border-primary text-foreground'
                                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                                }
                              `}
                            >
                              From Inventory
                            </button>
                          </div>
                        </div>

                        {/* Tab Content */}
                        {equipmentViewTab === 'add' ? (
                          /* +Add New Tab */
                          <div className="space-y-4">
                            <div className="space-y-3">
                              <Label htmlFor="newCategory">Category *</Label>
                              <Select
                                id="newCategory"
                                value={newEquipmentForm.category}
                                onChange={(e) => {
                                  setNewEquipmentForm({ ...newEquipmentForm, category: e.target.value, equipmentTypeId: '' })
                                }}
                                className="w-full"
                              >
                                <option value="">Select category</option>
                                {Array.from(equipmentTypes.reduce<Set<string>>((categories, equipmentType) => {
                                  const category = equipmentType.category
                                  const categoryObj = equipmentCategories.find(c => c.name === category)
                                  if (category && (!categoryObj || categoryObj.assignmentType !== 'OFFICE')) {
                                    categories.add(category)
                                  }
                                  return categories
                                }, new Set())).map(category => (
                                    <option key={category} value={category}>{category}</option>
                                  ))}
                              </Select>
                            </div>

                            {newEquipmentForm.category && (
                              <div className="space-y-3">
                                <Label htmlFor="newEquipmentType">Equipment Type *</Label>
                                <Select
                                  id="newEquipmentType"
                                  value={newEquipmentForm.equipmentTypeId}
                                  onChange={(e) => {
                                    const selectedType = equipmentTypes.find(et => et.id === e.target.value)
                                    setNewEquipmentForm({
                                      ...newEquipmentForm,
                                      equipmentTypeId: e.target.value,
                                      cpu: selectedType?.defaultCpu || '',
                                      ram: selectedType?.defaultRam || '',
                                      storage: selectedType?.defaultStorage || '',
                                      gpu: selectedType?.defaultGpu || '',
                                    })
                                  }}
                                  className="w-full"
                                >
                                  <option value="">Select equipment type</option>
                                  {equipmentTypes.reduce<JSX.Element[]>((options, type) => {
                                    if (type.category !== newEquipmentForm.category) {
                                      return options
                                    }

                                    options.push(
                                      <option key={type.id} value={type.id}>{type.name}</option>
                                    )
                                    return options
                                  }, [])}
                                </Select>
                              </div>
                            )}

                            {newEquipmentForm.equipmentTypeId && (
                              <>
                                {/* Specs Form - Only for Workstations/Laptops/Phones */}
                                {(() => {
                                  const selectedType = equipmentTypes.find(et => et.id === newEquipmentForm.equipmentTypeId)
                                  const isWorkstationOrLaptop = selectedType?.category === 'Workstations' || selectedType?.category === 'Laptops'
                                  const isPhone = selectedType?.category === 'Phones'
                                  
                                  if (!isWorkstationOrLaptop && !isPhone) return null

                                  const specTypes = new Set(isWorkstationOrLaptop ? ['CPU', 'RAM', 'STORAGE', 'GPU'] : ['STORAGE'])
                                  const uniqueSpecTypes = Array.from(equipmentSpecs.reduce<Set<string>>((types, spec) => {
                                    if (specTypes.has(spec.type)) {
                                      types.add(spec.type)
                                    }
                                    return types
                                  }, new Set()))

                                  return (
                                    <div className="space-y-3 border rounded-lg p-4">
                                      <Label>Specifications</Label>
                                      {uniqueSpecTypes.map(specType => {
                                        const specKey = specType.toLowerCase() as 'cpu' | 'ram' | 'storage' | 'gpu'
                                        const customKey = `custom${specType.charAt(0)}${specType.slice(1).toLowerCase()}` as 'customCpu' | 'customRam' | 'customStorage' | 'customGpu'
                                        const currentValue = newEquipmentForm[specKey]
                                        const isCustom = currentValue === 'CUSTOM'
                                        const availableValues = equipmentSpecs.reduce<string[]>((values, spec) => {
                                          if (spec.type === specType && spec.value !== 'CUSTOM') {
                                            values.push(spec.value)
                                          }
                                          return values
                                        }, [])
                                        
                                        return (
                                          <div key={specType} className="space-y-2">
                                            <Label htmlFor={`spec-${specType}`}>{specType}</Label>
                                            {!isCustom ? (
                                              <Select
                                                id={`spec-${specType}`}
                                                value={currentValue}
                                                onChange={(e) => {
                                                  if (e.target.value === 'CUSTOM') {
                                                    setNewEquipmentForm({ ...newEquipmentForm, [specKey]: 'CUSTOM', [customKey]: '' })
                                                  } else {
                                                    setNewEquipmentForm({ ...newEquipmentForm, [specKey]: e.target.value, [customKey]: '' })
                                                  }
                                                }}
                                                className="w-full"
                                              >
                                                <option value="">Select {specType}</option>
                                                {availableValues.map(value => (
                                                  <option key={value} value={value}>{value}</option>
                                                ))}
                                                <option value="CUSTOM">Custom...</option>
                                              </Select>
                                            ) : (
                                              <Input
                                                id={`spec-${specType}-custom`}
                                                value={newEquipmentForm[customKey]}
                                                onChange={(e) => setNewEquipmentForm({ ...newEquipmentForm, [customKey]: e.target.value })}
                                                placeholder={`Enter custom ${specType}`}
                                              />
                                            )}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )
                                })()}

                                <div className="space-y-3">
                                  <Label htmlFor="purchaseTicket">Purchase Ticket *</Label>
                                  <Input
                                    id="purchaseTicket"
                                    value={newEquipmentForm.purchaseTicket}
                                    onChange={(e) => setNewEquipmentForm({ ...newEquipmentForm, purchaseTicket: formatTicketInput(e.target.value, 'purchase') })}
                                    placeholder="PUR-1234"
                                  />
                                </div>

                                <Button
                                  type="button"
                                  onClick={() => {
                                    if (!newEquipmentForm.category || !newEquipmentForm.equipmentTypeId || !newEquipmentForm.purchaseTicket) {
                                      toast.showWarning('Please fill in all required fields (Category, Equipment Type, and Purchase Ticket).')
                                      return
                                    }
                                    setStep2Data(prev => ({
                                      ...prev,
                                      newEquipment: [...prev.newEquipment, { ...newEquipmentForm, localId: createLocalEquipmentId() }],
                                    }))
                                    setNewEquipmentForm({
                                      category: '',
                                      equipmentTypeId: '',
                                      cpu: '',
                                      ram: '',
                                      storage: '',
                                      gpu: '',
                                      customCpu: '',
                                      customRam: '',
                                      customStorage: '',
                                      customGpu: '',
                                      purchaseTicket: '',
                                    })
                                    toast.showSuccess('Equipment added to list.')
                                  }}
                                  className="w-full"
                                >
                                  Add to List
                                </Button>
                              </>
                            )}

                            {/* Equipment List */}
                            {step2Data.newEquipment.length > 0 && (
                              <div className="space-y-2">
                                <Label>New Equipment to Create ({step2Data.newEquipment.length})</Label>
                                <div className="border rounded-lg p-3 max-h-48 overflow-y-auto space-y-2">
                                  {step2Data.newEquipment.map((item, index) => {
                                    const type = equipmentTypes.find(et => et.id === item.equipmentTypeId)
                                    return (
                                      <div key={item.localId || `${item.equipmentTypeId}-${item.purchaseTicket}`} className="flex items-center justify-between p-2 bg-muted/50 rounded">
                                        <div className="flex-1">
                                          <div className="text-sm font-medium">{type?.name || 'Unknown Type'}</div>
                                          <div className="text-xs text-muted-foreground">
                                            {item.customCpu || item.cpu} {item.customRam || item.ram} {item.customStorage || item.storage} {item.customGpu || item.gpu}
                                          </div>
                                          <div className="text-xs text-muted-foreground">Ticket: {item.purchaseTicket}</div>
                                        </div>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => {
                                            setStep2Data(prev => ({
                                              ...prev,
                                              newEquipment: prev.newEquipment.filter((_, i) => i !== index),
                                            }))
                                          }}
                                        >
                                          <X className="h-4 w-4" />
                                        </Button>
                                      </div>
                                    )
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : equipmentRows.length === 0 && accessoryRows.length === 0 ? (
                          <div className="text-center py-8 space-y-3">
                            <p className="text-muted-foreground text-sm">
                              No available equipment in {equipmentOfficeId 
                                ? offices.find(o => o.id === equipmentOfficeId)?.name || 'selected office'
                                : offices.find(o => o.id === step1Data.officeId)?.name || 'selected office'}.
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Use the office selector above to browse equipment from other offices.
                            </p>
                          </div>
                        ) : (
                          <>
                            {equipmentViewTab === 'search' ? (
                              <div className="space-y-3">
                                <div className="space-y-2">
                                  <Label htmlFor="equipmentIdentifierSearch">Search by identifier</Label>
                                  <div className="relative">
                                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                    <Input id="equipmentIdentifierSearch" value={equipmentSearchQuery} onChange={(event) => setEquipmentSearchQuery(event.target.value)} placeholder="Search asset tag, serial number, or IMEI..." className="pl-9" />
                                  </div>
                                  <p className="text-xs text-muted-foreground">Searches in-stock equipment and accessories in the selected office.</p>
                                </div>
                                <AssignmentInventoryTable rows={equipmentSearchResults} selectedEquipmentIds={selectedEquipmentIds} selectedAccessoryIds={selectedAccessoryIds} onToggle={toggleAssignmentInventoryRow} emptyMessage={equipmentSearchQuery.trim() ? 'No in-stock equipment or accessories match this identifier.' : 'Enter an asset tag, serial number, or IMEI to find an assignable item.'} />
                              </div>
                            ) : (
                              <div className="space-y-4">
                                <div className="grid gap-3 md:grid-cols-3">
                                  <div className="space-y-2"><Label>Category</Label><FilterDropdown ariaLabel="Select inventory category" value={inventoryKind} onChange={(value) => { setInventoryKind(value as AssignmentInventoryKind); setInventoryCategory(''); setInventoryProduct('') }} options={[{ value: 'equipment', label: 'Equipment' }, { value: 'accessory', label: 'Accessories' }]} /></div>
                                  <div className="space-y-2"><Label>Sub-category</Label><FilterDropdown ariaLabel="Select inventory sub-category" value={inventoryCategory} onChange={(value) => { setInventoryCategory(value); setInventoryProduct('') }} options={[{ value: '', label: 'Select sub-category' }, ...inventoryCategories.map((category) => ({ value: category, label: category }))]} /></div>
                                  <div className="space-y-2"><Label>Product</Label><FilterDropdown ariaLabel="Select inventory product" value={inventoryProduct} onChange={setInventoryProduct} options={[{ value: '', label: inventoryCategory ? 'Select product' : 'Select a sub-category first' }, ...inventoryProducts.map((product) => ({ value: product, label: product }))]} /></div>
                                </div>
                                <AssignmentInventoryTable rows={inventoryResults} selectedEquipmentIds={selectedEquipmentIds} selectedAccessoryIds={selectedAccessoryIds} onToggle={toggleAssignmentInventoryRow} emptyMessage={inventoryCategory && inventoryProduct ? 'No in-stock items match this selection in the selected office.' : 'Select a category, sub-category, and product to see available inventory.'} />
                              </div>
                            )}
                          </>
                        )}
                        <AddedEquipmentList
                          rows={addedInventoryRows}
                          onRemove={(row) => toggleAssignmentInventoryRow(row, false)}
                        />
                      </div>

                      {false && <div className="space-y-3 rounded-lg border p-3">
                        <div><Label>Accessories (Optional)</Label><p className="text-xs text-muted-foreground">Select individual accessories available in the chosen office.</p></div>
                        <Select value={accessoryProductFilter} onChange={(event) => setAccessoryProductFilter(event.target.value)}>
                          <option value="">All accessory products</option>
                          {accessoryProducts.map((product) => <option key={product} value={product}>{product}</option>)}
                        </Select>
                        {loadingAccessories ? <div className="py-3 text-sm text-muted-foreground">Loading accessories...</div> : availableAccessories.length === 0 ? <div className="py-3 text-sm text-muted-foreground">No accessories are in stock for this office and product.</div> : (
                          <div className="max-h-52 space-y-1 overflow-y-auto rounded-md border p-2">
                            {availableAccessories.map((item) => {
                              const selected = (step2Data.selectedAccessories || []).some((entry) => entry.accessoryId === item.id)
                              return <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded p-2 hover:bg-accent"><Checkbox checked={selected} onCheckedChange={(checked) => setStep2Data((previous) => ({ ...previous, selectedAccessories: checked ? [...(previous.selectedAccessories || []), { accessoryId: item.id }] : (previous.selectedAccessories || []).filter((entry) => entry.accessoryId !== item.id) }))} /><div className="min-w-0 flex-1"><div className="text-sm font-medium">{item.name}</div><div className="text-xs text-muted-foreground">{item.assetTag || 'No asset tag'}{item.serialNumber ? ` · S/N: ${item.serialNumber}` : ''} · {item.accessoryCategory?.name || item.category || 'Uncategorized'}</div></div></label>
                            })}
                          </div>
                        )}
                      </div>}
                    </>
                  )}
                </div>
              )}

              {currentVisibleStep === 3 && (
                <div className="space-y-4">
                  {suggestions.licenses.length > 0 && (
                    <div className="p-4 bg-muted/50 rounded-lg border">
                      <div className="text-sm font-semibold mb-2">Suggested Licenses for {step1Data.jobTitle}:</div>
                      <div className="text-xs text-muted-foreground mb-3">
                        {suggestions.licenses.map((s) => (
                          <div key={s.licenseName}>{s.licenseName}</div>
                        ))}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const newSelectedLicenses = [...step3Data.selectedLicenses]
                          suggestions.licenses.forEach(sugg => {
                            const matchingLicense = availableLicenses.find(lic =>
                              lic.name === sugg.licenseName &&
                              !newSelectedLicenses.some(sl => sl.licenseId === lic.id)
                            )
                            if (matchingLicense) {
                              newSelectedLicenses.push({ licenseId: matchingLicense.id })
                            }
                          })
                          setStep3Data({ selectedLicenses: newSelectedLicenses })
                          toast.showInfo('Suggested licenses added to selection.')
                        }}
                      >
                        Auto-select Suggested
                      </Button>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label>Select Licenses (Optional)</Label>
                    
                    {/* Search Input */}
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input type="text" placeholder="Search by name, category, or key..." value={licenseSearchQuery} onChange={(e) => setLicenseSearchQuery(e.target.value)} className="pl-9" />
                      </div>
                      <FilterDropdown ariaLabel="Filter onboarding licenses by category" value={licenseCategoryFilter} onChange={setLicenseCategoryFilter} options={[{ value: '', label: 'All Categories' }, ...Array.from(new Map(allLicenses.map((license) => [license.category.id, license.category])).values()).map((category) => ({ value: category.id, label: category.name }))]} />
                    </div>

                    {licenseInventorySettings.mode === 'INFORMATIVE' ? (
                      licenseProducts.length === 0 ? <div className="py-8 text-center text-sm text-muted-foreground">No available licenses.</div> : <div className="max-h-72 overflow-y-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead className="w-10" /><TableHead>License</TableHead><TableHead>Category</TableHead></TableRow></TableHeader><TableBody>{licenseProducts.map((product) => { const license = product.licenses[0]; const selected = Boolean(license && step3Data.selectedLicenses.some((item) => item.licenseId === license.id)); return <TableRow key={product.id} className="cursor-pointer" onClick={() => license && setStep3Data({ selectedLicenses: selected ? step3Data.selectedLicenses.filter((item) => item.licenseId !== license.id) : [...step3Data.selectedLicenses, { licenseId: license.id }] })}><TableCell><Checkbox checked={selected} aria-label={`Select ${product.name}`} /></TableCell><TableCell className="font-medium">{product.name}</TableCell><TableCell>{product.category.name}</TableCell></TableRow> })}</TableBody></Table></div>
                    ) : !selectedLicenseProductId ? (
                      licenseProducts.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground text-sm">
                        {licenseSearchQuery.trim() 
                          ? `No licenses found matching "${licenseSearchQuery}".`
                          : 'No available licenses.'}
                      </div>
                      ) : <div className="overflow-hidden rounded-lg border border-border/80"><Table><TableHeader><TableRow className="bg-muted/40"><TableHead>Product</TableHead><TableHead>Category</TableHead><TableHead className="text-right">In Total</TableHead></TableRow></TableHeader><TableBody>{licenseProducts.map((product) => <TableRow key={product.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setSelectedLicenseProductId(product.id)}><TableCell className="font-medium">{product.name}</TableCell><TableCell>{product.category.name}</TableCell><TableCell className="text-right tabular-nums">{product.licenses.length}</TableCell></TableRow>)}</TableBody></Table></div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between"><Button type="button" variant="ghost" size="sm" onClick={() => setSelectedLicenseProductId(null)}><ChevronLeft className="mr-1 h-4 w-4" />Products</Button><span className="text-sm font-medium">{licenseProducts.find((product) => product.id === selectedLicenseProductId)?.name}</span></div>
                        <div className="grid gap-2 md:grid-cols-4">
                          <Input placeholder="Key / Seat" value={licenseKeyFilter} onChange={(event) => setLicenseKeyFilter(event.target.value)} />
                          <FilterDropdown ariaLabel="Filter licenses by status" value={licenseStatusFilter} onChange={setLicenseStatusFilter} options={[{ value: '', label: 'All Statuses' }, ...Array.from(new Set(licenseProducts.find((product) => product.id === selectedLicenseProductId)?.licenses.map((license) => license.status) || [])).map((status) => ({ value: status, label: status.replaceAll('_', ' ') }))]} />
                          <DateInput value={licenseStartFilter} onChange={setLicenseStartFilter} aria-label="Start date from" />
                          <DateInput value={licenseExpiryFilter} onChange={setLicenseExpiryFilter} aria-label="Expiration date to" />
                        </div>
                        <div className="max-h-64 overflow-y-auto rounded-lg border border-border/80"><Table><TableHeader><TableRow className="bg-muted/40"><TableHead className="w-10" /><TableHead>Key / Seat</TableHead><TableHead>Status</TableHead><TableHead>Start</TableHead><TableHead>Expires</TableHead></TableRow></TableHeader><TableBody>{filteredLicenses.map((license) => { const selected = step3Data.selectedLicenses.some((item) => item.licenseId === license.id); return <TableRow key={license.id} className="cursor-pointer" onClick={() => setStep3Data({ selectedLicenses: selected ? step3Data.selectedLicenses.filter((item) => item.licenseId !== license.id) : [...step3Data.selectedLicenses, { licenseId: license.id }] })}><TableCell><Checkbox checked={selected} aria-label={`Select ${license.licenseKey || license.name}`} /></TableCell><TableCell className="font-mono text-xs">{license.licenseKey || 'Seat'}</TableCell><TableCell>{license.status.replaceAll('_', ' ')}</TableCell><TableCell>{license.startDate ? license.startDate.slice(0, 10) : '-'}</TableCell><TableCell>{license.expirationDate ? license.expirationDate.slice(0, 10) : 'No expiration'}</TableCell></TableRow> })}</TableBody></Table></div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {currentVisibleStep === 4 && (
                <DetailSidePanelSections>
                  <div className="space-y-3">
                    <h3 className="text-lg font-semibold">Employee Information</h3>
                    <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                      <div>
                        <div className="text-muted-foreground">Name</div>
                        <div className="font-medium">{step1Data.name}</div>
                      </div>
                      {isFieldEnabled('job_title') && (
                        <div>
                          <div className="text-muted-foreground">{workflowSettings.label('job_title', 'Job Title')}</div>
                          <div className="font-medium">{step1Data.jobTitle || '-'}</div>
                        </div>
                      )}
                      <div>
                        <div className="text-muted-foreground">{workflowSettings.label('office', 'Office')}</div>
                        <div className="font-medium">{offices.find(o => o.id === step1Data.officeId)?.name}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">{workflowSettings.label('start_date', 'Start Date')}</div>
                        <div className="font-medium">{step1Data.startDate}</div>
                      </div>
                      {isFieldEnabled('entity') && step1Data.entity && (
                        <div>
                          <div className="text-muted-foreground">{workflowSettings.label('entity', 'Entity')}</div>
                          <div className="font-medium">{step1Data.entity}</div>
                        </div>
                      )}
                      {isFieldEnabled('remote_work') && step1Data.remoteWork && (
                        <div>
                          <div className="text-muted-foreground">{workflowSettings.label('remote_work', 'Remote Work')}</div>
                          <div className="font-medium">{step1Data.remoteWork}</div>
                        </div>
                      )}
                      {isFieldEnabled('department') && step1Data.department && (
                        <div>
                          <div className="text-muted-foreground">{workflowSettings.label('department', 'Department')}</div>
                          <div className="font-medium">{step1Data.department}</div>
                        </div>
                      )}
                      {isFieldEnabled('line_manager') && step1Data.lineManager && (
                        <div>
                          <div className="text-muted-foreground">{workflowSettings.label('line_manager', 'Line Manager')}</div>
                          <div className="font-medium">{step1Data.lineManager}</div>
                        </div>
                      )}
                      {isFieldEnabled('onboarding_ticket') && step1Data.onboardingTicket && (
                        <div>
                          <div className="text-muted-foreground">{workflowSettings.label('onboarding_ticket', 'Onboarding Ticket')}</div>
                          <div className="font-medium">{step1Data.onboardingTicket}</div>
                        </div>
                      )}
                    </div>
                  </div>

                  {equipmentStepEnabled && (
                  <div className="space-y-3">
                    <h3 className="text-lg font-semibold">
                      {workflowSettings.label('equipment_assignment', 'Equipment')} ({step2Data.selectedEquipment.length + step2Data.selectedAccessories.length + step2Data.newEquipment.length} items)
                    </h3>
                    {step2Data.selectedEquipment.length === 0 && step2Data.selectedAccessories.length === 0 && step2Data.newEquipment.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No equipment selected.</p>
                    ) : (
                      <div className="space-y-2">
                        {step2Data.selectedEquipment.map((se) => {
                          const eq = allEquipment.find(e => e.id === se.equipmentId)
                          return eq ? (
                            <div key={se.equipmentId} className="text-sm p-2 bg-muted/50 rounded">
                              {eq.equipmentType.name} {eq.serialNumber && `(S/N: ${eq.serialNumber})`}
                            </div>
                          ) : null
                        })}
                        {step2Data.selectedAccessories.map((selection) => {
                          const accessory = allAccessories.find((item) => item.id === selection.accessoryId)
                          return accessory ? (
                            <div key={selection.accessoryId} className="rounded bg-muted/50 p-2 text-sm">
                              {accessory.name} {accessory.assetTag ? `(${accessory.assetTag})` : accessory.serialNumber ? `(S/N: ${accessory.serialNumber})` : ''}
                              <div className="text-xs text-muted-foreground">Accessory · {accessory.accessoryCategory?.name || accessory.category || 'Uncategorized'}</div>
                            </div>
                          ) : null
                        })}
                        {step2Data.newEquipment.map((item) => {
                          const type = equipmentTypes.find(et => et.id === item.equipmentTypeId)
                          return (
                            <div key={item.localId || `new-${item.equipmentTypeId}-${item.purchaseTicket}`} className="text-sm p-2 bg-muted/50 rounded">
                              <div className="font-medium">{type?.name || 'Unknown Type'} (New)</div>
                              <div className="text-xs text-muted-foreground">
                                {[item.customCpu || item.cpu, item.customRam || item.ram, item.customStorage || item.storage, item.customGpu || item.gpu]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </div>
                              <div className="text-xs text-muted-foreground">Ticket: {item.purchaseTicket}</div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  )}

                  {licenseStepEnabled && (
                  <div className="space-y-3">
                    <h3 className="text-lg font-semibold">{workflowSettings.label('license_assignment', 'Licenses')} ({step3Data.selectedLicenses.length} items)</h3>
                    {step3Data.selectedLicenses.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No licenses selected.</p>
                    ) : (
                      <div className="space-y-2">
                        {step3Data.selectedLicenses.map((sl) => {
                          const lic = allLicenses.find(l => l.id === sl.licenseId)
                          return lic ? (
                            <div key={sl.licenseId} className="text-sm p-2 bg-muted/50 rounded">
                              {lic.name} ({lic.category.name})
                            </div>
                          ) : null
                        })}
                      </div>
                    )}
                  </div>
                  )}
                </DetailSidePanelSections>
              )}
            </>
          )}
        </div>

        {/* Navigation Buttons */}
        <div className="flex justify-between mt-6">
          <Button onClick={handleBack} disabled={currentStepIndex === 0 || submitting} variant="outline">
            <ChevronLeft className="h-4 w-4 mr-2" /> Back
          </Button>
          {!isLastVisibleStep ? (
            <Button onClick={handleNext} disabled={submitting}>
              Next <ChevronRight className="h-4 w-4 ml-2" />
            </Button>
          ) : (
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Completing...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4 mr-2" /> Complete Onboarding
                </>
              )}
            </Button>
          )}
        </div>
    </DetailSidePanel>
    <WorkflowCompletionDialog
      open={Boolean(completion)}
      onOpenChange={(nextOpen) => { if (!nextOpen) setCompletion(null) }}
      kind="onboarding"
      employeeId={completion?.employeeId || ''}
      employeeName={completion?.employeeName || ''}
      documentId={completion?.documentId}
      documentFileName={completion?.documentFileName}
      documentError={completion?.documentError}
    />
    </>
  )
}

function AddedEquipmentList({ rows, onRemove }: { rows: AssignmentInventoryRow[]; onRemove: (row: AssignmentInventoryRow) => void }) {
  if (rows.length === 0) return null

  return (
    <div className="space-y-2 rounded-lg border border-border/80 bg-muted/20 p-3">
      <div>
        <Label>Added Equipment ({rows.length})</Label>
        <p className="text-xs text-muted-foreground">These items will be assigned when onboarding is completed.</p>
      </div>
      <div className="max-h-56 space-y-2 overflow-y-auto">
        {rows.map((row) => (
          <div key={`added-${row.kind}-${row.id}`} className="flex items-center justify-between gap-3 rounded-md border bg-background p-2.5">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{row.name}</div>
              <div className="truncate text-xs text-muted-foreground">
                {[row.category, row.assetTag ? `Asset: ${row.assetTag}` : null, row.serialNumber ? `S/N: ${row.serialNumber}` : null, row.imei ? `IMEI: ${row.imei}` : null].filter(Boolean).join(' · ')}
              </div>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => onRemove(row)}>Remove</Button>
          </div>
        ))}
      </div>
    </div>
  )
}

interface Accessory {
  id: string
  name: string
  assetTag: string | null
  serialNumber: string | null
  status: string
  category: string | null
  accessoryCategory: { id: string; name: string } | null
  office: Office
}

export function OnboardingWizard(props: OnboardingWizardProps) {
  return useOnboardingWizard(props)
}
