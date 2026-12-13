'use client'

import { useEffect, useId, useRef, useState, type SetStateAction } from 'react'
import Image from 'next/image'
import { useSession } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ArrowDown, ArrowUp, Cpu, FolderPlus, HardDrive, Memory, Monitor, Package, PencilSimple, Plus, Gear, Trash } from '@phosphor-icons/react'
import { useToast } from '@/components/providers/toast-context'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CategoryIcon } from '@/components/categories/category-icon'
import { CategoryIconPicker, type CategoryIconPickerValue } from '@/components/categories/category-icon-picker'
import { DEFAULT_CATEGORY_ICON_KEY, defaultCategoryIconKey } from '@/lib/category-icons'
import { DEFAULT_EQUIPMENT_CATEGORIES } from '@/lib/default-equipment-categories'

const Edit = PencilSimple
const MemoryStick = Memory
const Settings = Gear
const Trash2 = Trash

interface EquipmentType {
  id: string
  name: string
  category: string
  isCustom: boolean
  officeId: string | null
  defaultCpu: string | null
  defaultRam: string | null
  defaultStorage: string | null
  defaultGpu: string | null
  imagePath?: string | null
  imageFileName?: string | null
  imageMimeType?: string | null
  office: { id: string; name: string } | null
  equipmentCategory?: EquipmentCategoryOption | null
}

const CATEGORIES = DEFAULT_EQUIPMENT_CATEGORIES.map((category) => category.name)
const EMPTY_ICON_VALUE: CategoryIconPickerValue = { iconType: 'POOL', iconKey: DEFAULT_CATEGORY_ICON_KEY, iconSvg: '' }
const SPEC_TYPES: Array<{ value: 'CPU' | 'RAM' | 'STORAGE' | 'GPU'; label: string }> = [
  { value: 'CPU', label: 'CPU' },
  { value: 'RAM', label: 'RAM' },
  { value: 'STORAGE', label: 'Storage' },
  { value: 'GPU', label: 'GPU' },
]

interface EquipmentCategoryOption {
  id: string
  name: string
  assignmentType: string
  requiresSerialNumber?: boolean
  requiresImei?: boolean
  iconType?: 'POOL' | 'CUSTOM_SVG'
  iconKey?: string | null
  iconSvg?: string | null
}

interface EquipmentSpec {
  id: string
  type: 'CPU' | 'RAM' | 'STORAGE' | 'GPU'
  value: string
  order: number
}

interface CategoryManagementData {
  categories: string[]
  categoryObjects: EquipmentCategoryOption[]
}

const dispatchCategoryChange = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('equipmentCategoriesChanged'))
  }
}

const getCategoryColor = (category: string) => {
  const colorMap: Record<string, string> = {
    Laptops: 'bg-gray-100 border-gray-300 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300',
    Workstations: 'bg-gray-200 border-gray-400 text-gray-800 dark:bg-gray-700 dark:border-gray-500 dark:text-gray-200',
    Monitors: 'bg-gray-50 border-gray-200 text-gray-600 dark:bg-gray-900 dark:border-gray-700 dark:text-gray-400',
    Accessories: 'bg-gray-300 border-gray-500 text-gray-900 dark:bg-gray-600 dark:border-gray-400 dark:text-gray-100',
    Phones: 'bg-gray-100 border-gray-300 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300',
  }
  return colorMap[category] || 'bg-gray-100 border-gray-300 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300'
}

const getEquipmentTypeSpecsEntries = (type: EquipmentType): Array<[string, string]> => {
  const entries: Array<[string, string]> = []

  if (type.defaultCpu) entries.push(['CPU', type.defaultCpu])
  if (type.defaultRam) entries.push(['RAM', type.defaultRam])
  if (type.defaultStorage) entries.push(['Storage', type.defaultStorage])
  if (type.defaultGpu) entries.push(['GPU', type.defaultGpu])

  return entries
}

function EquipmentTypeSpecsPopover({ type }: { type: EquipmentType }) {
  const [open, setOpen] = useState(false)
  const contentId = useId()
  const entries = getEquipmentTypeSpecsEntries(type)

  if (entries.length === 0) {
    return <span className="text-xs text-muted-foreground">Not set</span>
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
            <span className="sr-only"> specifications for {type.name}</span>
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
          <div className="mb-2 text-xs font-semibold">Specifications</div>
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

function virtualCategory(name: string): EquipmentCategoryOption {
  return {
    id: `virtual-${name}`,
    name,
    assignmentType: 'EMPLOYEE',
    requiresSerialNumber: false,
    requiresImei: /phone|mobile|tablet/i.test(name),
    iconType: 'POOL',
    iconKey: defaultCategoryIconKey(name),
    iconSvg: null,
  }
}

function categoryIconValue(category?: EquipmentCategoryOption | null): CategoryIconPickerValue {
  return {
    iconType: category?.iconType === 'CUSTOM_SVG' ? 'CUSTOM_SVG' : 'POOL',
    iconKey: category?.iconKey || defaultCategoryIconKey(category?.name),
    iconSvg: category?.iconSvg || '',
  }
}

function normalizeIsCustom(value: unknown) {
  return value === true || value === 'true' || value === 1 || value === '1'
}

function readEquipmentTypesPayload(data: unknown): EquipmentType[] {
  const payload = data as { equipmentTypes?: unknown; items?: unknown; data?: unknown } | null
  const items = Array.isArray(data)
    ? data
    : Array.isArray(payload?.equipmentTypes)
      ? payload.equipmentTypes
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.data)
          ? payload.data
          : []

  return items.flatMap((item) => {
    const raw = item as Partial<EquipmentType> & Record<string, unknown>
    const equipmentCategory = raw.equipmentCategory as EquipmentCategoryOption | null | undefined
    const equipmentType = {
      ...raw,
      id: String(raw.id || ''),
      name: String(raw.name || ''),
      category: String(raw.category || equipmentCategory?.name || 'Uncategorized'),
      isCustom: normalizeIsCustom(raw.isCustom),
      officeId: typeof raw.officeId === 'string' ? raw.officeId : null,
      defaultCpu: typeof raw.defaultCpu === 'string' ? raw.defaultCpu : null,
      defaultRam: typeof raw.defaultRam === 'string' ? raw.defaultRam : null,
      defaultStorage: typeof raw.defaultStorage === 'string' ? raw.defaultStorage : null,
      defaultGpu: typeof raw.defaultGpu === 'string' ? raw.defaultGpu : null,
      office: raw.office || null,
      equipmentCategory: equipmentCategory || null,
    } as EquipmentType
    return equipmentType.id && equipmentType.name ? [equipmentType] : []
  })
}

function buildCategoryManagementData(dbCategories: EquipmentCategoryOption[], equipmentTypes: EquipmentType[]): CategoryManagementData {
  const uniqueCategoriesFromTypes = Array.from(new Set(equipmentTypes.map((type) => type.category)))
  const categories = Array.from(new Set([
    ...CATEGORIES,
    ...dbCategories.map((category) => category.name),
    ...uniqueCategoriesFromTypes,
  ])).sort()
  const categoryMap = new Map(dbCategories.map((category) => [category.name, category]))

  return {
    categories,
    categoryObjects: categories.map((name) => categoryMap.get(name) || virtualCategory(name)),
  }
}

// Specs Management Component
interface SpecsManagementContentProps {
  specs: EquipmentSpec[]
  onRefresh: () => void
  canManageEquipmentTypes: boolean
}

function useSpecsManagementContent({ 
  specs, 
  onRefresh,
  canManageEquipmentTypes 
}: SpecsManagementContentProps) {
  const toast = useToast()
  const [editingSpec, setEditingSpec] = useState<EquipmentSpec | null>(null)
  const [formData, setFormData] = useState({
    type: 'CPU' as 'CPU' | 'RAM' | 'STORAGE' | 'GPU',
    value: '',
  })
  const [saving, setSaving] = useState(false)
  const [draggedSpec, setDraggedSpec] = useState<string | null>(null)
  const [draggedOverSpec, setDraggedOverSpec] = useState<string | null>(null)

  const groupedSpecs = specs.reduce((acc, spec) => {
    if (!acc[spec.type]) {
      acc[spec.type] = []
    }
    acc[spec.type].push(spec)
    return acc
  }, {} as Record<string, EquipmentSpec[]>)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canManageEquipmentTypes) return

    setSaving(true)
    try {
      const url = editingSpec ? `/api/equipment-specs/${editingSpec.id}` : '/api/equipment-specs'
      const method = editingSpec ? 'PUT' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          editingSpec
            ? formData // When editing, don't send order
            : {
                ...formData,
                order: 0, // Backend will auto-calculate order for new specs
              }
        ),
      })

      if (res.ok) {
        toast.showSuccess(editingSpec ? 'Spec updated successfully' : 'Spec created successfully')
        setEditingSpec(null)
        setFormData({ ...formData, value: '' }) // Keep the type, only reset the value
        onRefresh()
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('equipmentSpecsChanged'))
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save spec')
      }
    } catch (error) {
      console.error('Failed to save spec:', error)
      toast.showError('Failed to save spec')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!canManageEquipmentTypes) return

    toast.showConfirm(
      'Are you sure you want to delete this spec? This action cannot be undone.',
      async () => {
        try {
          const res = await fetch(`/api/equipment-specs/${id}`, { method: 'DELETE' })
          if (res.ok) {
            toast.showSuccess('Spec deleted successfully')
            onRefresh()
            // Dispatch event to notify other components
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('equipmentSpecsChanged'))
            }
          } else {
            const error = await res.json()
            toast.showError(error.error || 'Failed to delete spec')
          }
        } catch (error) {
          console.error('Failed to delete spec:', error)
          toast.showError('Failed to delete spec')
        }
      }
    )
  }

  const handleEdit = (spec: EquipmentSpec) => {
    setEditingSpec(spec)
    setFormData({
      type: spec.type,
      value: spec.value,
    })
  }

  const handleDragStart = (e: React.DragEvent, specId: string) => {
    setDraggedSpec(specId)
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDragOver = (e: React.DragEvent, specId: string) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDraggedOverSpec(specId)
  }

  const handleDragLeave = () => {
    setDraggedOverSpec(null)
  }

  const handleDragEnd = () => {
    setDraggedSpec(null)
    setDraggedOverSpec(null)
  }

  const moveSpec = async (
    specId: string,
    type: 'CPU' | 'RAM' | 'STORAGE' | 'GPU',
    direction: -1 | 1
  ) => {
    if (!canManageEquipmentTypes) return
    const typeSpecs = [...(groupedSpecs[type] || [])].sort((a, b) => a.order - b.order)
    const currentIndex = typeSpecs.findIndex((spec) => spec.id === specId)
    const targetIndex = currentIndex + direction
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= typeSpecs.length) return

    const [movedSpec] = typeSpecs.splice(currentIndex, 1)
    typeSpecs.splice(targetIndex, 0, movedSpec)

    try {
      const res = await fetch('/api/equipment-specs/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, specIds: typeSpecs.map((spec) => spec.id) }),
      })
      if (!res.ok) {
        const error = await res.json()
        toast.showError(error.error || 'Failed to reorder specs')
        return
      }
      toast.showSuccess('Specs reordered successfully')
      onRefresh()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('equipmentSpecsChanged'))
      }
    } catch (error) {
      console.error('Failed to reorder specs:', error)
      toast.showError('Failed to reorder specs')
    }
  }

  const handleDrop = async (e: React.DragEvent, targetSpecId: string, type: 'CPU' | 'RAM' | 'STORAGE' | 'GPU') => {
    e.preventDefault()
    setDraggedOverSpec(null)

    if (!draggedSpec || draggedSpec === targetSpecId || !canManageEquipmentTypes) {
      setDraggedSpec(null)
      return
    }

    const typeSpecs = (groupedSpecs[type] || []).sort((a, b) => a.order - b.order)
    const draggedIndex = typeSpecs.findIndex(s => s.id === draggedSpec)
    const targetIndex = typeSpecs.findIndex(s => s.id === targetSpecId)

    if (draggedIndex === -1 || targetIndex === -1) {
      setDraggedSpec(null)
      return
    }

    // Reorder the array
    const newOrder = [...typeSpecs]
    const [removed] = newOrder.splice(draggedIndex, 1)
    newOrder.splice(targetIndex, 0, removed)

    // Update order in backend
    try {
      const res = await fetch('/api/equipment-specs/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          specIds: newOrder.map(s => s.id),
        }),
      })

      if (res.ok) {
        toast.showSuccess('Specs reordered successfully')
        onRefresh()
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('equipmentSpecsChanged'))
        }
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to reorder specs')
      }
    } catch (error) {
      console.error('Failed to reorder specs:', error)
      toast.showError('Failed to reorder specs')
    } finally {
      setDraggedSpec(null)
    }
  }

  return (
    <div className="space-y-6 mt-4">
      {/* Add/Edit Form */}
      {canManageEquipmentTypes && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{editingSpec ? 'Edit Spec' : 'Add New Spec'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="specType" className="text-sm">Type *</Label>
                  <Select
                    id="specType"
                    value={formData.type}
                    onChange={(e) => setFormData({ ...formData, type: e.target.value as 'CPU' | 'RAM' | 'STORAGE' | 'GPU' })}
                    required
                    disabled={!!editingSpec}
                  >
                    {SPEC_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="specValue" className="text-sm">Value *</Label>
                  <Input
                    id="specValue"
                    value={formData.value}
                    onChange={(e) => setFormData({ ...formData, value: e.target.value })}
                    required
                    placeholder="e.g., Intel Core i7"
                  />
                </div>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                {editingSpec && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditingSpec(null)
                      setFormData({ type: 'CPU', value: '' })
                    }}
                  >
                    Cancel
                  </Button>
                )}
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? 'Saving...' : editingSpec ? 'Update' : 'Add Spec'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Specs List by Type */}
      <div className="space-y-3">
        {SPEC_TYPES.map((type) => {
          const typeSpecs = (groupedSpecs[type.value] || []).sort((a, b) => a.order - b.order)
          return (
            <Card key={type.value} className="border-border/50">
              <CardHeader className="pb-2 px-4 pt-4">
                <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{type.label} Options</CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-4 pt-0">
                {typeSpecs.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-3">No {type.label.toLowerCase()} options yet</p>
                ) : (
                  <div className="rounded-md border border-border/50 overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/30 hover:bg-muted/30 border-b border-border/50">
                          <TableHead className="h-9 px-3 text-xs font-semibold text-muted-foreground">Value</TableHead>
                          {canManageEquipmentTypes && <TableHead className="h-9 px-3 text-xs font-semibold text-muted-foreground w-[150px]">Actions</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {typeSpecs.map((spec, specIndex) => (
                          <TableRow 
                            key={spec.id} 
                            className={`hover:bg-muted/30 transition-colors border-b border-border/30 last:border-0 ${
                              draggedSpec === spec.id ? 'opacity-50' : ''
                            } ${
                              draggedOverSpec === spec.id ? 'bg-muted/50 border-t-2 border-t-primary' : ''
                            } ${canManageEquipmentTypes ? 'cursor-move' : ''}`}
                            draggable={canManageEquipmentTypes}
                            onDragStart={(e) => handleDragStart(e, spec.id)}
                            onDragOver={(e) => handleDragOver(e, spec.id)}
                            onDragLeave={handleDragLeave}
                            onDragEnd={handleDragEnd}
                            onDrop={(e) => handleDrop(e, spec.id, type.value)}
                          >
                            <TableCell className="py-2 px-3">
                              <span className="text-sm font-medium">{spec.value}</span>
                            </TableCell>
                            {canManageEquipmentTypes && (
                              <TableCell className="py-2 px-3">
                                <div className="flex gap-0.5">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 w-7 p-0 hover:bg-muted"
                                    onClick={() => moveSpec(spec.id, type.value, -1)}
                                    disabled={specIndex === 0}
                                    aria-label={`Move ${type.label} spec ${spec.value} up`}
                                    title={`Move ${spec.value} up`}
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 w-7 p-0 hover:bg-muted"
                                    onClick={() => moveSpec(spec.id, type.value, 1)}
                                    disabled={specIndex === typeSpecs.length - 1}
                                    aria-label={`Move ${type.label} spec ${spec.value} down`}
                                    title={`Move ${spec.value} down`}
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 w-7 p-0 hover:bg-muted"
                                    onClick={() => handleEdit(spec)}
                                    aria-label={`Edit ${type.label} spec ${spec.value}`}
                                    title={`Edit ${spec.value}`}
                                  >
                                    <Edit className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 w-7 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                                    onClick={() => handleDelete(spec.id)}
                                    aria-label={`Delete ${type.label} spec ${spec.value}`}
                                    title={`Delete ${spec.value}`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}

function SpecsManagementContent(props: SpecsManagementContentProps) {
  return useSpecsManagementContent(props)
}

function EquipmentTypeThumb({ type, category }: { type: EquipmentType; category?: EquipmentCategoryOption | null }) {
  if (type.imagePath) {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 overflow-hidden rounded-md border border-border/70 bg-muted/35">
        <Image src={`/api/equipment-types/${type.id}/image`} alt="" width={32} height={32} unoptimized className="h-full w-full object-cover" />
      </span>
    )
  }

  return <CategoryIcon icon={category || type.equipmentCategory || { iconType: 'POOL', iconKey: defaultCategoryIconKey(type.category) }} fallbackName={type.category} className="h-8 w-8" />
}


function useCustomEquipmentPage() {
  const { data: session } = useSession()
  const toast = useToast()
  const queryClient = useQueryClient()
  const {
    data: equipmentTypes = [],
    isLoading: equipmentTypesLoading,
    refetch: refetchEquipmentTypes,
  } = useQuery<EquipmentType[]>({
    queryKey: ['equipment-types'],
    queryFn: async () => {
      const res = await fetch('/api/equipment-types')
      if (!res.ok) {
        throw new Error('Failed to fetch equipment types')
      }
      const data = await res.json()
      return readEquipmentTypesPayload(data)
    },
  })
  const {
    data: specs = [],
    isLoading: specsLoading,
    refetch: refetchSpecs,
  } = useQuery<EquipmentSpec[]>({
    queryKey: ['equipment-specs'],
    queryFn: async () => {
      const res = await fetch('/api/equipment-specs')
      if (!res.ok) {
        throw new Error('Failed to fetch specs')
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    },
  })
  const {
    data: categoryManagementData,
    isLoading: categoriesLoading,
    refetch: refetchCategories,
  } = useQuery<CategoryManagementData>({
    queryKey: ['equipment-categories', 'management'],
    queryFn: async () => {
      const [categoriesRes, typesRes] = await Promise.all([
        fetch('/api/equipment-categories'),
        fetch('/api/equipment-types'),
      ])
      const [categoriesData, typesData] = await Promise.all([
        categoriesRes.ok ? categoriesRes.json() : [],
        typesRes.ok ? typesRes.json() : [],
      ])

      return buildCategoryManagementData(
        Array.isArray(categoriesData) ? categoriesData : [],
        readEquipmentTypesPayload(typesData),
      )
    },
  })
  const categories = categoryManagementData?.categories ?? CATEGORIES
  const categoryObjects = categoryManagementData?.categoryObjects ?? CATEGORIES.map(virtualCategory)
  const loading = equipmentTypesLoading || specsLoading || categoriesLoading
  const setEquipmentTypes = (value: SetStateAction<EquipmentType[]>) => {
    queryClient.setQueryData<EquipmentType[]>(['equipment-types'], (current = []) => (
      typeof value === 'function' ? value(current) : value
    ))
  }
  const setCategories = (value: SetStateAction<string[]>) => {
    queryClient.setQueryData<CategoryManagementData>(['equipment-categories', 'management'], (current) => {
      const nextCategories = typeof value === 'function' ? value(current?.categories ?? CATEGORIES) : value
      return {
        categories: nextCategories,
        categoryObjects: current?.categoryObjects ?? nextCategories.map(virtualCategory),
      }
    })
  }
  const setCategoryObjects = (value: SetStateAction<EquipmentCategoryOption[]>) => {
    queryClient.setQueryData<CategoryManagementData>(['equipment-categories', 'management'], (current) => {
      const nextObjects = typeof value === 'function' ? value(current?.categoryObjects ?? CATEGORIES.map(virtualCategory)) : value
      return {
        categories: current?.categories ?? nextObjects.map((category) => category.name).sort(),
        categoryObjects: nextObjects,
      }
    })
  }
  const [open, setOpen] = useState(false)
  const [editingType, setEditingType] = useState<EquipmentType | null>(null)
  const [equipmentTypeImageFile, setEquipmentTypeImageFile] = useState<File | null>(null)
  const [formData, setFormData] = useState({
    name: '',
    category: 'Laptops',
    isCustom: false,
    defaultCpu: '',
    defaultRam: '',
    defaultStorage: '',
    defaultGpu: '',
  })
  const [showCustomCpu, setShowCustomCpu] = useState(false)
  const [showCustomRam, setShowCustomRam] = useState(false)
  const [showCustomStorage, setShowCustomStorage] = useState(false)
  const [specsDialogOpen, setSpecsDialogOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<'standard' | 'custom' | 'templates'>('standard')
  const [templates, setTemplates] = useState<any[]>([])
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<any | null>(null)
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryAssignmentType, setNewCategoryAssignmentType] = useState<'EMPLOYEE' | 'OFFICE'>('EMPLOYEE')
  const [newCategoryRequiresSerialNumber, setNewCategoryRequiresSerialNumber] = useState(false)
  const [newCategoryRequiresImei, setNewCategoryRequiresImei] = useState(false)
  const [newCategoryIcon, setNewCategoryIcon] = useState<CategoryIconPickerValue>(EMPTY_ICON_VALUE)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const editingCategoryRef = useRef<EquipmentCategoryOption | null>(null)
  const [editCategoryDialogOpen, setEditCategoryDialogOpen] = useState(false)
  const [editCategoryName, setEditCategoryName] = useState('')
  const [editCategoryAssignmentType, setEditCategoryAssignmentType] = useState<'EMPLOYEE' | 'OFFICE'>('EMPLOYEE')
  const [editCategoryRequiresSerialNumber, setEditCategoryRequiresSerialNumber] = useState(false)
  const [editCategoryRequiresImei, setEditCategoryRequiresImei] = useState(false)
  const [editCategoryIcon, setEditCategoryIcon] = useState<CategoryIconPickerValue>(EMPTY_ICON_VALUE)
  const [updatingCategory, setUpdatingCategory] = useState(false)

  // Listen for category changes to update dropdowns even when dialogs are open
  useEffect(() => {
    const handleCategoryChange = () => {
      void queryClient.invalidateQueries({ queryKey: ['equipment-categories', 'management'] })
    }

    window.addEventListener('equipmentCategoriesChanged', handleCategoryChange)

    return () => {
      window.removeEventListener('equipmentCategoriesChanged', handleCategoryChange)
    }
  }, [queryClient])

  const fetchCategories = async () => {
    await refetchCategories()
  }

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canManageEquipmentTypes || !newCategoryName.trim()) return

    setCreatingCategory(true)
    try {
      // Check if category already exists
      if (categories.includes(newCategoryName.trim())) {
        toast.showError('Category already exists')
        setCreatingCategory(false)
        return
      }

      // Create category via API
      const res = await fetch('/api/equipment-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newCategoryName.trim(),
          assignmentType: newCategoryAssignmentType,
          requiresSerialNumber: newCategoryRequiresSerialNumber,
          requiresImei: newCategoryRequiresImei,
          iconType: newCategoryIcon.iconType,
          iconKey: newCategoryIcon.iconKey,
          iconSvg: newCategoryIcon.iconSvg,
        }),
      })

      if (res.ok) {
        const newCategory = await res.json()
        setCategoryObjects([...categoryObjects, newCategory])
        setCategories([...categories, newCategoryName.trim()].sort())
        setNewCategoryName('')
        setNewCategoryAssignmentType('EMPLOYEE')
        setNewCategoryRequiresSerialNumber(false)
        setNewCategoryRequiresImei(false)
        setNewCategoryIcon(EMPTY_ICON_VALUE)
        setCategoryDialogOpen(false)
        toast.showSuccess('Category created successfully')
        dispatchCategoryChange() // Notify other components
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to create category')
      }
    } catch (error) {
      console.error('Failed to create category:', error)
      toast.showError('Failed to create category')
    } finally {
      setCreatingCategory(false)
    }
  }

  const handleUpdateCategory = async (
    id: string,
    name: string,
    assignmentType: 'EMPLOYEE' | 'OFFICE',
    requiresSerialNumber: boolean,
    requiresImei: boolean,
    icon: CategoryIconPickerValue,
  ) => {
    if (!canManageEquipmentTypes) return

    setUpdatingCategory(true)
    try {
      const oldCategory = categoryObjects.find(c => c.id === id)
      if (!oldCategory) {
        toast.showError('Category not found')
        setUpdatingCategory(false)
        return
      }

      // If this is a virtual category (not in DB), create it first
      if (id.startsWith('virtual-')) {
        // Create the category in the database
        const createRes = await fetch('/api/equipment-categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name,
            assignmentType: assignmentType,
            requiresSerialNumber,
            requiresImei,
            iconType: icon.iconType,
            iconKey: icon.iconKey,
            iconSvg: icon.iconSvg,
          }),
        })

        if (createRes.ok) {
          const newCategory = await createRes.json()
          // Update all equipment types that use the old category name
          if (oldCategory.name !== name) {
            const typesRes = await fetch('/api/equipment-types')
            if (typesRes.ok) {
              const typesData = readEquipmentTypesPayload(await typesRes.json())
              const typesToUpdate = typesData.filter((type: EquipmentType) => type.category === oldCategory.name)
              
              // Update each equipment type
              await Promise.all(
                typesToUpdate.map((type: EquipmentType) =>
                  fetch(`/api/equipment-types/${type.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      category: name,
                    }),
                  })
                )
              )
              // Notify other components of equipment type changes
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('equipmentTypesChanged'))
              }
            }
          }
          
          setCategoryObjects(categoryObjects.map(cat => cat.id === id ? newCategory : cat))
          setCategories(categories.map(cat => cat === oldCategory.name ? name : cat).sort())
          setEditCategoryDialogOpen(false)
          editingCategoryRef.current = null
          toast.showSuccess('Category created and updated successfully')
          dispatchCategoryChange()
          fetchCategories() // Refresh to get updated list
        } else {
          const error = await createRes.json()
          toast.showError(error.error || 'Failed to create category')
        }
      } else {
        // Category exists in DB, update it
        const res = await fetch(`/api/equipment-categories/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            assignmentType,
            requiresSerialNumber,
            requiresImei,
            iconType: icon.iconType,
            iconKey: icon.iconKey,
            iconSvg: icon.iconSvg,
          }),
        })

        if (res.ok) {
          const updatedCategory = await res.json()
          // If name changed, update all equipment types using the old category
          if (oldCategory.name !== name) {
            const typesRes = await fetch('/api/equipment-types')
            if (typesRes.ok) {
              const typesData = readEquipmentTypesPayload(await typesRes.json())
              const typesToUpdate = typesData.filter((type: EquipmentType) => type.category === oldCategory.name)
              
              await Promise.all(
                typesToUpdate.map((type: EquipmentType) =>
                  fetch(`/api/equipment-types/${type.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      category: name,
                    }),
                  })
                )
              )
              // Notify other components of equipment type changes
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('equipmentTypesChanged'))
              }
            }
          }
          
          setCategoryObjects(categoryObjects.map(cat => cat.id === id ? updatedCategory : cat))
          setCategories(categories.map(cat => cat === oldCategory.name ? name : cat).sort())
          setEditCategoryDialogOpen(false)
          editingCategoryRef.current = null
          toast.showSuccess('Category updated successfully')
          dispatchCategoryChange()
          fetchCategories() // Refresh to get updated list
        } else {
          const error = await res.json()
          toast.showError(error.error || 'Failed to update category')
        }
      }
    } catch (error) {
      console.error('Failed to update category:', error)
      toast.showError('Failed to update category')
    } finally {
      setUpdatingCategory(false)
    }
  }

  const handleDeleteCategory = async (id: string) => {
    if (!canManageEquipmentTypes) return

    const category = categoryObjects.find(c => c.id === id)
    if (!category) {
      toast.showError('Category not found')
      return
    }

    // Check if there are equipment types using this category
    try {
      const typesRes = await fetch('/api/equipment-types')
      if (typesRes.ok) {
        const typesData = readEquipmentTypesPayload(await typesRes.json())
        const typesUsingCategory = typesData.filter((type: EquipmentType) => type.category === category.name)
        
        if (typesUsingCategory.length > 0) {
          toast.showError(`Cannot delete category. ${typesUsingCategory.length} equipment type(s) are using it. Please remove or update those equipment types first.`)
          return
        }
      }
    } catch (error) {
      console.error('Failed to check equipment types:', error)
    }

    toast.showConfirm(
      'Are you sure you want to delete this category? This action cannot be undone.',
      async () => {
        try {
          // If it's a virtual category (not in DB), just remove it from the list
          if (id.startsWith('virtual-')) {
            setCategoryObjects(categoryObjects.filter(c => c.id !== id))
            setCategories(categories.filter(c => c !== category.name))
            toast.showSuccess('Category removed successfully')
            dispatchCategoryChange()
            fetchCategories() // Refresh to get updated list
          } else {
            // Category exists in DB, delete it via API
            const res = await fetch(`/api/equipment-categories/${id}`, { method: 'DELETE' })
            if (res.ok) {
              setCategoryObjects(categoryObjects.filter(c => c.id !== id))
              setCategories(categories.filter(c => c !== category.name))
              toast.showSuccess('Category deleted successfully')
              dispatchCategoryChange()
              fetchCategories() // Refresh to get updated list
            } else {
              const error = await res.json()
              toast.showError(error.error || 'Failed to delete category')
            }
          }
        } catch (error) {
          console.error('Failed to delete category:', error)
          toast.showError('Failed to delete category')
        }
      }
    )
  }

  // Check if current user can manage equipment types
  const canManageEquipmentTypes = (session?.user as any)?.canManageEquipmentTypes === true

  const fetchSpecs = async () => {
    await refetchSpecs()
  }

  const getSpecOptions = (type: 'CPU' | 'RAM' | 'STORAGE' | 'GPU'): string[] => {
    const typeSpecs = specs
      .filter(s => s.type === type)
      .sort((a, b) => a.order - b.order)
      .map(s => s.value)
    return ['Custom', ...typeSpecs]
  }

  const fetchEquipmentTypes = async () => {
    await refetchEquipmentTypes()
  }


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const url = editingType ? `/api/equipment-types/${editingType.id}` : '/api/equipment-types'
      const method = editingType ? 'PUT' : 'POST'
      const body = {
        ...formData,
        officeId: null,
        defaultCpu: formData.defaultCpu || null,
        defaultRam: formData.defaultRam || null,
        defaultStorage: formData.defaultStorage || null,
        defaultGpu: formData.defaultGpu || null,
      }

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (res.ok) {
        let savedType = await res.json()
        if (equipmentTypeImageFile) {
          const uploadData = new FormData()
          uploadData.append('image', equipmentTypeImageFile)
          const uploadRes = await fetch(`/api/equipment-types/${savedType.id}/image`, {
            method: 'POST',
            body: uploadData,
          })
          const uploadPayload = await uploadRes.json().catch(() => null)
          if (!uploadRes.ok) {
            toast.showError(uploadPayload?.error || 'Equipment type saved, but image upload failed')
          } else {
            savedType = { ...savedType, ...uploadPayload }
          }
        }
        setOpen(false)
        setEditingType(null)
        setEquipmentTypeImageFile(null)
        setFormData({
          name: '',
          category: 'Laptops',
          isCustom: false,
          defaultCpu: '',
          defaultRam: '',
          defaultStorage: '',
          defaultGpu: '',
        })
        // Update equipment types immediately without refetch
        if (editingType) {
          setEquipmentTypes(equipmentTypes.map(t => t.id === editingType.id ? savedType : t))
        } else {
          setEquipmentTypes([...equipmentTypes, savedType])
        }
        await refetchEquipmentTypes()
        // Dispatch event to notify other components
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('equipmentTypesChanged'))
        }
        toast.showSuccess(editingType ? 'Equipment type updated successfully' : 'Equipment type created successfully')
      } else {
        const error = await res.json()
        toast.showError(error.error || 'Failed to save equipment type')
      }
    } catch (error) {
      console.error('Failed to save equipment type:', error)
      toast.showError('Failed to save equipment type')
    }
  }

  const handleDelete = async (id: string) => {
    toast.showConfirm(
      'Are you sure you want to delete this equipment type? This action cannot be undone if the type has associated equipment.',
      async () => {
        try {
          const res = await fetch(`/api/equipment-types/${id}`, { method: 'DELETE' })
          if (res.ok) {
            // Update equipment types immediately without refetch
            setEquipmentTypes(equipmentTypes.filter(t => t.id !== id))
            // Dispatch event to notify other components
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('equipmentTypesChanged'))
            }
            toast.showSuccess('Equipment type deleted successfully')
          } else {
            const error = await res.json()
            toast.showError(error.error || 'Failed to delete equipment type')
          }
        } catch (error) {
          console.error('Failed to delete equipment type:', error)
          toast.showError('Failed to delete equipment type')
        }
      }
    )
  }

  const handleEdit = (type: EquipmentType) => {
    setEditingType(type)
    const cpu = type.defaultCpu || ''
    const ram = type.defaultRam || ''
    const storage = type.defaultStorage || ''
    setFormData({
      name: type.name,
      category: type.category,
      isCustom: type.isCustom,
      defaultCpu: cpu,
      defaultRam: ram,
      defaultStorage: storage,
      defaultGpu: type.defaultGpu || '',
    })
    setShowCustomCpu(cpu !== '' && !getSpecOptions('CPU').includes(cpu))
    setShowCustomRam(ram !== '' && !getSpecOptions('RAM').includes(ram))
    setShowCustomStorage(storage !== '' && !getSpecOptions('STORAGE').includes(storage))
    setEquipmentTypeImageFile(null)
    setOpen(true)
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <p className="text-center text-muted-foreground py-8">Loading equipment types...</p>
      </div>
    )
  }

  // Generate color based on category for visual distinction
  // Helper function to get display name with configuration for equipment types with same name
  const getEquipmentTypeDisplayName = (type: EquipmentType) => {
    const specs: string[] = []
    if (type.defaultCpu) specs.push(type.defaultCpu)
    if (type.defaultRam) specs.push(type.defaultRam)
    if (type.defaultStorage) specs.push(type.defaultStorage)
    if (type.defaultGpu) specs.push(type.defaultGpu)
    
    // Check if there are other equipment types with the same name
    const sameNameTypes = equipmentTypes.filter(t => t.name === type.name && t.id !== type.id)
    if (sameNameTypes.length > 0 && specs.length > 0) {
      return `${type.name} (${specs.join('/')})`
    }
    return type.name
  }

  // Filter by tab (Standard or Custom)
  const filteredEquipmentTypes = equipmentTypes.filter(type => {
    if (activeTab === 'standard') {
      return !type.isCustom
    } else {
      return type.isCustom
    }
  })

  // Group by category
  const groupedByCategory = filteredEquipmentTypes.reduce((acc, type) => {
    if (!acc[type.category]) {
      acc[type.category] = []
    }
    acc[type.category].push(type)
    return acc
  }, {} as Record<string, EquipmentType[]>)

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">Equipment Management</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Manage equipment categories, types, and build profiles</p>
        </div>
        {canManageEquipmentTypes && (
          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:justify-end">
            <Button size="sm" variant="outline" className="justify-start sm:justify-center" onClick={() => setSpecsDialogOpen(true)}>
              <Settings className="h-3.5 w-3.5 mr-1.5" />
              Create/Edit Specs
            </Button>
            <Button size="sm" variant="outline" className="justify-start sm:justify-center" onClick={() => setCategoryDialogOpen(true)}>
              <FolderPlus className="h-3.5 w-3.5 mr-1.5" />
              Manage Categories
            </Button>
            <Button size="sm" className="justify-start sm:justify-center" onClick={() => {
              setEditingType(null)
              setFormData({
                name: '',
                category: 'Laptops',
                isCustom: activeTab === 'custom',
                defaultCpu: '',
                defaultRam: '',
                defaultStorage: '',
                defaultGpu: '',
              })
              setShowCustomCpu(false)
              setShowCustomRam(false)
              setShowCustomStorage(false)
              setEquipmentTypeImageFile(null)
              setOpen(true)
            }}>
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              Add Equipment Type
            </Button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex w-full items-center gap-1 rounded-md border p-1 sm:w-fit">
        <Button
          variant={activeTab === 'standard' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => setActiveTab('standard')}
          className="h-8"
        >
          Standard
        </Button>
        <Button
          variant={activeTab === 'custom' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => setActiveTab('custom')}
          className="h-8"
        >
          Custom
        </Button>
      </div>

      {/* Equipment Types by Category */}
      {Object.keys(groupedByCategory).length === 0 ? (
        <Card className="border-border/50">
          <CardContent className="py-12">
            <div className="text-center text-muted-foreground">
              <Package className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">No {activeTab === 'standard' ? 'standard' : 'custom'} equipment types yet</p>
              <p className="text-xs mt-1">Create your first {activeTab === 'standard' ? 'standard' : 'custom'} equipment type to get started</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {Object.entries(groupedByCategory).map(([category, types]) => {
            const categoryObj = categoryObjects.find(c => c.name === category)
            return (
            <div key={category} className="space-y-2.5">
              <div className="flex items-center gap-2">
                <CategoryIcon icon={categoryObj || { iconType: 'POOL', iconKey: defaultCategoryIconKey(category) }} fallbackName={category} className="h-7 w-7" />
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{category}</h2>
                <span className="text-[10px] text-muted-foreground">({types.length})</span>
                {canManageEquipmentTypes && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-5 w-5 p-0 ml-1 opacity-60 hover:opacity-100"
                    onClick={async (e) => {
                      e.stopPropagation()
                      // If category exists in database, use it; otherwise create it first
                      if (categoryObj) {
                        editingCategoryRef.current = categoryObj
                        setEditCategoryName(categoryObj.name)
                        setEditCategoryAssignmentType(categoryObj.assignmentType as 'EMPLOYEE' | 'OFFICE')
                        setEditCategoryRequiresSerialNumber(Boolean(categoryObj.requiresSerialNumber))
                        setEditCategoryRequiresImei(Boolean(categoryObj.requiresImei))
                        setEditCategoryIcon(categoryIconValue(categoryObj))
                        setEditCategoryDialogOpen(true)
                      } else {
                        // Category doesn't exist in database yet, create it first with default assignment type
                        try {
                          const res = await fetch('/api/equipment-categories', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              name: category,
                              assignmentType: 'EMPLOYEE', // Default to EMPLOYEE
                            }),
                          })
                          if (res.ok) {
                            const newCategory = await res.json()
                            setCategoryObjects([...categoryObjects, newCategory])
                            editingCategoryRef.current = newCategory
                            setEditCategoryName(newCategory.name)
                            setEditCategoryAssignmentType(newCategory.assignmentType as 'EMPLOYEE' | 'OFFICE')
                            setEditCategoryRequiresSerialNumber(Boolean(newCategory.requiresSerialNumber))
                            setEditCategoryRequiresImei(Boolean(newCategory.requiresImei))
                            setEditCategoryIcon(categoryIconValue(newCategory))
                            setEditCategoryDialogOpen(true)
                            toast.showSuccess('Category created. You can now edit it.')
                          } else {
                            const error = await res.json()
                            // If category already exists (race condition), fetch it
                            if (error.error?.includes('already exists')) {
                              await fetchCategories()
                              const updatedCategoryObj = categoryObjects.find(c => c.name === category) || 
                                (await fetch('/api/equipment-categories').then(r => r.json())).find((c: any) => c.name === category)
                              if (updatedCategoryObj) {
                                editingCategoryRef.current = updatedCategoryObj
                                setEditCategoryName(updatedCategoryObj.name)
                                setEditCategoryAssignmentType(updatedCategoryObj.assignmentType as 'EMPLOYEE' | 'OFFICE')
                                setEditCategoryRequiresSerialNumber(Boolean(updatedCategoryObj.requiresSerialNumber))
                                setEditCategoryRequiresImei(Boolean(updatedCategoryObj.requiresImei))
                                setEditCategoryIcon(categoryIconValue(updatedCategoryObj))
                                setEditCategoryDialogOpen(true)
                              }
                            } else {
                              toast.showError(error.error || 'Failed to create category')
                            }
                          }
                        } catch (error) {
                          console.error('Failed to create category:', error)
                          toast.showError('Failed to create category')
                        }
                      }
                    }}
                    aria-label={`Edit category ${category}`}
                    title={`Edit category ${category}`}
                  >
                    <Edit className="h-3 w-3" />
                  </Button>
                )}
              </div>
              <div className="overflow-hidden rounded-lg border border-border/80 bg-card">
                <Table className="table-fixed">
                  <colgroup>
                    <col className="w-[40%]" />
                    <col className="w-[20%]" />
                    <col className="w-[28%]" />
                    {canManageEquipmentTypes ? <col className="w-[84px]" /> : null}
                  </colgroup>
                  <TableHeader>
                    <TableRow className="bg-muted/35">
                      <TableHead>Equipment Type</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead>Specs</TableHead>
                      {canManageEquipmentTypes ? <TableHead className="w-[84px] text-right">Actions</TableHead> : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {types.map((type) => (
                      <TableRow
                        key={type.id}
                        className={canManageEquipmentTypes ? 'cursor-pointer hover:bg-muted/35' : undefined}
                        onClick={() => {
                          if (canManageEquipmentTypes) {
                            handleEdit(type)
                          }
                        }}
                      >
                        <TableCell>
                          <div className="flex min-w-0 items-center gap-2">
                            <EquipmentTypeThumb type={type} category={categoryObj} />
                            <span className="truncate text-sm font-semibold" title={type.name}>
                              {getEquipmentTypeDisplayName(type)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
                            type.isCustom
                              ? 'border-gray-400 bg-gray-200 text-gray-800 dark:border-gray-500 dark:bg-gray-700 dark:text-gray-200'
                              : 'border-gray-300 bg-gray-100 text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                          }`}>
                            {type.isCustom ? 'Custom' : 'Standard'}
                          </span>
                        </TableCell>
                        <TableCell>
                          <EquipmentTypeSpecsPopover type={type} />
                        </TableCell>
                        {canManageEquipmentTypes ? (
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleEdit(type)
                                }}
                                aria-label={`Edit equipment type ${type.name}`}
                                title={`Edit equipment type ${type.name}`}
                              >
                                <Edit className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleDelete(type.id)
                                }}
                                aria-label={`Delete equipment type ${type.name}`}
                                title={`Delete equipment type ${type.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )})}
        </div>
      )}

      <DetailSidePanel
        open={open}
        onOpenChange={setOpen}
        title={editingType ? 'Edit Equipment Type' : 'Add Equipment Type'}
        description={editingType ? 'Update equipment type information' : 'Create a new equipment type or custom build'}
        size="standard"
        contentClassName="px-3 py-3 sm:px-4 sm:py-4"
      >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="name" className="text-sm">Name *</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                  placeholder="e.g Lenovo E14, MacBook Pro, Custom Workstation"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="category" className="text-sm">Category *</Label>
                <Select
                  id="category"
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  required
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="grid gap-3 rounded-lg border border-border/80 bg-muted/15 p-3 sm:grid-cols-[auto_1fr] sm:items-center">
              <EquipmentTypeThumb type={editingType || { id: 'preview', name: formData.name, category: formData.category, isCustom: formData.isCustom, officeId: null, defaultCpu: null, defaultRam: null, defaultStorage: null, defaultGpu: null, office: null }} category={categoryObjects.find((category) => category.name === formData.category)} />
              <div className="space-y-2">
                <Label htmlFor="equipment-type-image" className="text-sm">Product image</Label>
                <Input
                  id="equipment-type-image"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => setEquipmentTypeImageFile(event.target.files?.[0] || null)}
                />
                <p className="text-xs text-muted-foreground">
                  Upload PNG, JPG, or WebP. This thumbnail is shown in the Equipment table.
                </p>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="isCustom"
                  aria-label="Custom build"
                  checked={formData.isCustom}
                  onChange={(e) => setFormData({ ...formData, isCustom: e.target.checked })}
                  className="w-4 h-4"
                />
                <Label htmlFor="isCustom" className="text-sm cursor-pointer">Custom Build</Label>
              </div>
              <p className="text-xs text-muted-foreground">Mark as custom build to enable default specs auto-fill</p>
            </div>
            {(formData.isCustom || formData.category === 'Laptops' || formData.category === 'Workstations' || formData.category === 'Phones') && (
              <div className="space-y-4 border-t pt-4">
                <h4 className="text-sm font-semibold">Default Specifications (Auto-fill when adding equipment)</h4>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* CPU - Show for Laptops, Workstations, and Custom */}
                  {(formData.category === 'Laptops' || formData.category === 'Workstations' || formData.isCustom) && (
                    <div className="space-y-2">
                      <Label htmlFor="defaultCpu" className="text-sm">Default CPU</Label>
                      <Select
                        id="defaultCpu"
                        value={
                          showCustomCpu 
                            ? 'Custom' 
                            : formData.defaultCpu === '' 
                              ? '' 
                              : getSpecOptions('CPU').includes(formData.defaultCpu) 
                                ? formData.defaultCpu 
                                : 'Custom'
                        }
                        onChange={(e) => {
                          if (e.target.value === 'Custom') {
                            setShowCustomCpu(true)
                            if (getSpecOptions('CPU').includes(formData.defaultCpu)) {
                              setFormData({ ...formData, defaultCpu: '' })
                            }
                          } else if (e.target.value === '') {
                            setShowCustomCpu(false)
                            setFormData({ ...formData, defaultCpu: '' })
                          } else {
                            setShowCustomCpu(false)
                            setFormData({ ...formData, defaultCpu: e.target.value })
                          }
                        }}
                      >
                        <option value="">Select CPU</option>
                        {getSpecOptions('CPU').map((cpu) => (
                          <option key={cpu} value={cpu}>
                            {cpu}
                          </option>
                        ))}
                      </Select>
                      {(showCustomCpu || (formData.defaultCpu && !getSpecOptions('CPU').includes(formData.defaultCpu))) && (
                        <Input
                          value={formData.defaultCpu}
                          onChange={(e) => setFormData({ ...formData, defaultCpu: e.target.value })}
                          placeholder="Enter custom CPU"
                        />
                      )}
                    </div>
                  )}
                  
                  {/* RAM - Show for Laptops, Workstations, and Custom */}
                  {(formData.category === 'Laptops' || formData.category === 'Workstations' || formData.isCustom) && (
                    <div className="space-y-2">
                      <Label htmlFor="defaultRam" className="text-sm">Default RAM</Label>
                      <Select
                        id="defaultRam"
                        value={
                          showCustomRam 
                            ? 'Custom' 
                            : formData.defaultRam === '' 
                              ? '' 
                              : getSpecOptions('RAM').includes(formData.defaultRam) 
                                ? formData.defaultRam 
                                : 'Custom'
                        }
                        onChange={(e) => {
                          if (e.target.value === 'Custom') {
                            setShowCustomRam(true)
                            if (getSpecOptions('RAM').includes(formData.defaultRam)) {
                              setFormData({ ...formData, defaultRam: '' })
                            }
                          } else if (e.target.value === '') {
                            setShowCustomRam(false)
                            setFormData({ ...formData, defaultRam: '' })
                          } else {
                            setShowCustomRam(false)
                            setFormData({ ...formData, defaultRam: e.target.value })
                          }
                        }}
                      >
                        <option value="">Select RAM</option>
                        {getSpecOptions('RAM').map((ram) => (
                          <option key={ram} value={ram}>
                            {ram}
                          </option>
                        ))}
                      </Select>
                      {(showCustomRam || (formData.defaultRam && !getSpecOptions('RAM').includes(formData.defaultRam))) && (
                        <Input
                          value={formData.defaultRam}
                          onChange={(e) => setFormData({ ...formData, defaultRam: e.target.value })}
                          placeholder="Enter custom RAM"
                        />
                      )}
                    </div>
                  )}
                  
                  {/* Storage - Show for Laptops, Workstations, Phones, and Custom */}
                  <div className="space-y-2">
                    <Label htmlFor="defaultStorage" className="text-sm">Default Storage</Label>
                    <Select
                      id="defaultStorage"
                      value={
                        showCustomStorage 
                          ? 'Custom' 
                          : formData.defaultStorage === '' 
                            ? '' 
                            : getSpecOptions('STORAGE').includes(formData.defaultStorage) 
                              ? formData.defaultStorage 
                              : 'Custom'
                      }
                      onChange={(e) => {
                        if (e.target.value === 'Custom') {
                          setShowCustomStorage(true)
                          if (getSpecOptions('STORAGE').includes(formData.defaultStorage)) {
                            setFormData({ ...formData, defaultStorage: '' })
                          }
                        } else if (e.target.value === '') {
                          setShowCustomStorage(false)
                          setFormData({ ...formData, defaultStorage: '' })
                        } else {
                          setShowCustomStorage(false)
                          setFormData({ ...formData, defaultStorage: e.target.value })
                        }
                      }}
                    >
                      <option value="">Select Storage</option>
                      {getSpecOptions('STORAGE').map((storage) => (
                        <option key={storage} value={storage}>
                          {storage}
                        </option>
                      ))}
                    </Select>
                    {(showCustomStorage || (formData.defaultStorage && !getSpecOptions('STORAGE').includes(formData.defaultStorage))) && (
                      <Input
                        value={formData.defaultStorage}
                        onChange={(e) => setFormData({ ...formData, defaultStorage: e.target.value })}
                        placeholder="Enter custom Storage"
                      />
                    )}
                  </div>
                  {(formData.category === 'Workstations' || formData.category === 'Laptops' || formData.isCustom) && (
                    <div className="space-y-2">
                      <Label htmlFor="defaultGpu" className="text-sm">Default GPU (Optional)</Label>
                      <Select
                        id="defaultGpu"
                        value={
                          formData.defaultGpu === '' 
                            ? '' 
                            : getSpecOptions('GPU').includes(formData.defaultGpu) 
                              ? formData.defaultGpu 
                              : 'Custom'
                        }
                        onChange={(e) => {
                          if (e.target.value === 'Custom') {
                            setFormData({ ...formData, defaultGpu: '' })
                          } else if (e.target.value === '') {
                            setFormData({ ...formData, defaultGpu: '' })
                          } else {
                            setFormData({ ...formData, defaultGpu: e.target.value })
                          }
                        }}
                      >
                        <option value="">Select GPU</option>
                        {getSpecOptions('GPU').map((gpu) => (
                          <option key={gpu} value={gpu}>
                            {gpu}
                          </option>
                        ))}
                      </Select>
                      {formData.defaultGpu && !getSpecOptions('GPU').includes(formData.defaultGpu) && (
                        <Input
                          value={formData.defaultGpu}
                          onChange={(e) => setFormData({ ...formData, defaultGpu: e.target.value })}
                          placeholder="Enter custom GPU"
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">Save</Button>
            </div>
          </form>
      </DetailSidePanel>

      {/* Specs Management Dialog */}
      <Dialog open={specsDialogOpen} onOpenChange={setSpecsDialogOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-4xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-lg">Manage Equipment Specs</DialogTitle>
            <DialogDescription className="text-sm">
              Add, edit, or remove options for CPU, RAM, Storage, and GPU dropdowns
            </DialogDescription>
          </DialogHeader>
          <SpecsManagementContent 
            specs={specs} 
            onRefresh={fetchSpecs}
            canManageEquipmentTypes={canManageEquipmentTypes}
          />
        </DialogContent>
      </Dialog>

      <DetailSidePanel
        open={categoryDialogOpen}
        onOpenChange={setCategoryDialogOpen}
        title="Manage Categories"
        description="Create, rename, or delete equipment categories used by equipment types."
        size="standard"
        contentClassName="px-3 py-3 sm:px-4 sm:py-4"
      >
          <div className="space-y-4">
            {/* Categories List */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">Existing Categories</Label>
              {categoryObjects.length === 0 ? (
                <p className="text-xs text-muted-foreground py-2">No custom categories yet. Create one below.</p>
              ) : (
                <div className="border rounded-md divide-y">
                  {categoryObjects.map((category) => (
                    <div key={category.id} className="flex items-start justify-between gap-3 p-3 transition-colors hover:bg-muted/30">
                      <CategoryIcon icon={category} className="mt-0.5 h-8 w-8" />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-sm">{category.name}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          Assignment: {category.assignmentType === 'EMPLOYEE' ? 'For Employees' : 'For Offices'}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                          <span className="rounded border border-border/70 px-1.5 py-0.5">
                            Serial: {category.requiresSerialNumber ? 'Required' : 'Optional'}
                          </span>
                          <span className="rounded border border-border/70 px-1.5 py-0.5">
                            IMEI: {category.requiresImei ? 'Required' : 'Optional'}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0"
                          onClick={() => {
                            editingCategoryRef.current = category
                            setEditCategoryName(category.name)
                            setEditCategoryAssignmentType(category.assignmentType as 'EMPLOYEE' | 'OFFICE')
                            setEditCategoryRequiresSerialNumber(Boolean(category.requiresSerialNumber))
                            setEditCategoryRequiresImei(Boolean(category.requiresImei))
                            setEditCategoryIcon(categoryIconValue(category))
                            setEditCategoryDialogOpen(true)
                          }}
                          aria-label={`Edit category ${category.name}`}
                          title={`Edit category ${category.name}`}
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => handleDeleteCategory(category.id)}
                          aria-label={`Delete category ${category.name}`}
                          title={`Delete category ${category.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Create New Category Form */}
            <div className="border-t pt-4">
              <Label className="text-sm font-medium mb-3 block">Create New Category</Label>
              <form onSubmit={handleCreateCategory} className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="categoryName" className="text-sm">Category Name *</Label>
              <Input
                id="categoryName"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="e.g., Tablet, Server, Printer"
                required
              />
              <p className="text-xs text-muted-foreground">
                Category names are case-sensitive and must be unique
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="categoryAssignmentType" className="text-sm">Assignment Type *</Label>
              <Select
                id="categoryAssignmentType"
                value={newCategoryAssignmentType}
                onChange={(e) => setNewCategoryAssignmentType(e.target.value as 'EMPLOYEE' | 'OFFICE')}
                required
              >
                <option value="EMPLOYEE">For Employees</option>
                <option value="OFFICE">For Offices</option>
              </Select>
              <p className="text-xs text-muted-foreground">
                Select whether equipment in this category is assigned to employees or offices
              </p>
            </div>
            <div className="grid gap-2 rounded-md border border-border/80 p-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={newCategoryRequiresSerialNumber}
                  onCheckedChange={(checked) => setNewCategoryRequiresSerialNumber(checked === true)}
                />
                Requires Serial Number
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={newCategoryRequiresImei}
                  onCheckedChange={(checked) => setNewCategoryRequiresImei(checked === true)}
                />
                Requires IMEI
              </label>
            </div>
            <CategoryIconPicker value={newCategoryIcon} onChange={setNewCategoryIcon} />
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button 
                type="button" 
                variant="outline" 
                size="sm" 
                onClick={() => {
                  setCategoryDialogOpen(false)
                  setNewCategoryName('')
                  setNewCategoryAssignmentType('EMPLOYEE')
                  setNewCategoryRequiresSerialNumber(false)
                  setNewCategoryRequiresImei(false)
                  setNewCategoryIcon(EMPTY_ICON_VALUE)
                }}
              >
                    Close
              </Button>
              <Button type="submit" size="sm" disabled={creatingCategory || !newCategoryName.trim()}>
                {creatingCategory ? 'Creating...' : 'Create Category'}
              </Button>
            </div>
          </form>
            </div>
          </div>
      </DetailSidePanel>

      {/* Edit Category Dialog */}
      <Dialog open={editCategoryDialogOpen} onOpenChange={setEditCategoryDialogOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">Edit Category</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Update category name and assignment type
            </DialogDescription>
          </DialogHeader>
          {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- Category editing is a client-managed admin dialog; server action migration belongs in a larger forms pass. */}
          <form onSubmit={(e) => {
            e.preventDefault()
            if (editingCategoryRef.current) {
              handleUpdateCategory(
                editingCategoryRef.current.id,
                editCategoryName,
                editCategoryAssignmentType,
                editCategoryRequiresSerialNumber,
                editCategoryRequiresImei,
                editCategoryIcon,
              )
            }
          }} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="editCategoryName" className="text-sm">Category Name *</Label>
              <Input
                id="editCategoryName"
                value={editCategoryName}
                onChange={(e) => setEditCategoryName(e.target.value)}
                placeholder="e.g., Tablet, Server, Printer"
                required
                autoFocus
              />
              <p className="text-xs text-muted-foreground">
                Category names are case-sensitive and must be unique
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="editCategoryAssignmentType" className="text-sm">Assignment Type *</Label>
              <Select
                id="editCategoryAssignmentType"
                value={editCategoryAssignmentType}
                onChange={(e) => setEditCategoryAssignmentType(e.target.value as 'EMPLOYEE' | 'OFFICE')}
                required
              >
                <option value="EMPLOYEE">For Employees</option>
                <option value="OFFICE">For Offices</option>
              </Select>
              <p className="text-xs text-muted-foreground">
                Select whether equipment in this category is assigned to employees or offices
              </p>
            </div>
            <div className="grid gap-2 rounded-md border border-border/80 p-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={editCategoryRequiresSerialNumber}
                  onCheckedChange={(checked) => setEditCategoryRequiresSerialNumber(checked === true)}
                />
                Requires Serial Number
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={editCategoryRequiresImei}
                  onCheckedChange={(checked) => setEditCategoryRequiresImei(checked === true)}
                />
                Requires IMEI
              </label>
            </div>
            <CategoryIconPicker value={editCategoryIcon} onChange={setEditCategoryIcon} />
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button 
                type="button" 
                variant="outline" 
                size="sm" 
                onClick={() => {
                  setEditCategoryDialogOpen(false)
                  editingCategoryRef.current = null
                  setEditCategoryName('')
                  setEditCategoryAssignmentType('EMPLOYEE')
                  setEditCategoryRequiresSerialNumber(false)
                  setEditCategoryRequiresImei(false)
                  setEditCategoryIcon(EMPTY_ICON_VALUE)
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={updatingCategory || !editCategoryName.trim()}>
                {updatingCategory ? 'Updating...' : 'Update Category'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function CustomEquipmentPage() {
  return useCustomEquipmentPage()
}
