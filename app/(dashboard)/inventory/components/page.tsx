'use client'

import Link from 'next/link'
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { keepPreviousPageDataForSameContext } from '@/lib/pagination-query'
import { Button } from '@/components/ui/button'
import { Pagination as SharedPagination } from '@/components/ui/page-patterns'
import { DetailSidePanel } from '@/components/history/detail-side-panel'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { FilterDropdown } from '@/components/ui/filter-dropdown'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DetailPill } from '@/components/ui/detail-pill'
import { useToast } from '@/components/providers/toast-context'
import { DEFAULT_PAGE_SIZE } from '@/lib/ui-constants'
import { Cpu, DesktopTower, MagnifyingGlass, Package, PencilSimple, Plus, Trash, Wrench } from '@phosphor-icons/react'
import { FolderPlus } from 'lucide-react'
import { CategoryIcon } from '@/components/categories/category-icon'
import { InventoryCategoryManager, type InventoryCategory } from '@/components/categories/inventory-category-manager'
import { StockDistribution } from '@/components/inventory/stock-distribution'
import { useCostSettings } from '@/lib/hooks/use-cost-settings'
import { AssetTagField } from '@/components/inventory/asset-tag-field'
import { InventoryUnitDraftEditor, type InventoryUnitDraft } from '@/components/inventory/inventory-unit-draft-editor'
import { WizardStepIndicator } from '@/components/workflow/wizard-step-indicator'
import { COMPONENT_ROLES, COMPONENT_ROLE_LABELS, REQUIRED_PC_BUILD_ROLES, componentRoleLabel, inferComponentRole, type ComponentRole } from '@/lib/component-roles'
import { isEligibleComponentInstallEquipment } from '@/lib/component-install-eligibility'
import { IdentityDetailsTooltip } from '@/components/history/equipment-identity-tooltip'
import { searchPlaceholder } from '@/lib/search-contracts'

const PAGE_SIZE = DEFAULT_PAGE_SIZE
const PRODUCT_PANEL_PAGE_SIZE = 15

interface Office {
  id: string
  name: string
}

interface InventoryComponent {
  id: string
  name: string
  componentType: string
  role: ComponentRole | null
  categoryId: string | null
  componentCategory?: InventoryCategory | null
  assetTag: string | null
  serialNumber: string | null
  specs: string | null
  status: string
  officeId: string
  office: Office
  installedEquipment: null | {
    id: string
    assetTag: string | null
    serialNumber: string | null
    equipmentType: { name: string }
  }
  unitCost: number | null
  currency: string | null
}

interface InstallEquipmentOption {
  id: string
  assetTag: string | null
  serialNumber: string | null
  imei: string | null
  status: string
  lifecycleStage: string
  equipmentType: {
    name: string
    category: string
    isCustom: boolean
    equipmentCategory?: { name: string; requiresImei: boolean } | null
  }
}

type EquipmentPage = {
  equipment: InstallEquipmentOption[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
}

type ComponentPanel = 'add' | 'install' | 'build' | 'categories' | null
type ComponentFormData = { name: string; categoryId: string; componentType: string; role: ComponentRole | ''; officeId: string; assetTag: string; serialNumber: string; specs: string; quantity: string; unitCost: string; currency: string }
type ComponentFilterOptions = { types: string[]; statuses: string[] }
type BuildSlot = { key: string; componentId: string }
type BuildSelections = Record<ComponentRole, BuildSlot[]>
type ReplacementConflict = { id: string; name: string; assetTag: string | null; serialNumber: string | null; role: ComponentRole }

const EMPTY_COMPONENTS: InventoryComponent[] = []
const EMPTY_CATEGORIES: InventoryCategory[] = []
const CORE_PC_BUILD_ROLES: ComponentRole[] = ['CPU', 'MOTHERBOARD', 'RAM', 'STORAGE']
const EXPANSION_PC_BUILD_ROLES: ComponentRole[] = ['GPU', 'PSU', 'COOLER', 'CASE']
const emptyBuildSelections = (): BuildSelections => Object.fromEntries(COMPONENT_ROLES.map((role) => [role, [{ key: `${role}-initial`, componentId: '' }]])) as BuildSelections

function resolvedComponentRole(component: InventoryComponent): ComponentRole | null {
  return component.role || inferComponentRole(component.componentType, component.name, component.specs)
}

function ComponentDetailsTooltip({ component }: { component: InventoryComponent }) {
  const installedEquipment = component.installedEquipment
  const installedValue = installedEquipment
    ? `${installedEquipment.equipmentType.name} (${installedEquipment.assetTag || installedEquipment.serialNumber || installedEquipment.id})`
    : null

  return (
    <IdentityDetailsTooltip
      title="Component details"
      ariaLabel={`Details for ${component.name}`}
      fields={[
        { label: 'Asset Tag', value: component.assetTag },
        { label: 'Serial', value: component.serialNumber },
        { label: 'Installed', value: installedValue, copyValue: installedEquipment?.serialNumber || null },
      ]}
    >
      <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={(event) => event.stopPropagation()}>
        View
        <span className="sr-only"> component details for {component.name}</span>
      </Button>
    </IdentityDetailsTooltip>
  )
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  if (!response.ok) throw new Error(`Request failed: ${response.status}`)
  return response.json()
}

async function fetchInstallEquipment(officeId: string): Promise<InstallEquipmentOption[]> {
  if (!officeId) return []
  const firstPage = await fetchJson<EquipmentPage>(`/api/equipment?officeId=${encodeURIComponent(officeId)}&page=1&limit=20`)
  const availableEquipment: InstallEquipmentOption[] = []
  for (const page of [firstPage]) {
    for (const equipment of page.equipment) {
      if (isEligibleComponentInstallEquipment(equipment)) availableEquipment.push(equipment)
    }
  }
  return availableEquipment
}

function statusLabel(status: string) {
  return status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

const COMPONENT_STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'IN_STOCK', label: 'In Stock' },
  { value: 'INSTALLED', label: 'Installed' },
  { value: 'RETIRED', label: 'Retired' },
  { value: 'CONSUMED', label: 'Consumed' },
]

function componentCategoryName(component: Pick<InventoryComponent, 'componentType' | 'componentCategory'>) {
  return component.componentCategory?.name || component.componentType
}

function ComponentsHeader({ onOpenPanel }: { onOpenPanel: (panel: Exclude<ComponentPanel, null>) => void }) {
  return (
    <div className="border-b border-border/70 pb-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
            <Cpu className="h-5 w-5" weight="duotone" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Components</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Track component stock, install parts on equipment, or build CUSTOM PC BUILD inventory items.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => onOpenPanel('categories')}>
            <FolderPlus className="h-4 w-4" />
            Catalog Settings
          </Button>
          <Button onClick={() => onOpenPanel('add')}>
            <Plus className="h-4 w-4" />
            Add Component
          </Button>
          <Button variant="outline" onClick={() => onOpenPanel('install')}>
            <Wrench className="h-4 w-4" />
            Install on Equipment
          </Button>
          <Button variant="outline" onClick={() => onOpenPanel('build')}>
            <DesktopTower className="h-4 w-4" />
            Create PC Build
          </Button>
        </div>
      </div>
    </div>
  )
}

function ComponentsStats({ total, inStock, installed }: { total: number; inStock: number; installed: number }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <StatCard icon={Package} label="Components" value={total} />
      <StatCard icon={Package} label="In Stock" value={inStock} />
      <StatCard icon={Wrench} label="Installed" value={installed} />
    </div>
  )
}

function ComponentsFilterToolbar({
  search,
  typeFilter,
  officeFilter,
  statusFilter,
  filterOptions,
  offices,
  onSearchChange,
  onTypeFilterChange,
  onOfficeFilterChange,
  onStatusFilterChange,
}: {
  search: string
  typeFilter: string
  officeFilter: string
  statusFilter: string
  filterOptions: ComponentFilterOptions
  offices: Office[]
  onSearchChange: (value: string) => void
  onTypeFilterChange: (value: string) => void
  onOfficeFilterChange: (value: string) => void
  onStatusFilterChange: (value: string) => void
}) {
  return (
    <div className="grid gap-2 border-y border-border/70 bg-background py-3 md:grid-cols-4">
      <div className="space-y-2">
        <Label>Search by identifier</Label>
        <div className="relative">
          <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => onSearchChange(event.target.value)} className="pl-9" placeholder={searchPlaceholder('components')} />
        </div>
      </div>
      <div className="space-y-2">
        <Label>Type</Label>
        <FilterDropdown ariaLabel="Filter components by type" value={typeFilter} onChange={onTypeFilterChange} options={[{ value: '', label: 'All component types' }, ...filterOptions.types.map((type) => ({ value: type, label: type }))]} />
      </div>
      <div className="space-y-2">
        <Label>Office</Label>
        <FilterDropdown ariaLabel="Filter components by office" value={officeFilter} onChange={onOfficeFilterChange} options={[{ value: '', label: 'All offices' }, ...offices.map((office) => ({ value: office.id, label: office.name }))]} />
      </div>
      <div className="space-y-2">
        <Label>Status</Label>
        <FilterDropdown ariaLabel="Filter components by status" value={statusFilter} onChange={onStatusFilterChange} options={COMPONENT_STATUS_OPTIONS} />
      </div>
    </div>
  )
}

function ComponentsTable({
  components,
  onUninstall,
  onEdit,
  onDelete,
}: {
  components: InventoryComponent[]
  onUninstall: (componentId: string, destination: 'RETURN_TO_STOCK' | 'RETIRE') => void
  onEdit: (component: InventoryComponent) => void
  onDelete: (component: InventoryComponent) => void
}) {
  const costSettings = useCostSettings()
  return (
    <>
    <div className="space-y-2 md:hidden">
      {components.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border/80 px-3 py-8 text-center text-sm text-muted-foreground">No components found.</div>
      ) : null}
      {components.map((component) => (
        <article key={component.id} className="rounded-lg border border-border/80 bg-card p-3 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <CategoryIcon icon={component.componentCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={componentCategoryName(component)} className="h-9 w-9" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{component.name}</div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">{componentCategoryName(component)} / {component.office.name}</div>
            </div>
            <DetailPill variant={component.status === 'IN_STOCK' ? 'success' : component.status === 'INSTALLED' ? 'info' : 'neutral'}>
              {statusLabel(component.status)}
            </DetailPill>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/70 pt-3 text-xs">
            <div>
              <div className="text-muted-foreground">Asset Tag</div>
              <div className="truncate font-medium">{component.assetTag || '-'}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Serial</div>
              <div className="truncate font-medium">{component.serialNumber || '-'}</div>
            </div>
            <div className="col-span-2">
              <div className="text-muted-foreground">Specs</div>
              <div className="truncate font-medium">{component.specs || '-'}</div>
            </div>
            <div className="col-span-2">
              <div className="text-muted-foreground">Installed on</div>
              <div className="truncate font-medium">
                {component.installedEquipment ? `${component.installedEquipment.equipmentType.name} (${component.installedEquipment.assetTag || component.installedEquipment.serialNumber || component.installedEquipment.id})` : '-'}
              </div>
            </div>
          </div>
          {component.status === 'INSTALLED' ? (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button size="sm" variant="outline" onClick={() => onUninstall(component.id, 'RETURN_TO_STOCK')}>
                Return to stock
              </Button>
              <Button size="sm" variant="outline" onClick={() => onUninstall(component.id, 'RETIRE')}>
                Retire
              </Button>
            </div>
          ) : null}
        </article>
      ))}
    </div>

    <div className="hidden overflow-x-auto border-y border-border/80 md:block">
      <Table className="min-w-[900px] table-auto">
        <TableHeader>
          <TableRow>
            <TableHead className="min-w-[180px]">Component</TableHead>
            <TableHead className="min-w-[140px]">Type</TableHead>
            <TableHead className="min-w-[170px]">Office</TableHead>
            <TableHead className="whitespace-nowrap">Status</TableHead>
            {costSettings.enabled && <TableHead className="whitespace-nowrap">Cost</TableHead>}
            <TableHead className="whitespace-nowrap">Details</TableHead>
            <TableHead className="whitespace-nowrap">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {components.length === 0 ? (
            <TableRow>
              <TableCell colSpan={costSettings.enabled ? 7 : 6} className="py-8 text-center text-muted-foreground">No components found.</TableCell>
            </TableRow>
          ) : null}
          {components.map((component) => (
            <TableRow key={component.id}>
              <TableCell className="font-medium">
                <div className="flex min-w-0 items-center gap-3">
                  <CategoryIcon icon={component.componentCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={componentCategoryName(component)} className="h-9 w-9" />
                  <span className="truncate">{component.name}</span>
                </div>
              </TableCell>
              <TableCell>
                <div className="flex min-w-0 items-center gap-2">
                  <CategoryIcon icon={component.componentCategory || { iconType: 'POOL', iconKey: undefined }} fallbackName={componentCategoryName(component)} className="h-7 w-7" />
                  <span className="truncate">{componentCategoryName(component)}</span>
                </div>
              </TableCell>
              <TableCell>{component.office.name}</TableCell>
              <TableCell>
                <DetailPill variant={component.status === 'IN_STOCK' ? 'success' : component.status === 'INSTALLED' ? 'info' : 'neutral'}>
                  {statusLabel(component.status)}
                </DetailPill>
              </TableCell>
              {costSettings.enabled && <TableCell>{component.unitCost == null ? '-' : `${component.unitCost.toLocaleString()} ${costSettings.currency}`}</TableCell>}
              <TableCell>
                <ComponentDetailsTooltip component={component} />
              </TableCell>
              <TableCell>
                <div className="flex flex-nowrap items-center gap-1">
                  <Button size="icon" variant="ghost" className="h-8 w-8" title="Edit" aria-label="Edit component" onClick={() => onEdit(component)}><PencilSimple className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" title="Delete" aria-label="Delete component" onClick={() => onDelete(component)}><Trash className="h-4 w-4" /></Button>
                {component.status === 'INSTALLED' ? (
                  <div className="flex flex-nowrap gap-1">
                    <Button size="icon" variant="ghost" className="h-8 w-8" title="Return to stock" aria-label="Return component to stock" onClick={() => onUninstall(component.id, 'RETURN_TO_STOCK')}><Package className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" title="Retire" aria-label="Retire component" onClick={() => onUninstall(component.id, 'RETIRE')}><Wrench className="h-4 w-4" /></Button>
                  </div>
                ) : null}</div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    </>
  )
}

function AddComponentPanel({
  open,
  offices,
  categories,
  form,
  units,
  saving,
  preparingUnits,
  onClose,
  onFormChange,
  onUnitsChange,
  onPrepareUnits,
  onSubmit,
  editing,
}: {
  open: boolean
  offices: Office[]
  categories: InventoryCategory[]
  form: ComponentFormData
  units: InventoryUnitDraft[]
  saving: boolean
  preparingUnits: boolean
  onClose: () => void
  onFormChange: (form: ComponentFormData) => void
  onUnitsChange: (units: InventoryUnitDraft[]) => void
  onPrepareUnits: () => void
  onSubmit: () => void
  editing: boolean
}) {
  const costSettings = useCostSettings()
  const categoryOptions = [{ value: '', label: 'Select category' }, ...categories.map((category) => ({ value: category.id, label: category.name }))]
  const quantity = Math.max(1, Number(form.quantity || 1))
  const unitsPrepared = units.length === quantity
  const hasDuplicateAssetTags = new Set(units.map((unit) => unit.assetTag.trim().toLowerCase())).size !== units.length
  const unitsValid = unitsPrepared && units.every((unit) => unit.assetTag.trim()) && !hasDuplicateAssetTags
  return (
    <DetailSidePanel open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()} title={editing ? 'Edit Component' : 'Add Component'} description={editing ? 'Update this component record.' : 'Create a component record in office stock.'} size={editing ? 'standard' : 'wide'}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Name"><Input value={form.name} onChange={(event) => onFormChange({ ...form, name: event.target.value, ...(!editing ? { assetTag: '' } : {}) })} /></Field>
          <Field label="Category">
            <FilterDropdown
              ariaLabel="Select component category"
              value={form.categoryId}
              onChange={(value) => {
                const category = categories.find((item) => item.id === value)
                onFormChange({ ...form, categoryId: value, componentType: category?.name || '', ...(!editing ? { assetTag: '' } : {}) })
              }}
              options={categoryOptions}
            />
          </Field>
          <Field label="Hardware Role">
            <FilterDropdown
              ariaLabel="Select component hardware role"
              value={form.role}
              onChange={(value) => onFormChange({ ...form, role: value as ComponentRole | '' })}
              options={[{ value: '', label: 'Select hardware role' }, ...COMPONENT_ROLES.map((role) => ({ value: role, label: COMPONENT_ROLE_LABELS[role] }))]}
            />
          </Field>
          <Field label="Office">
            <Select value={form.officeId} onChange={(event) => onFormChange({ ...form, officeId: event.target.value })}>
              <option value="">Select office</option>
              {offices.map((office) => <option key={office.id} value={office.id}>{office.name}</option>)}
            </Select>
          </Field>
          {editing ? <AssetTagField value={form.assetTag} editable onChange={(assetTag) => onFormChange({ ...form, assetTag })} /> : <Field label="Quantity"><Input type="number" min={1} max={100} value={form.quantity} onChange={(event) => onFormChange({ ...form, quantity: event.target.value })} /></Field>}
          {editing ? <Field label="Serial Number"><Input value={form.serialNumber} onChange={(event) => onFormChange({ ...form, serialNumber: event.target.value })} /></Field> : null}
          <Field label="Specs"><Input value={form.specs} onChange={(event) => onFormChange({ ...form, specs: event.target.value })} /></Field>
          {costSettings.enabled && <Field label={`Cost per unit (${costSettings.currency}, optional)`}><Input type="number" min="0" step="0.01" value={form.unitCost} onChange={(event) => onFormChange({ ...form, unitCost: event.target.value })} /></Field>}
        </div>
        {!editing ? (
          <div className="space-y-3">
            <div className="flex flex-col gap-3 rounded-lg border border-border/80 bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-sm font-medium">Prepare {quantity} {quantity === 1 ? 'unit' : 'units'}</div>
                <p className="mt-0.5 text-xs text-muted-foreground">Generate an identity for every physical component, then optionally enter each serial number.</p>
              </div>
              <Button type="button" variant="outline" onClick={onPrepareUnits} disabled={!form.name || !form.categoryId || !form.officeId || preparingUnits}>
                {preparingUnits ? 'Preparing...' : unitsPrepared ? 'Prepare Again' : 'Prepare Units'}
              </Button>
            </div>
            <InventoryUnitDraftEditor units={units} noun="component" onChange={onUnitsChange} />
            {hasDuplicateAssetTags ? <p className="text-sm text-destructive">Every prepared unit must have a unique asset tag.</p> : null}
          </div>
        ) : null}
        <div className="flex justify-end border-t border-border/70 pt-4">
          <Button type="submit" disabled={!form.name || !form.categoryId || !form.role || !form.officeId || (!editing && !unitsValid) || saving || preparingUnits}>
            <Plus className="h-4 w-4" />
            {editing ? 'Save Changes' : `Add ${quantity} ${quantity === 1 ? 'Component' : 'Components'}`}
          </Button>
        </div>
      </form>
    </DetailSidePanel>
  )
}

function InstallComponentPanel({
  open,
  offices,
  categories,
  components,
  officeId,
  categoryId,
  selectedComponentId,
  equipment,
  selectedEquipmentId,
  replacementConflict,
  saving,
  onClose,
  onOfficeChange,
  onCategoryChange,
  onSelectedComponentChange,
  onSelectedEquipmentChange,
  onSubmit,
  onReplace,
}: {
  open: boolean
  offices: Office[]
  categories: InventoryCategory[]
  components: InventoryComponent[]
  officeId: string
  categoryId: string
  selectedComponentId: string
  equipment: InstallEquipmentOption[]
  selectedEquipmentId: string
  replacementConflict: ReplacementConflict | null
  saving: boolean
  onClose: () => void
  onOfficeChange: (value: string) => void
  onCategoryChange: (value: string) => void
  onSelectedComponentChange: (value: string) => void
  onSelectedEquipmentChange: (value: string) => void
  onSubmit: () => void
  onReplace: (destination: 'RETURN_TO_STOCK' | 'RETIRE') => void
}) {
  const officeComponents = components.filter((component) => component.officeId === officeId)
  const categoryComponents = officeComponents.filter((component) => (component.categoryId || '__uncategorized__') === categoryId)
  const availableCategoryIds = new Set(officeComponents.map((component) => component.categoryId || '__uncategorized__'))
  const categoryOptions = categories.reduce<Array<{ value: string; label: string }>>((options, category) => {
    if (availableCategoryIds.has(category.id)) options.push({ value: category.id, label: category.name })
    return options
  }, [
    { value: '', label: 'Select category' },
  ])
  if (availableCategoryIds.has('__uncategorized__')) categoryOptions.push({ value: '__uncategorized__', label: 'Uncategorized' })

  return (
    <DetailSidePanel open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()} title="Install on Equipment" description="Choose an office and category first, then select the exact component and equipment from that location." size="standard">
      <div className="space-y-4">
        <Field label="Office">
          <Select value={officeId} onChange={(event) => onOfficeChange(event.target.value)}>
            <option value="">Select office</option>
            {offices.map((office) => <option key={office.id} value={office.id}>{office.name}</option>)}
          </Select>
        </Field>
        {officeId ? <Field label="Category">
          <FilterDropdown ariaLabel="Select component category for installation" value={categoryId} onChange={onCategoryChange} options={categoryOptions} />
        </Field> : null}
        {officeId && categoryId ? <Field label="Component">
          <FilterDropdown
            ariaLabel="Select in-stock component"
            value={selectedComponentId}
            onChange={onSelectedComponentChange}
            options={[{ value: '', label: 'Select in-stock component' }, ...categoryComponents.map((component) => ({
              value: component.id,
              label: `${componentRoleLabel(resolvedComponentRole(component))} · ${component.name}${component.assetTag ? ` · ${component.assetTag}` : ''}${component.serialNumber ? ` · S/N ${component.serialNumber}` : ''}`,
            }))]}
          />
        </Field> : null}
        {officeId && categoryId ? <Field label="Equipment">
          <FilterDropdown
            ariaLabel="Select equipment for component installation"
            value={selectedEquipmentId}
            onChange={onSelectedEquipmentChange}
            options={[{ value: '', label: 'Select equipment in this office' }, ...equipment.map((item) => ({
              value: item.id,
              label: `${item.equipmentType.name}${item.assetTag ? ` · ${item.assetTag}` : ''}${item.serialNumber ? ` · S/N ${item.serialNumber}` : ''}${item.imei ? ` · IMEI ${item.imei}` : ''} · ${item.status.replaceAll('_', ' ')}`,
            }))]}
          />
        </Field> : null}
        {!officeId ? <div className="rounded-lg border border-dashed border-border/80 p-6 text-center text-sm text-muted-foreground">Select an office to load its available components and equipment.</div> : null}
        {officeId && officeComponents.length === 0 ? <p className="text-sm text-muted-foreground">No in-stock components are available in this office.</p> : null}
        {replacementConflict ? (
          <div className="space-y-3 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3">
            <div>
              <p className="text-sm font-medium">{componentRoleLabel(replacementConflict.role)} already installed</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {replacementConflict.name}{replacementConflict.assetTag ? ` · ${replacementConflict.assetTag}` : ''}. Choose what should happen to the replaced unit.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => onReplace('RETURN_TO_STOCK')} disabled={saving}>Replace & return old to stock</Button>
              <Button type="button" variant="outline" onClick={() => onReplace('RETIRE')} disabled={saving}>Replace & retire old</Button>
            </div>
          </div>
        ) : null}
        <div className="flex justify-end border-t border-border/70 pt-4">
          <Button onClick={onSubmit} disabled={!selectedComponentId || !selectedEquipmentId || saving || Boolean(replacementConflict)}>
            <Wrench className="h-4 w-4" />
            Install
          </Button>
        </div>
      </div>
    </DetailSidePanel>
  )
}

function PcBuildPanel({
  open,
  offices,
  buildOfficeId,
  buildStep,
  components,
  selections,
  saving,
  onClose,
  onOfficeChange,
  onStepChange,
  onSelectionChange,
  onAddSlot,
  onRemoveSlot,
  onSubmit,
}: {
  open: boolean
  offices: Office[]
  buildOfficeId: string
  buildStep: 1 | 2
  components: InventoryComponent[]
  selections: BuildSelections
  saving: boolean
  onClose: () => void
  onOfficeChange: (value: string) => void
  onStepChange: (value: 1 | 2) => void
  onSelectionChange: (role: ComponentRole, index: number, componentId: string) => void
  onAddSlot: (role: 'RAM' | 'STORAGE') => void
  onRemoveSlot: (role: 'RAM' | 'STORAGE', index: number) => void
  onSubmit: () => void
}) {
  const selectedIds = new Set(Object.values(selections).flatMap((slots) => slots.flatMap((slot) => slot.componentId ? [slot.componentId] : [])))
  const selectedCount = selectedIds.size
  const requiredComplete = REQUIRED_PC_BUILD_ROLES.every((role) => selections[role].some((slot) => Boolean(slot.componentId)))
  const coreComplete = CORE_PC_BUILD_ROLES.every((role) => selections[role].some((slot) => Boolean(slot.componentId)))
  const visibleRoles = buildStep === 1 ? CORE_PC_BUILD_ROLES : EXPANSION_PC_BUILD_ROLES
  const componentOptions = (role: ComponentRole, currentId: string) => components.reduce<Array<{ value: string; label: string; keywords?: string }>>((options, component) => {
    if (resolvedComponentRole(component) === role && (!selectedIds.has(component.id) || component.id === currentId)) {
      options.push({
        value: component.id,
        label: `${component.name}${component.specs ? ` · ${component.specs}` : ''}${component.assetTag ? ` · ${component.assetTag}` : ''}${component.serialNumber ? ` · S/N ${component.serialNumber}` : ''}`,
        keywords: [component.assetTag, component.serialNumber].filter(Boolean).join(' '),
      })
    }
    return options
  }, [{ value: '', label: `Select ${COMPONENT_ROLE_LABELS[role].toLowerCase()}` }])

  return (
    <DetailSidePanel
      open={open}
      onOpenChange={(nextOpen) => !nextOpen && onClose()}
      title="Create PC Build"
      description="Build a workstation in two focused steps. RAM and storage support multiple units."
      size="standard"
      className="sm:!bottom-auto sm:!top-1/2 sm:!max-h-[calc(100dvh-2rem)] sm:!-translate-y-1/2"
    >
      <div className="space-y-4">
        <WizardStepIndicator steps={['Core Hardware', 'Power & Expansion']} currentIndex={buildStep - 1} />
        <Field label="Office">
          <Select value={buildOfficeId} onChange={(event) => onOfficeChange(event.target.value)}>
            <option value="">Select office</option>
            {offices.map((office) => <option key={office.id} value={office.id}>{office.name}</option>)}
          </Select>
        </Field>
        {!buildOfficeId ? <div className="rounded-lg border border-dashed border-border/80 p-8 text-center text-sm text-muted-foreground">Select an office to load its in-stock components.</div> : null}
        {buildOfficeId ? <div className="grid gap-3 md:grid-cols-2">
          {visibleRoles.map((role) => {
            const required = REQUIRED_PC_BUILD_ROLES.includes(role)
            const multi = role === 'RAM' || role === 'STORAGE'
            const availableCount = components.filter((component) => resolvedComponentRole(component) === role).length
            return (
              <div key={role} className="space-y-2 rounded-lg border border-border/80 bg-muted/15 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">{COMPONENT_ROLE_LABELS[role]} {required ? <span className="text-destructive">*</span> : <span className="font-normal text-muted-foreground">(optional)</span>}</div>
                    <div className="text-xs text-muted-foreground">{availableCount} available in this office</div>
                  </div>
                  {multi ? <Button type="button" size="sm" variant="ghost" onClick={() => onAddSlot(role)} disabled={availableCount <= selections[role].length}><Plus className="h-3.5 w-3.5" />Add</Button> : null}
                </div>
                {selections[role].map((slot, index) => (
                  <div key={slot.key} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1"><FilterDropdown ariaLabel={`Select ${COMPONENT_ROLE_LABELS[role]}`} value={slot.componentId} onChange={(value) => onSelectionChange(role, index, value)} options={componentOptions(role, slot.componentId)} /></div>
                    {multi && selections[role].length > 1 ? <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${COMPONENT_ROLE_LABELS[role]} slot`} onClick={() => onRemoveSlot(role, index)}><Trash className="h-4 w-4" /></Button> : null}
                  </div>
                ))}
              </div>
            )
          })}
        </div> : null}
        {buildOfficeId && components.some((component) => !resolvedComponentRole(component)) ? (
          <p className="text-xs text-muted-foreground">Some older components are unclassified and are excluded. Edit them and select a hardware role to use them in a build.</p>
        ) : null}
        {buildStep === 2 ? <div className="rounded-lg border border-border/80 bg-muted/20 p-3 text-sm">
          <div className="font-medium">Build review</div>
          <div className="mt-1 text-muted-foreground">{selectedCount} physical {selectedCount === 1 ? 'component' : 'components'} selected · CPU, motherboard, RAM, storage, and power supply are required.</div>
        </div> : null}
        <div className="flex items-center justify-between border-t border-border/70 pt-4">
          {buildStep === 1 ? (
            <>
              <span className="text-sm text-muted-foreground">Complete the four core roles to continue.</span>
              <Button onClick={() => onStepChange(2)} disabled={!buildOfficeId || !coreComplete}>Next: Power & Expansion</Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onStepChange(1)}>Back</Button>
              <Button onClick={onSubmit} disabled={!buildOfficeId || !requiredComplete || saving}>
                <Cpu className="h-4 w-4" />
                Create CUSTOM PC BUILD
              </Button>
            </>
          )}
        </div>
      </div>
    </DetailSidePanel>
  )
}

// react-doctor-disable-next-line react-doctor/no-giant-component, react-doctor/prefer-useReducer -- This page is an orchestration shell around extracted header, stats, table, add, install, build, and category components; keeping mutations together preserves atomic inventory workflows.
export default function ComponentsPage() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const costSettings = useCostSettings()
  const [panel, setPanel] = useState<ComponentPanel>(null)
  const [form, setForm] = useState<ComponentFormData>({ name: '', categoryId: '', componentType: '', role: '', officeId: '', assetTag: '', serialNumber: '', specs: '', quantity: '1', unitCost: '', currency: 'EUR' })
  const [componentUnits, setComponentUnits] = useState<InventoryUnitDraft[]>([])
  const [preparingComponentUnits, setPreparingComponentUnits] = useState(false)
  const [componentSaving, setComponentSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [installOfficeId, setInstallOfficeId] = useState('')
  const [installCategoryId, setInstallCategoryId] = useState('')
  const [selectedComponentId, setSelectedComponentId] = useState('')
  const [selectedEquipmentId, setSelectedEquipmentId] = useState('')
  const [replacementConflict, setReplacementConflict] = useState<ReplacementConflict | null>(null)
  const [buildOfficeId, setBuildOfficeId] = useState('')
  const [buildStep, setBuildStep] = useState<1 | 2>(1)
  const [buildSelections, setBuildSelections] = useState<BuildSelections>(emptyBuildSelections)
  const [search, setSearch] = useState('')
  useEffect(() => {
    const requestedSearch = new URLSearchParams(window.location.search).get('search')
    if (requestedSearch) setSearch(requestedSearch)
  }, [])
  const [typeFilter, setTypeFilter] = useState('')
  const [officeFilter, setOfficeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [inventoryView, setInventoryView] = useState<'products' | 'units' | 'installed'>('products')
  const [selectedProductKey, setSelectedProductKey] = useState<string | null>(null)
  const [productFilters, setProductFilters] = useState({ component: '', type: '', office: '', identity: '', status: '', installedOn: '' })
  const [productPanelPage, setProductPanelPage] = useState(1)
  const deferredSearch = useDeferredValue(search)

  const { data: offices = [] } = useQuery({ queryKey: ['offices'], queryFn: () => fetchJson<Office[]>('/api/offices') })
  const componentsQueryKey = ['components', 'page', inventoryView, currentPage, deferredSearch, typeFilter, officeFilter, statusFilter] as const
  const { data, isFetching, isPlaceholderData } = useQuery({
    queryKey: componentsQueryKey,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ paged: 'true', view: inventoryView, page: String(currentPage), pageSize: String(PAGE_SIZE) })
      if (deferredSearch.trim()) params.set('search', deferredSearch.trim())
      if (typeFilter) params.set('type', typeFilter)
      if (officeFilter) params.set('officeId', officeFilter)
      if (statusFilter) params.set('status', statusFilter)
      return fetchJson<{ items: any[]; pageInfo: { page: number; pageSize: number; totalItems: number; totalPages: number }; summary: { total: number; inStock: number; installed: number } }>(`/api/components?${params}`, { signal })
    },
    placeholderData: (previous, previousQuery) => keepPreviousPageDataForSameContext(
      previous,
      previousQuery,
      componentsQueryKey,
      3,
    ),
  })
  const { data: componentCategories = EMPTY_CATEGORIES } = useQuery({
    queryKey: ['component-categories'],
    queryFn: () => fetchJson<InventoryCategory[]>('/api/component-categories'),
  })
  const { data: installEquipment = [] } = useQuery({
    queryKey: ['install-equipment', installOfficeId],
    queryFn: () => fetchInstallEquipment(installOfficeId),
    enabled: panel === 'install' && Boolean(installOfficeId),
  })
  const serverProducts = inventoryView === 'products' ? (data?.items || []) as Array<{ key: string; name: string; category: string; specs: string; items: InventoryComponent[] }> : []
  const components = inventoryView === 'products'
    ? serverProducts.flatMap((product) => product.items)
    : (data?.items || EMPTY_COMPONENTS) as InventoryComponent[]
  const componentCategoryById = useMemo(
    () => new Map(componentCategories.map((category) => [category.id, category])),
    [componentCategories],
  )

  const submitComponent = async () => {
    setComponentSaving(true)
    try {
      const selectedCategory = componentCategoryById.get(form.categoryId)
      const response = await fetch(editingId ? `/api/components/${editingId}` : '/api/components', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          componentType: selectedCategory?.name || form.componentType,
          quantity: editingId ? 1 : Number(form.quantity || 1),
          units: editingId ? undefined : componentUnits,
          unitCost: form.unitCost ? Number(form.unitCost) : null,
        }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to create component')
      const createdCount = Array.isArray(payload.components) ? payload.components.length : 1
      setForm({ name: '', categoryId: '', componentType: '', role: '', officeId: '', assetTag: '', serialNumber: '', specs: '', quantity: '1', unitCost: '', currency: 'EUR' })
      setComponentUnits([])
      setEditingId(null)
      setPanel(null)
      await queryClient.invalidateQueries({ queryKey: ['components'] })
      toast.showSuccess(editingId ? 'Component updated' : `${createdCount} ${createdCount === 1 ? 'component' : 'components'} created`)
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to create component')
    } finally {
      setComponentSaving(false)
    }
  }
  const editComponent = (item: InventoryComponent) => { setEditingId(item.id); setComponentUnits([]); setForm({ name: item.name, categoryId: item.categoryId || '', componentType: item.componentType, role: resolvedComponentRole(item) || '', officeId: item.officeId, assetTag: item.assetTag || '', serialNumber: item.serialNumber || '', specs: item.specs || '', quantity: '1', unitCost: item.unitCost == null ? '' : String(item.unitCost), currency: item.currency || 'EUR' }); setPanel('add') }
  const deleteComponent = (item: InventoryComponent) => {
    toast.showConfirm(`Delete ${item.name}? This cannot be undone.`, async () => {
      const response = await fetch(`/api/components/${item.id}`, { method: 'DELETE' })
      const payload = await response.json()
      if (!response.ok) {
        toast.showError(payload.error || 'Failed to delete component')
        return
      }
      await queryClient.invalidateQueries({ queryKey: ['components'] })
      toast.showSuccess('Component deleted')
    })
  }

  const installMutation = useMutation({
    mutationFn: async (replacementDestination?: 'RETURN_TO_STOCK' | 'RETIRE') => {
      const response = await fetch('/api/components/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ componentId: selectedComponentId, equipmentId: selectedEquipmentId, replacementDestination }),
      })
      const payload = await response.json()
      if (response.status === 409 && payload.code === 'COMPONENT_REPLACEMENT_REQUIRED') {
        setReplacementConflict(payload.conflict)
        return { replacementRequired: true }
      }
      if (!response.ok) throw new Error(payload.error || 'Failed to install component')
      return payload
    },
    onSuccess: async (payload) => {
      if (payload?.replacementRequired) return
      setInstallOfficeId('')
      setInstallCategoryId('')
      setSelectedComponentId('')
      setSelectedEquipmentId('')
      setReplacementConflict(null)
      setPanel(null)
      await queryClient.invalidateQueries({ queryKey: ['components'] })
      toast.showSuccess('Component installation recorded')
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const uninstallMutation = useMutation({
    mutationFn: async ({ componentId, destination }: { componentId: string; destination: 'RETURN_TO_STOCK' | 'RETIRE' }) => {
      const response = await fetch('/api/components/uninstall', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ componentId, destination }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to remove component')
      return payload
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['components'] })
      toast.showSuccess('Component removed')
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const pcBuildMutation = useMutation({
    mutationFn: async () => {
      const selections = COMPONENT_ROLES.flatMap((role) => buildSelections[role].flatMap((slot) => slot.componentId ? [{ id: slot.componentId, role }] : []))
      const response = await fetch('/api/components/pc-build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ officeId: buildOfficeId, components: selections }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Failed to create PC build')
      return payload
    },
    onSuccess: async () => {
      setBuildSelections(emptyBuildSelections())
      setBuildOfficeId('')
      setBuildStep(1)
      setPanel(null)
      await queryClient.invalidateQueries({ queryKey: ['components'] })
      toast.showSuccess('CUSTOM PC BUILD created in inventory')
    },
    onError: (error: Error) => toast.showError(error.message),
  })

  const filterOptions = useMemo(() => {
    return {
      types: componentCategories.map((category) => category.name).sort((a, b) => a.localeCompare(b)),
      statuses: ['IN_STOCK', 'INSTALLED', 'RETIRED'],
    }
  }, [componentCategories])

  const filteredComponents = components

  const unitComponents = inventoryView === 'installed' ? filteredComponents.filter((item) => item.status === 'INSTALLED') : filteredComponents
  const unitTotalPages = data?.pageInfo.totalPages ?? 1
  const unitPage = data?.pageInfo.page ?? currentPage
  const paginatedComponents = unitComponents
  const componentProducts = serverProducts
  const productTotalPages = data?.pageInfo.totalPages ?? 1
  const productPage = data?.pageInfo.page ?? currentPage
  const paginatedProducts = componentProducts
  const selectedComponentProduct = componentProducts.find((product) => product.key === selectedProductKey) || null
  const selectedComponentFilterOptions = useMemo(() => {
    const items = selectedComponentProduct?.items || []
    const values = (selector: (item: InventoryComponent) => string) => Array.from(new Set(items.flatMap((item) => {
      const value = selector(item)
      return value ? [value] : []
    }))).sort((a, b) => a.localeCompare(b))
    return {
      components: values((item) => item.name),
      types: values(componentCategoryName),
      offices: values((item) => item.office.name),
      statuses: values((item) => item.status),
      installedOn: values((item) => item.installedEquipment ? `${item.installedEquipment.equipmentType.name}${item.installedEquipment.assetTag ? ` - ${item.installedEquipment.assetTag}` : ''}` : 'Not installed'),
    }
  }, [selectedComponentProduct])
  const filteredSelectedComponents = useMemo(() => {
    const identity = productFilters.identity.trim().toLowerCase()
    return (selectedComponentProduct?.items || []).filter((item) => {
      const installedOn = item.installedEquipment ? `${item.installedEquipment.equipmentType.name}${item.installedEquipment.assetTag ? ` - ${item.installedEquipment.assetTag}` : ''}` : 'Not installed'
      return (!productFilters.component || item.name === productFilters.component)
        && (!productFilters.type || componentCategoryName(item) === productFilters.type)
        && (!productFilters.office || item.office.name === productFilters.office)
        && (!identity || (item.assetTag || '').toLowerCase().includes(identity))
        && (!productFilters.status || item.status === productFilters.status)
        && (!productFilters.installedOn || installedOn === productFilters.installedOn)
    })
  }, [productFilters, selectedComponentProduct])
  const productPanelPageCount = Math.max(1, Math.ceil(filteredSelectedComponents.length / PRODUCT_PANEL_PAGE_SIZE))
  const effectiveProductPanelPage = Math.min(productPanelPage, productPanelPageCount)
  const paginatedSelectedComponents = filteredSelectedComponents.slice(
    (effectiveProductPanelPage - 1) * PRODUCT_PANEL_PAGE_SIZE,
    effectiveProductPanelPage * PRODUCT_PANEL_PAGE_SIZE,
  )
  const allInStockComponents = useMemo(
    () => components.filter((component) => component.status === 'IN_STOCK'),
    [components],
  )
  const inStockComponents = useMemo(
    () => allInStockComponents.filter((component) => !buildOfficeId || component.officeId === buildOfficeId),
    [allInStockComponents, buildOfficeId],
  )

  const prepareComponentUnits = async () => {
    if (!form.name || !form.categoryId || !form.officeId) return
    const selectedCategory = componentCategoryById.get(form.categoryId)
    if (!selectedCategory) return
    const quantity = Math.max(1, Math.min(100, Number(form.quantity || 1)))
    setPreparingComponentUnits(true)
    try {
      const prepared: InventoryUnitDraft[] = []
      for (let index = 0; index < quantity; index += 1) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Sequential reservations keep the displayed batch order deterministic.
        const response = await fetch('/api/inventory/asset-tags/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entity: 'component', name: form.name, categoryId: selectedCategory.id, categoryName: selectedCategory.name, officeId: form.officeId }),
        })
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The response belongs to the ordered reservation above.
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Failed to prepare component units')
        prepared.push({ assetTag: payload.assetTag, serialNumber: componentUnits[index]?.serialNumber || '' })
      }
      setComponentUnits(prepared)
    } catch (error) {
      toast.showError(error instanceof Error ? error.message : 'Failed to prepare component units')
    } finally {
      setPreparingComponentUnits(false)
    }
  }

  const updateBuildSelection = (role: ComponentRole, index: number, componentId: string) => {
    setBuildSelections((current) => ({ ...current, [role]: current[role].map((slot, itemIndex) => itemIndex === index ? { ...slot, componentId } : slot) }))
  }

  return (
    <div className="space-y-5">
      <ComponentsHeader onOpenPanel={setPanel} />
      <ComponentsStats total={data?.summary.total ?? 0} inStock={data?.summary.inStock ?? 0} installed={data?.summary.installed ?? 0} />

      <div className="flex w-fit items-center gap-1 rounded-md border border-border/80 bg-muted/25 p-1">
        <Button size="sm" variant={inventoryView === 'products' ? 'default' : 'ghost'} onClick={() => { setInventoryView('products'); setCurrentPage(1) }}>Products</Button>
        <Button size="sm" variant={inventoryView === 'units' ? 'default' : 'ghost'} onClick={() => { setInventoryView('units'); setCurrentPage(1) }}>All Units</Button>
        <Button size="sm" variant={inventoryView === 'installed' ? 'default' : 'ghost'} onClick={() => { setInventoryView('installed'); setCurrentPage(1) }}>Installed</Button>
      </div>

      <section className="space-y-3">
        <ComponentsFilterToolbar
          search={search}
          typeFilter={typeFilter}
          officeFilter={officeFilter}
          statusFilter={statusFilter}
          filterOptions={filterOptions}
          offices={offices}
          onSearchChange={(value) => {
            setSearch(value)
            setCurrentPage(1)
          }}
          onTypeFilterChange={(value) => {
            setTypeFilter(value)
            setCurrentPage(1)
          }}
          onOfficeFilterChange={(value) => {
            setOfficeFilter(value)
            setCurrentPage(1)
          }}
          onStatusFilterChange={(value) => {
            setStatusFilter(value)
            setCurrentPage(1)
          }}
        />
        {inventoryView === 'products' ? (
          <><div className="overflow-x-auto rounded-lg border border-border/80 bg-card"><Table><TableHeader><TableRow><TableHead>Component product</TableHead><TableHead>Specs</TableHead><TableHead>Category</TableHead><TableHead className="min-w-[300px]">Total</TableHead>{costSettings.enabled && <TableHead>Stock Value</TableHead>}</TableRow></TableHeader><TableBody>{paginatedProducts.map((product) => { const available = product.items.filter((item) => item.status === 'IN_STOCK').length; const installed = product.items.filter((item) => item.status === 'INSTALLED').length; const retired = product.items.filter((item) => item.status === 'RETIRED').length; const activeValue = product.items.filter((item) => ['IN_STOCK', 'INSTALLED'].includes(item.status)).reduce((sum, item) => sum + Number(item.unitCost || 0), 0); const categoryIcon = product.items[0].componentCategory || { iconType: 'POOL' as const, iconKey: undefined }; return <TableRow key={product.key} className="cursor-pointer hover:bg-muted/40" onClick={() => { setProductPanelPage(1); setSelectedProductKey(product.key) }}><TableCell className="font-medium"><div className="flex min-w-0 items-center gap-2"><CategoryIcon icon={categoryIcon} fallbackName={product.category} className="h-9 w-9" /><span className="truncate">{product.name}</span></div></TableCell><TableCell className="text-muted-foreground">{product.specs}</TableCell><TableCell className="text-muted-foreground"><div className="flex items-center gap-2"><CategoryIcon icon={categoryIcon} fallbackName={product.category} className="h-7 w-7" /><span>{product.category}</span></div></TableCell><TableCell><StockDistribution label="components" total={product.items.length} segments={[{ label: 'Available', value: available, color: 'bg-emerald-500' }, { label: 'Installed', value: installed, color: 'bg-blue-500' }, { label: 'Retired', value: retired, color: 'bg-slate-500' }]} /></TableCell>{costSettings.enabled && <TableCell>{activeValue.toLocaleString()} {costSettings.currency}</TableCell>}</TableRow> })}</TableBody></Table></div><Pagination page={productPage} totalPages={productTotalPages} total={data?.pageInfo.totalItems ?? 0} onPageChange={setCurrentPage} disabled={isFetching && isPlaceholderData} /></>
        ) : (
          <>
            <ComponentsTable components={paginatedComponents} onUninstall={(componentId, destination) => uninstallMutation.mutate({ componentId, destination })} onEdit={editComponent} onDelete={(item) => void deleteComponent(item)} />
            <Pagination page={unitPage} totalPages={unitTotalPages} total={data?.pageInfo.totalItems ?? 0} onPageChange={setCurrentPage} disabled={isFetching && isPlaceholderData} />
          </>
        )}
      </section>

      <DetailSidePanel size="workspace" open={Boolean(selectedComponentProduct)} onOpenChange={(open) => { if (!open) { setSelectedProductKey(null); setProductFilters({ component: '', type: '', office: '', identity: '', status: '', installedOn: '' }); setProductPanelPage(1) } }} title={selectedComponentProduct?.name || 'Component product'} description={`${filteredSelectedComponents.length} of ${selectedComponentProduct?.items.length || 0} physical units`}>
        <div className="mb-4 grid gap-3 rounded-lg border border-border/80 bg-muted/20 p-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="space-y-1.5"><Label>Component</Label><FilterDropdown ariaLabel="Filter components by name" value={productFilters.component} onChange={(component) => { setProductFilters((current) => ({ ...current, component })); setProductPanelPage(1) }} options={[{ value: '', label: 'All components' }, ...selectedComponentFilterOptions.components.map((value) => ({ value, label: value }))]} /></div>
          <div className="space-y-1.5"><Label>Type</Label><FilterDropdown ariaLabel="Filter components by type" value={productFilters.type} onChange={(type) => { setProductFilters((current) => ({ ...current, type })); setProductPanelPage(1) }} options={[{ value: '', label: 'All types' }, ...selectedComponentFilterOptions.types.map((value) => ({ value, label: value }))]} /></div>
          <div className="space-y-1.5"><Label>Office</Label><FilterDropdown ariaLabel="Filter components by office" value={productFilters.office} onChange={(office) => { setProductFilters((current) => ({ ...current, office })); setProductPanelPage(1) }} options={[{ value: '', label: 'All offices' }, ...selectedComponentFilterOptions.offices.map((value) => ({ value, label: value }))]} /></div>
          <div className="space-y-1.5"><Label>Asset Tag</Label><Input value={productFilters.identity} onChange={(event) => { setProductFilters((current) => ({ ...current, identity: event.target.value })); setProductPanelPage(1) }} placeholder="Search asset tag" /></div>
          <div className="space-y-1.5"><Label>Status</Label><FilterDropdown ariaLabel="Filter components by status" value={productFilters.status} onChange={(status) => { setProductFilters((current) => ({ ...current, status })); setProductPanelPage(1) }} options={[{ value: '', label: 'All statuses' }, ...selectedComponentFilterOptions.statuses.map((value) => ({ value, label: value }))]} /></div>
          <div className="space-y-1.5"><Label>Installed On</Label><FilterDropdown ariaLabel="Filter components by installed equipment" value={productFilters.installedOn} onChange={(installedOn) => { setProductFilters((current) => ({ ...current, installedOn })); setProductPanelPage(1) }} options={[{ value: '', label: 'All equipment' }, ...selectedComponentFilterOptions.installedOn.map((value) => ({ value, label: value }))]} /></div>
        </div>
        <ComponentsTable components={paginatedSelectedComponents} onUninstall={(componentId, destination) => uninstallMutation.mutate({ componentId, destination })} onEdit={editComponent} onDelete={(item) => void deleteComponent(item)} />
        {filteredSelectedComponents.length > PRODUCT_PANEL_PAGE_SIZE ? (
          <SharedPagination
            page={effectiveProductPanelPage}
            pageCount={productPanelPageCount}
            pageSize={PRODUCT_PANEL_PAGE_SIZE}
            totalItems={filteredSelectedComponents.length}
            itemLabel="components"
            onPageChange={setProductPanelPage}
            className="mt-4"
          />
        ) : null}
      </DetailSidePanel>

      <AddComponentPanel
        open={panel === 'add'}
        offices={offices}
        categories={componentCategories}
        form={form}
        units={componentUnits}
        saving={componentSaving}
        preparingUnits={preparingComponentUnits}
        onClose={() => { setPanel(null); setEditingId(null); setComponentUnits([]) }}
        onFormChange={(nextForm) => {
          if (nextForm.name !== form.name || nextForm.categoryId !== form.categoryId || nextForm.officeId !== form.officeId || nextForm.quantity !== form.quantity) setComponentUnits([])
          setForm(nextForm)
        }}
        onUnitsChange={setComponentUnits}
        onPrepareUnits={() => void prepareComponentUnits()}
        onSubmit={() => void submitComponent()}
        editing={Boolean(editingId)}
      />
      <InstallComponentPanel
        open={panel === 'install'}
        offices={offices}
        categories={componentCategories}
        components={allInStockComponents}
        officeId={installOfficeId}
        categoryId={installCategoryId}
        selectedComponentId={selectedComponentId}
        equipment={installEquipment}
        selectedEquipmentId={selectedEquipmentId}
        replacementConflict={replacementConflict}
        saving={installMutation.isPending}
        onClose={() => {
          setPanel(null)
          setInstallOfficeId('')
          setInstallCategoryId('')
          setSelectedComponentId('')
          setSelectedEquipmentId('')
          setReplacementConflict(null)
        }}
        onOfficeChange={(value) => {
          setInstallOfficeId(value)
          setInstallCategoryId('')
          setSelectedComponentId('')
          setSelectedEquipmentId('')
          setReplacementConflict(null)
        }}
        onCategoryChange={(value) => {
          setInstallCategoryId(value)
          setSelectedComponentId('')
          setSelectedEquipmentId('')
          setReplacementConflict(null)
        }}
        onSelectedComponentChange={(value) => { setSelectedComponentId(value); setReplacementConflict(null) }}
        onSelectedEquipmentChange={(value) => { setSelectedEquipmentId(value); setReplacementConflict(null) }}
        onSubmit={() => installMutation.mutate(undefined)}
        onReplace={(destination) => installMutation.mutate(destination)}
      />
      <PcBuildPanel
        open={panel === 'build'}
        offices={offices}
        buildOfficeId={buildOfficeId}
        buildStep={buildStep}
        components={inStockComponents}
        selections={buildSelections}
        saving={pcBuildMutation.isPending}
        onClose={() => { setPanel(null); setBuildStep(1) }}
        onOfficeChange={(value) => {
          setBuildOfficeId(value)
          setBuildStep(1)
          setBuildSelections(emptyBuildSelections())
        }}
        onStepChange={setBuildStep}
        onSelectionChange={updateBuildSelection}
        onAddSlot={(role) => setBuildSelections((current) => ({ ...current, [role]: [...current[role], { key: `${role}-${crypto.randomUUID()}`, componentId: '' }] }))}
        onRemoveSlot={(role, index) => setBuildSelections((current) => ({ ...current, [role]: current[role].filter((_, itemIndex) => itemIndex !== index) }))}
        onSubmit={() => pcBuildMutation.mutate()}
      />
      <InventoryCategoryManager
        open={panel === 'categories'}
        onOpenChange={(open) => {
          if (!open) setPanel(null)
        }}
        title="Component Categories"
        description="Manage reusable component categories and icons."
        endpoint="/api/component-categories"
        queryKey={['component-categories']}
      />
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
